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
import { classifyAccountCode } from '../../lib/pq/contracts';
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
   * @param {Function} opts.isEnabled - Whether post-quantum signing applies to
   * the selected chain (the setting is on and the chain is hegota).
   * @param {Function} opts.getKey - (address) => Promise of the account's
   * post-quantum key (see ModernKeyringController#getPostQuantumKey).
   * @param {Function} [opts.onSignature] - (address, chainId) => called after
   * each signature, to count them.
   * @param {Function} [opts.getRecord] - (address, chainId) => the wallet's
   * record of the account's migration, if any.
   */
  constructor({ query, isEnabled, getKey, onSignature, getRecord }) {
    this.query = query;
    this.isEnabled = isEnabled;
    this.getKey = getKey;
    this.onSignature = onSignature ?? (() => undefined);
    this.getRecord = getRecord ?? (() => undefined);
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
    const code = await this.query('eth_getCode', [address, 'latest']);
    const kind = classifyAccountCode(code);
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
   * @returns {{tx: object, maxGas: number, maxFee: bigint}} The transaction,
   * the most gas it can use and its fee budget.
   */
  buildTransaction(txParams, chainId, publicKey) {
    this.assertSupported(txParams);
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
    // transfer may create its recipient, which a node's estimate can leave out.
    let callStateGas = callGas;
    if (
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
      });
    // The gas a frame transaction can use depends on its frames only.
    const { maxGas } = computeGas(build(0n));
    const maxFee = BigInt(maxGas) * maxFeePerGas;
    return { tx: build(maxFee), maxGas, maxFee };
  }

  /**
   * The total gas and fee budget of a post-quantum transaction, for display.
   *
   * @param {object} txParams - The transaction params (nonce may be unset).
   * @param {number} chainId - The chain ID.
   * @param {Uint8Array} publicKey - The account's public key.
   * @returns {{maxGas: number, maxFee: string}} The totals.
   */
  estimate(txParams, chainId, publicKey) {
    // Before the nonce is known, a 4-byte one: the fee budget grows with the
    // encoded size, so the estimate errs high rather than low.
    const { maxGas, maxFee } = this.buildTransaction(
      { nonce: '0xffffffff', ...txParams },
      chainId,
      publicKey,
    );
    const signatures = this._nextSignatureCount(txParams.from, chainId);
    return {
      maxGas,
      maxFee: `0x${maxFee.toString(16)}`,
      nearSignatureLimit: isNearSignatureLimit(signatures),
    };
  }

  /**
   * The count of signatures the account's key will have made with one more,
   * which must stay within the scheme's limit.
   *
   * @private
   * @param {string} address - The account.
   * @param {number} chainId - The chain ID.
   * @returns {number} The count.
   */
  _nextSignatureCount(address, chainId) {
    const record = this.getRecord(address, chainId);
    const signatures = (record?.signatures ?? 0) + 1;
    if (signatures > SIGNATURE_LIMIT) {
      throw new Error('This post-quantum key has reached its signature limit');
    }
    return signatures;
  }

  /**
   * Signs approved tx params as a frame transaction.
   *
   * @param {object} txParams - The approved params, with nonce and fees.
   * @param {number} chainId - The chain ID.
   * @returns {Promise<object>} rawTx, hash, maxGas, maxFee (hex),
   * keyHash and signatures (the count after this one).
   */
  async sign(txParams, chainId) {
    // Checked before signing: a signature past the limit weakens the key.
    const signatures = this._nextSignatureCount(txParams.from, chainId);
    const pq = await this.getKey(txParams.from);
    const { tx, maxGas, maxFee } = this.buildTransaction(
      txParams,
      chainId,
      pq.key.publicKey,
    );
    const signed = signLeanSphincsFrameTransaction(tx, pq.key, verify);
    // Check the whole transaction as the protocol will before sending it.
    if (!verifyLeanSphincsProofs(signed, verify)) {
      throw new Error('The post-quantum signature does not verify');
    }
    this.onSignature(txParams.from, chainId);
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

/**
 * Whether a receipt shows every frame succeeded. Frame transaction receipts
 * carry a status per frame; the top-level status is derived.
 *
 * @param {object} receipt - A transaction receipt.
 * @returns {boolean} Whether the transaction did what was approved.
 */
export function frameReceiptSucceeded(receipt) {
  if (!receipt) {
    return false;
  }
  if (Array.isArray(receipt.frameReceipts)) {
    return receipt.frameReceipts.every((frame) => Number(frame.status) === 1);
  }
  return Number(receipt.status) === 1;
}
