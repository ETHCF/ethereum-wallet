/**
 * Signs transactions from accounts migrated to post-quantum keys on
 * hegota-devnet-0. Such an account's ECDSA key can no longer send
 * transactions there, so each transaction is an EIP-8141 frame transaction
 * whose leanSPHINCS proof frame stands in for the signature:
 *
 *   PROOF  -> LEANSPHINCS_VERIFIER  keccak256(pk) || 0 || pk || signature
 *   VERIFY (the account approves execution and payment)
 *   SENDER -> to, value, data       the call the user approved
 */
import log from 'loglevel';

import {
  DEFAULT_POST_QUANTUM_CONFIG,
  classifyAccountCode,
} from '../../lib/pq/contracts';
import {
  CPSB,
  STATE_BYTES_PER_NEW_ACCOUNT,
  bytesToHex,
  buildLeanSphincsTransaction,
  computeGas,
  computeTxHash,
  serializeFrameTransaction,
  signLeanSphincsFrameTransaction,
  verifyLeanSphincsProofs,
} from '../../lib/pq/frame-transaction';
import { SIGNATURE_LIMIT, verify } from '../../lib/pq/leansphincs';

// The account code's VERIFY frame: entry access, TXPARAM, FRAMEPARAM, one
// cold SLOAD, HASCLAIM and APPROVE. spamoor's frametx-lean uses the same.
export const VERIFY_FRAME_GAS = 25000;
// The state gas of creating the recipient of a value transfer (EIP-8037).
export const NEW_ACCOUNT_STATE_GAS = BigInt(STATE_BYTES_PER_NEW_ACCOUNT * CPSB);
// Warn once this share of a key's signature budget is used.
export const SIGNATURE_WARNING_RATIO = 0.9;
// How long to wait for the recipient lookup before reserving its state gas.
export const RECIPIENT_LOOKUP_TIMEOUT_MS = 5000;

function isHexQuantity(value) {
  return typeof value === 'string' && /^0x[0-9a-f]+$/iu.test(value);
}

function isNearSignatureLimit(signatures) {
  return signatures >= SIGNATURE_LIMIT * SIGNATURE_WARNING_RATIO;
}

export const POST_QUANTUM_STATUS = Object.freeze({
  // Not a post-quantum account on this chain: sign as usual.
  NONE: 'none',
  // Migrated to this wallet's account template: sign frame transactions.
  MIGRATED: 'migrated',
  // ECDSA disabled, but under code or a key this wallet does not control.
  FOREIGN: 'foreign',
});

function toBigInt(value, name) {
  if (value === undefined || value === null) {
    throw new Error(`Missing ${name}`);
  }
  return BigInt(value);
}

export class PostQuantumTransactions {
  /**
   * Creates the signer for post-quantum accounts.
   *
   * @param {object} opts - Options.
   * @param {Function} opts.query - Sends a JSON-RPC request: (method, params)
   * => Promise.
   * @param {Function} opts.isEnabled - Whether post-quantum accounts exist on
   * the selected chain (a post-quantum chain, such as hegota-devnet-0).
   * @param {Function} [opts.getConfig] - The selected network's
   * PostQuantumConfig (see lib/pq/contracts.js).
   * @param {Function} opts.getKey - (address) => Promise of the account's
   * post-quantum key (see ModernKeyringController#getPostQuantumKey).
   * @param {Function} [opts.getKeyUsage] - Highest recorded count for this key.
   * @param {Function} opts.getRecord - (address, chainId) => the wallet's
   * record of the account's migration, if any.
   * @param {Function} opts.setRecord - (address, chainId, record) => saves
   * that record.
   * @param {number} [opts.recipientLookupTimeoutMs] - How long to wait for the
   * recipient lookup before reserving its state gas.
   */
  constructor({
    query,
    isEnabled,
    getConfig = () => DEFAULT_POST_QUANTUM_CONFIG,
    getKey,
    getKeyUsage = () => 0,
    getRecord,
    setRecord,
    recipientLookupTimeoutMs = RECIPIENT_LOOKUP_TIMEOUT_MS,
  }) {
    this.query = query;
    this.recipientLookupTimeoutMs = recipientLookupTimeoutMs;
    this.isEnabled = isEnabled;
    this.getConfig = getConfig;
    this.getKey = getKey;
    this.getKeyUsage = getKeyUsage;
    this.getRecord = getRecord;
    this.setRecord = setRecord;
  }

  /**
   * Records an account that the chain shows is already migrated to this
   * wallet's post-quantum key but the wallet has no record of, such as one
   * restored from its recovery phrase, imported, or migrated by another
   * install. Its transactions are signed post-quantum either way (see
   * getStatus); the record shows it as migrated and counts its signatures.
   *
   * @param {string} address - The account.
   * @param {string} chainId - The selected chain's ID.
   * @param {Function} [assertCurrent] - Checks the original network and vault.
   * @returns {Promise<boolean>} Whether a record was added.
   */
  async recordIfMigrated(address, chainId, assertCurrent) {
    const existing = this.getRecord(address, chainId);
    if (!this.isEnabled() || existing?.migratedAt) {
      return false;
    }
    const { status, keyHash } = await this.getStatus(address);
    if (status !== POST_QUANTUM_STATUS.MIGRATED) {
      return false;
    }
    return this.syncSignatureUsage(address, chainId, keyHash, assertCurrent);
  }

  // Called only after checking the on-chain delegation and key. Each new
  // nonce beyond the ones signed here represents at least one additional
  // use. A nonce alone can never reveal discarded or replaced signatures.
  async syncSignatureUsage(address, chainId, keyHash, assertCurrent) {
    const { address: template } = this.getConfig().template;
    const pq = await this.getKey(address);
    if (pq.keyHash !== keyHash) {
      throw new Error('The post-quantum signing key changed');
    }
    const result = await this.query('eth_getTransactionCount', [
      address,
      'latest',
    ]);
    assertCurrent?.();
    if (!isHexQuantity(result) || !Number.isSafeInteger(Number(result))) {
      throw new Error('The node returned a malformed nonce');
    }
    const nonce = Number(result);
    // Re-read after the RPC. Another signing operation may have reserved a
    // signature or recorded the migration while the lookup was pending.
    const record = this.getRecord(address, chainId);
    const known = record?.keyHash === keyHash && record.migratedAt;
    const previous = known ? record.accountedNonce : undefined;
    if (Number.isSafeInteger(previous) && nonce <= previous) {
      return false;
    }
    const count = this._signatureCount(record, keyHash);
    // Include the fixed self-test and a canary on recovery. The nonce also
    // includes earlier ECDSA transactions, so this deliberately errs high.
    const signatures = Number.isSafeInteger(previous)
      ? count + (nonce - previous)
      : Math.max(count, nonce + 2);
    this.setRecord(address, chainId, {
      ...record,
      keyHash,
      template,
      hbkd: pq.hbkd,
      ...(!known && { migratedAt: Date.now(), detected: true }),
      signatures,
      accountedNonce: nonce,
      signatureHistoryUncertain: true,
    });
    return !known;
  }

  /**
   * Whether an account must sign with its post-quantum key on the selected
   * chain, read from the chain: the account's code is this wallet's
   * ECDSA-disabled delegation and slot 0 holds its key hash.
   *
   * @param {string} address - The account.
   * @returns {Promise<{status: string, keyHash?: string}>} Its status.
   */
  async getStatus(address) {
    if (!this.isEnabled()) {
      return { status: POST_QUANTUM_STATUS.NONE };
    }
    const { address: template } = this.getConfig().template;
    const code = await this.query('eth_getCode', [address, 'latest']);
    const kind = classifyAccountCode(code, template);
    if (kind === 'migrated') {
      const stored = await this.query('eth_getStorageAt', [
        address,
        '0x0',
        'latest',
      ]);
      const { keyHash } = await this.getKey(address);
      if (BigInt(stored) !== BigInt(keyHash)) {
        return { status: POST_QUANTUM_STATUS.FOREIGN, keyHash: stored };
      }
      return { status: POST_QUANTUM_STATUS.MIGRATED, keyHash };
    }
    if (kind === 'foreign-ecdsa-disabled') {
      return { status: POST_QUANTUM_STATUS.FOREIGN };
    }
    return { status: POST_QUANTUM_STATUS.NONE };
  }

  /**
   * Throws for a transaction a post-quantum account cannot send as a frame
   * transaction.
   *
   * @param {object} txParams - The transaction params.
   */
  assertSupported(txParams) {
    if (!txParams.to) {
      throw new Error(
        'Post-quantum accounts cannot deploy contracts with a transaction',
      );
    }
    if (
      txParams.authorizationList !== undefined ||
      Number(txParams.type) === 4
    ) {
      throw new Error(
        'Post-quantum accounts cannot sign EIP-7702 authorizations',
      );
    }
    if (
      txParams.accessList !== undefined ||
      txParams.blobVersionedHashes !== undefined
    ) {
      throw new Error(
        'Post-quantum transactions do not take access lists or blobs',
      );
    }
  }

  /**
   * Builds the unsigned frame transaction for approved tx params.
   *
   * @param {object} txParams - The approved params, with nonce and fees.
   * @param {number} chainId - The chain ID.
   * @param {Uint8Array} publicKey - The account's leanSPHINCS public key.
   * @param {object} [options] - Options.
   * @param {boolean} [options.recipientExists] - Whether the recipient is
   * known to exist (see recipientExists); unless it is, a value transfer
   * reserves the state gas to create it.
   * @returns {{tx: object, maxGas: number, maxFee: bigint}} The transaction,
   * the most gas it can use and its fee budget.
   */
  buildTransaction(
    txParams,
    chainId,
    publicKey,
    { recipientExists = false } = {},
  ) {
    this.assertSupported(txParams);
    const { verifier, proofGas } = this.getConfig();
    const maxFeePerGas = toBigInt(
      txParams.maxFeePerGas ?? txParams.gasPrice,
      'maxFeePerGas',
    );
    const maxPriorityFeePerGas = toBigInt(
      txParams.maxPriorityFeePerGas ?? txParams.gasPrice,
      'maxPriorityFeePerGas',
    );
    const callGas = toBigInt(txParams.gas ?? txParams.gasLimit, 'gas');
    // EIP-8037 state gas (new accounts, new storage) is part of a plain
    // transaction's estimate; reserving the same again for the frame's state
    // dimension is an upper bound, and what is unused is refunded. A value
    // transfer may create its recipient, which a node's estimate can leave out,
    // unless the recipient is known to exist already.
    let callStateGas = callGas;
    if (
      !recipientExists &&
      BigInt(txParams.value ?? 0) > 0n &&
      callStateGas < NEW_ACCOUNT_STATE_GAS
    ) {
      callStateGas = NEW_ACCOUNT_STATE_GAS;
    }
    const build = (maxFee) =>
      buildLeanSphincsTransaction({
        chainId,
        nonce: toBigInt(txParams.nonce, 'nonce'),
        sender: txParams.from,
        publicKey,
        to: txParams.to,
        value: txParams.value ?? 0,
        data: txParams.data ?? '0x',
        verifyGas: VERIFY_FRAME_GAS,
        callGas,
        callStateGas,
        maxFee,
        maxPriorityFeePerGas,
        verifier,
        proofGas,
      });
    // The gas a frame transaction can use depends on its frames only.
    const { maxGas } = computeGas(build(0n));
    const maxFee = BigInt(maxGas) * maxFeePerGas;
    return { tx: build(maxFee), maxGas, maxFee };
  }

  /**
   * Whether a value transfer's recipient certainly exists already, so the
   * transfer cannot create it and needs no state gas for that. Only a yes
   * that is certain counts: the recipient must have a nonce, a balance or
   * code at the chain's safe block, which a reorg will not undo (and accounts
   * are never deleted). Anything else - a new or empty account, a lookup that
   * fails, is slow, or answers oddly - is a no, which reserves the state gas
   * as before.
   *
   * @param {object} txParams - The transaction params.
   * @returns {Promise<boolean>} Whether the recipient exists.
   */
  async recipientExists(txParams) {
    const { to } = txParams;
    if (!to || BigInt(txParams.value ?? 0) === 0n) {
      // No transfer, so nothing to reserve for: no need to ask.
      return false;
    }
    let timer;
    try {
      const lookup = Promise.all([
        this.query('eth_getTransactionCount', [to, 'safe']),
        this.query('eth_getBalance', [to, 'safe']),
        this.query('eth_getCode', [to, 'safe']),
      ]);
      const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Recipient lookup timed out')),
          this.recipientLookupTimeoutMs,
        );
      });
      const [nonce, balance, code] = await Promise.race([lookup, timeout]);
      if (
        !isHexQuantity(nonce) ||
        !isHexQuantity(balance) ||
        typeof code !== 'string' ||
        !/^0x(?:[0-9a-f]{2})*$/iu.test(code)
      ) {
        return false;
      }
      return BigInt(nonce) > 0n || BigInt(balance) > 0n || code.length > 2;
    } catch (error) {
      log.warn(
        'Could not look up the recipient; reserving its state gas',
        error,
      );
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The total gas and fee budget of a post-quantum transaction, for display.
   *
   * @param {object} txParams - The transaction params (nonce may be unset).
   * @param {number} chainId - The chain ID.
   * @param {Uint8Array} publicKey - The account's public key.
   * @returns {{maxGas: number, maxFee: string}} The totals.
   */
  async estimate(txParams, chainId, publicKey) {
    // Before the nonce is known, a 4-byte one: the fee budget grows with the
    // encoded size, so the estimate errs high rather than low.
    const exists = await this.recipientExists(txParams);
    const { maxGas, maxFee } = this.buildTransaction(
      { nonce: '0xffffffff', ...txParams },
      chainId,
      publicKey,
      { recipientExists: exists },
    );
    const record = this.getRecord(txParams.from, chainId);
    const signatures = this.checkSignatureBudget(
      txParams.from,
      chainId,
      record?.keyHash,
    );
    return {
      recipientExists: exists,
      maxGas,
      maxFee: `0x${maxFee.toString(16)}`,
      nearSignatureLimit: isNearSignatureLimit(signatures),
      signatureHistoryUncertain: Boolean(record?.signatureHistoryUncertain),
    };
  }

  _signatureCount(record, keyHash) {
    const count = Math.max(record?.signatures ?? 0, this.getKeyUsage(keyHash));
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error('Invalid post-quantum signature count');
    }
    return count;
  }

  checkSignatureBudget(address, chainId, keyHash, required = 1) {
    const count = this._signatureCount(
      this.getRecord(address, chainId),
      keyHash,
    );
    if (count + required > SIGNATURE_LIMIT) {
      throw new Error('This post-quantum key has reached its signature limit');
    }
    return count + required;
  }

  // Read and reserve synchronously immediately before signing. A failed
  // verification, broadcast or replacement never refunds a signature.
  reserveSignature(address, chainId, keyHash, { probe = false, nonce } = {}) {
    const record = this.getRecord(address, chainId);
    const signatures = this.checkSignatureBudget(address, chainId, keyHash);
    // Every self-test signs the same deterministic message with the same key.
    if (probe && record?.keyHash === keyHash && record.probeCounted) {
      return signatures - 1;
    }
    this.setRecord(address, chainId, {
      ...record,
      keyHash,
      signatures,
      ...(probe && { probeCounted: true }),
      ...(nonce !== undefined &&
        Number(nonce) === record?.accountedNonce && {
          accountedNonce: Number(nonce) + 1,
        }),
    });
    return signatures;
  }

  /**
   * Signs approved tx params as a frame transaction.
   *
   * @param {object} txParams - The approved params, with nonce and fees.
   * @param {number} chainId - The chain ID.
   * @param {object} approval - Background estimate the user approved.
   * @returns {Promise<object>} rawTx, hash, maxGas, maxFee (hex),
   * keyHash and signatures (the count after this one).
   */
  async sign(txParams, chainId, approval) {
    // Checked before signing: a signature past the limit weakens the key.
    this.checkSignatureBudget(txParams.from, chainId, approval?.keyHash);
    const pq = await this.getKey(txParams.from);
    if (!approval?.maxFee || approval.keyHash !== pq.keyHash) {
      throw new Error('Missing post-quantum fee or key approval');
    }
    // Keep the state-gas reservation shown to the user. Repeating the RPC
    // lookup here could increase the signed budget after approval.
    const { tx, maxGas, maxFee } = this.buildTransaction(
      txParams,
      chainId,
      pq.key.publicKey,
      { recipientExists: approval.recipientExists },
    );
    if (maxFee > BigInt(approval.maxFee)) {
      throw new Error(
        'The post-quantum fee exceeds the approved maximum. Submit the transaction again.',
      );
    }
    const record = this.getRecord(txParams.from, chainId);
    if (
      record?.signatureHistoryUncertain &&
      !approval.signatureHistoryUncertain
    ) {
      throw new Error(
        'Signature history changed. Review the transaction again.',
      );
    }
    const signatures = this.reserveSignature(
      txParams.from,
      chainId,
      pq.keyHash,
      { nonce: txParams.nonce },
    );
    const { verifier } = this.getConfig();
    const signed = signLeanSphincsFrameTransaction(
      tx,
      pq.key,
      verify,
      verifier,
    );
    // Check the whole transaction as the protocol will before sending it.
    if (!verifyLeanSphincsProofs(signed, verify, verifier)) {
      throw new Error('The post-quantum signature does not verify');
    }
    return {
      rawTx: bytesToHex(serializeFrameTransaction(signed)),
      hash: bytesToHex(computeTxHash(signed)),
      maxGas,
      maxFee: `0x${maxFee.toString(16)}`,
      keyHash: pq.keyHash,
      signatures,
      nearLimit: isNearSignatureLimit(signatures),
    };
  }
}

function succeeded(status) {
  return status === '0x1' || status === 1;
}

export function ordinaryReceiptSucceeded(receipt) {
  return (
    succeeded(receipt?.status) &&
    (receipt.frameReceipts === undefined || receipt.frameReceipts === null)
  );
}

// buildLeanSphincsTransaction emits exactly PROOF, VERIFY and SENDER. An
// EIP-8141 receipt carries no transaction-level status, only per-frame ones,
// so success is derived from the frames alone. The top-level `status` a node
// returns over JSON-RPC is not defined by the spec (hegota-devnet-0 reports
// 0x0 for transactions whose frames all succeeded), so it is ignored.
export function frameReceiptSucceeded(receipt) {
  const frames = receipt?.frameReceipts;
  return (
    Array.isArray(frames) &&
    frames.length === 3 &&
    [0, 1, 2].every((index) => succeeded(frames[index]?.status))
  );
}
