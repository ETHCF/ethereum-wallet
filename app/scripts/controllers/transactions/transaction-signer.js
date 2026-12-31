import * as ethUtil from '@ethereumjs/util';

import { createTransaction } from '../../lib/transaction-codec';
import { TRANSACTION_STATUS_APPROVED } from './enums';
import * as txUtils from './lib/util';
import { POST_QUANTUM_STATUS } from './post-quantum';

/**
 * Signs approved transactions, and checks that what was signed is what the
 * user approved.
 */
export default class TransactionSigner {
  /**
   * Creates the signer.
   *
   * @param {object} options - What it uses from the transaction controller.
   * @param {object} options.txStateManager - Stores the transactions.
   * @param {object} options.walletRequests - Holds the wallet's own proposals.
   * @param {object} [options.postQuantum] - Signs for accounts migrated to
   * post-quantum keys (a PostQuantumTransactions).
   * @param {Function} options.signEthTx - Signs with an account's ECDSA key.
   * @param {Function} options.getChainId - Returns the selected chain's ID.
   * @param {Function} options.getNetworkGeneration - Returns the count of
   * network changes.
   * @param {Function} options.assertNetworkGeneration - Throws if the network
   * changed since a count.
   * @param {Function} options.getPostQuantumStatus - Reads how an account signs.
   * @param {Function} options.checkFrameReplacement - Refuses a replacement
   * that can no longer take the original's place.
   */
  constructor({
    txStateManager,
    walletRequests,
    postQuantum,
    signEthTx,
    getChainId,
    getNetworkGeneration,
    assertNetworkGeneration,
    getPostQuantumStatus,
    checkFrameReplacement,
  }) {
    this.txStateManager = txStateManager;
    this.walletRequests = walletRequests;
    this.postQuantum = postQuantum;
    this._signEthTx = signEthTx;
    this._getChainId = getChainId;
    this._getNetworkGeneration = getNetworkGeneration;
    this._assertNetworkGeneration = assertNetworkGeneration;
    this._getPostQuantumStatus = getPostQuantumStatus;
    this._checkFrameReplacement = checkFrameReplacement;
  }

  /**
   * adds the chain id and signs the transaction and set the status to signed
   *
   * @param {number} txId - the tx's Id
   * @param {object} [request] - Wallet request under the nonce lock.
   * @returns {Promise<string>} rawTx
   */
  async signTransaction(txId, request) {
    const networkGeneration = this._getNetworkGeneration();
    const txMeta = this.txStateManager.getTx(txId);
    // add network/chain id
    const chainId = this._getChainId();
    const txParams = { ...txMeta.txParams, chainId };
    // sign tx
    const fromAddress = txParams.from;
    txUtils.validateTxParams(txMeta.txParams);
    if (
      !Number.isSafeInteger(chainId) ||
      chainId <= 0 ||
      (txMeta.signingChainId !== undefined &&
        txMeta.signingChainId !== chainId) ||
      (txMeta.txParams.chainId && Number(txMeta.txParams.chainId) !== chainId)
    ) {
      throw new Error('Invalid transaction chainId for the selected network');
    }
    if (Number(txParams.type) === 4 && txMeta.origin !== 'ecf-wallet') {
      throw new Error('External EIP-7702 transactions are not supported');
    }
    // Whether the account signs with a post-quantum key is read again from
    // the chain: it may have migrated since the transaction was created.
    const postQuantum = await this._getPostQuantumStatus(fromAddress);
    this._assertNetworkGeneration(networkGeneration);
    request?.check();
    if (postQuantum.status === POST_QUANTUM_STATUS.MIGRATED) {
      if (
        !txMeta.postQuantum?.maxFee ||
        txMeta.loadingDefaults ||
        txMeta.postQuantum.keyHash !== postQuantum.keyHash
      ) {
        throw new Error(
          'Missing or changed post-quantum fee approval. Submit the transaction again.',
        );
      }
      return this._signFrameTransaction(txMeta, txParams, chainId, {
        networkGeneration,
      });
    }
    if (txMeta.postQuantum) {
      throw new Error(
        'The account is no longer a post-quantum account on this network. Please submit the transaction again.',
      );
    }
    if (Number(txParams.type)) {
      txMeta.txParams.chainId = `0x${chainId.toString(16)}`;
    }
    if (txMeta.delegation) {
      if (
        !request?.delegation ||
        this.walletRequests.get(txId) !== request ||
        this.txStateManager.getTx(txId)?.status !== TRANSACTION_STATUS_APPROVED
      ) {
        throw new Error('Migration requires an approved wallet request');
      }
      const nonce = Number(txParams.nonce) + 1;
      if (!Number.isSafeInteger(nonce)) {
        throw new Error('Invalid delegation nonce');
      }
      const authorization = await request.delegation.sign(nonce);
      request.check();
      if (
        authorization.address !== request.delegation.address ||
        Number(authorization.chainId) !== chainId ||
        Number(authorization.nonce) !== nonce
      ) {
        throw new Error('Authorization does not match the approved delegation');
      }
      txParams.type = '0x4';
      txParams.authorizationList = [authorization];
      txMeta.txParams = { ...txParams, chainId: `0x${chainId.toString(16)}` };
      txUtils.validateTxParams(txMeta.txParams);
    }
    const unsignedTx = createTransaction(txParams, chainId);
    const expectedMessage = Buffer.from(unsignedTx.getHashedMessageToSign());
    const ethTx = await this._signEthTx(unsignedTx, fromAddress);
    this._assertNetworkGeneration(networkGeneration);
    if (this._getChainId() !== chainId) {
      throw new Error(
        'Network changed while signing. Please submit the transaction again.',
      );
    }
    // Signed transactions are new objects, so check that the signer kept the
    // approved fields, type and chain (the hash covers both) and account.
    if (
      !ethTx ||
      ethTx.type !== unsignedTx.type ||
      !expectedMessage.equals(Buffer.from(ethTx.getHashedMessageToSign())) ||
      ethTx.getSenderAddress().toString().toLowerCase() !==
        fromAddress.toLowerCase()
    ) {
      throw new Error(
        'The signed transaction does not match the approved transaction or account',
      );
    }
    if (!ethTx.verifySignature()) {
      throw new Error('The signer returned an invalid transaction signature');
    }

    // add r,s,v values for provider request purposes see createEcfWalletMiddleware
    // and JSON rpc standard for further explanation
    const signatureHex = (value) =>
      typeof value === 'bigint'
        ? `0x${value.toString(16)}`
        : ethUtil.bytesToHex(value);
    this.txStateManager.modifyTx(
      txId,
      'transactions#signTransaction: add r, s, v values',
      (current) => {
        current.txParams = txMeta.txParams;
        current.r = signatureHex(ethTx.r);
        current.s = signatureHex(ethTx.s);
        current.v = signatureHex(ethTx.v);
      },
    );

    // set state to signed
    this.txStateManager.setTxStatusSigned(txMeta.id);
    const rawTx = ethUtil.bytesToHex(Buffer.from(ethTx.serialize()));
    return rawTx;
  }

  /**
   * Signs a transaction from a post-quantum account as an EIP-8141 frame
   * transaction and sets its status to signed.
   *
   * @private
   * @param {object} txMeta - The transaction metadata.
   * @param {object} txParams - The approved params, with chain ID and nonce.
   * @param {number} chainId - The chain ID.
   * @param {object} opts - Options.
   * @param {number} opts.networkGeneration - The network generation at
   * approval.
   * @returns {Promise<string>} The raw transaction.
   */
  async _signFrameTransaction(
    txMeta,
    txParams,
    chainId,
    { networkGeneration },
  ) {
    // Frame mempools keep one pending transaction per sender. A replacement
    // (same nonce) may take its place; a new nonce has to wait.
    const from = txParams.from.toLowerCase();
    const blocking = this.txStateManager
      .getPendingTransactions()
      .find(
        (other) =>
          other.id !== txMeta.id &&
          other.txParams.from?.toLowerCase() === from &&
          Number(other.txParams.nonce) !== Number(txParams.nonce),
      );
    if (blocking) {
      throw new Error(
        'A post-quantum account can have one pending transaction at a time. Wait for the pending one to confirm.',
      );
    }
    this._checkFrameReplacement(txMeta);
    const signed = await this.postQuantum.sign(
      txParams,
      chainId,
      txMeta.postQuantum,
    );
    this._assertNetworkGeneration(networkGeneration);
    this._checkFrameReplacement(txMeta);
    if (
      (txMeta.frameReplacement &&
        BigInt(signed.maxFee) < BigInt(txMeta.frameReplacement.minFee)) ||
      BigInt(signed.maxFee) > BigInt(txMeta.postQuantum.maxFee) ||
      signed.keyHash !== txMeta.postQuantum.keyHash
    ) {
      throw new Error(
        'Signed frame transaction exceeds the approved fee or uses a different key',
      );
    }
    if (this._getChainId() !== chainId) {
      throw new Error(
        'Network changed while signing. Please submit the transaction again.',
      );
    }
    this.txStateManager.modifyTx(
      txMeta.id,
      'transactions#signTransaction: post-quantum frame transaction',
      (current) => {
        current.txParams.chainId = `0x${chainId.toString(16)}`;
        current.postQuantum = {
          ...current.postQuantum,
          keyHash: signed.keyHash,
          maxGas: signed.maxGas,
          maxFee: signed.maxFee,
          hash: signed.hash,
          signatures: signed.signatures,
          nearSignatureLimit: signed.nearLimit,
        };
      },
    );
    this.txStateManager.setTxStatusSigned(txMeta.id);
    return signed.rawTx;
  }
}
