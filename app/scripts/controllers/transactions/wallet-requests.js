import { providerErrors } from '@metamask/rpc-errors';
import { cloneDeep, isEqual, omit } from 'lodash';

import { TRANSACTION_STATUS_UNAPPROVED } from './enums';

/**
 * Transactions the wallet itself proposes, such as those of a migration. Only
 * the background holds the original proposal and signing callback.
 */
export default class WalletRequests {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the transaction controller.
   * @param {object} options.txStateManager - Stores the transactions.
   * @param {Function} options.getNetworkGeneration - Returns the count of
   * network changes.
   * @param {Function} options.assertNetworkGeneration - Throws if the network
   * changed since a count.
   * @param {Function} options.prepareTransaction - Validates the params of a
   * transaction from the wallet and creates its txMeta.
   * @param {Function} options.addTxGasDefaults - Adds default fees and gas.
   * @param {Function} options.proposeTx - Stores a transaction and shows it to
   * the user.
   * @param {Function} options.simulateTransaction - Previews its balance changes.
   */
  constructor({
    txStateManager,
    getNetworkGeneration,
    assertNetworkGeneration,
    prepareTransaction,
    addTxGasDefaults,
    proposeTx,
    simulateTransaction,
  }) {
    this.txStateManager = txStateManager;
    this._getNetworkGeneration = getNetworkGeneration;
    this._assertNetworkGeneration = assertNetworkGeneration;
    this._prepareTransaction = prepareTransaction;
    this._addTxGasDefaults = addTxGasDefaults;
    this._proposeTx = proposeTx;
    this._simulateTransaction = simulateTransaction;
    this._requests = new Map();
  }

  /**
   * How many proposals are waiting to be submitted or refused.
   *
   * @returns {number} The number of requests.
   */
  get size() {
    return this._requests.size;
  }

  /**
   * Finds the request for a transaction.
   *
   * @param {number} txId - The transaction's id.
   * @returns {object|undefined} The request, unless it has finished.
   */
  get(txId) {
    return this._requests.get(txId);
  }

  /**
   * Proposes a transaction from the wallet itself (not a site) for the user
   * to approve on the confirmation page, like one from the send form.
   *
   * @param {object} txParams - The transaction params.
   * @param {object} [options] - Options.
   * @param {string} [options.purpose] - Why the wallet proposes it, a message
   * key the confirmation page shows.
   * @param {Function} [options.assertCurrent] - Validates the migration context.
   * @param {object} [options.delegation] - Delegation target and deferred signer.
   * @returns {Promise<{txMeta: object, finished: Promise<object>}>} The stored
   * txMeta, and a promise of it once submitted, which rejects if the user
   * rejects it (with code 4001) or it fails.
   */
  async request(txParams, { purpose, assertCurrent, delegation } = {}) {
    const networkGeneration = this._getNetworkGeneration();
    const check = () => {
      this._assertNetworkGeneration(networkGeneration);
      assertCurrent?.();
    };
    check();
    const { txMeta, getCodeResponse } =
      await this._prepareTransaction(txParams);
    check();
    if (delegation) {
      if (txMeta.postQuantum) {
        throw new Error('The account has already migrated');
      }
      txMeta.delegation = {
        address: delegation.address,
        chainId: txParams.chainId,
      };
    }
    txMeta.walletPurpose = purpose;
    // No prompt (or orphaned draft) until defaults and the full quote exist.
    await this._addTxGasDefaults(txMeta, getCodeResponse);
    check();
    txMeta.loadingDefaults = false;
    const request = {
      check,
      delegation,
      intent: cloneDeep(txMeta.txParams),
    };
    this._requests.set(txMeta.id, request);
    const finished = new Promise((resolve, reject) => {
      const onFinished = (finishedTxMeta) => {
        this._requests.delete(txMeta.id);
        if (finishedTxMeta.status === 'submitted') {
          resolve(finishedTxMeta);
        } else if (finishedTxMeta.status === 'rejected') {
          reject(
            providerErrors.userRejectedRequest('The transaction was rejected'),
          );
        } else {
          reject(
            new Error(
              finishedTxMeta.err?.message ??
                `The transaction was ${finishedTxMeta.status}`,
            ),
          );
        }
      };
      request.onFinished = onFinished;
      this.txStateManager.once(`${txMeta.id}:finished`, onFinished);
    });
    finished.catch(() => undefined);
    try {
      this._proposeTx(txMeta);
      // An ordinary self-call would simulate different code. Never send a
      // signed delegation to an RPC for a preview.
      if (!delegation) {
        this._simulateTransaction(txMeta.id);
      }
    } catch (error) {
      this._requests.delete(txMeta.id);
      this.txStateManager.removeListener(
        `${txMeta.id}:finished`,
        request.onFinished,
      );
      throw error;
    }
    return { txMeta, finished };
  }

  check() {
    for (const [id, request] of this._requests) {
      try {
        request.check();
      } catch (error) {
        const tx = this.txStateManager
          .getFullTxList()
          .find((item) => item.id === id);
        if (tx?.status === TRANSACTION_STATUS_UNAPPROVED) {
          this.txStateManager.setTxStatusFailed(id, error);
        }
      }
    }
  }

  /**
   * Refuses to approve a wallet transaction whose request is gone, or that
   * differs from what the wallet proposed in more than its fee prices.
   *
   * @param {object} txMeta - The transaction metadata, as edited by the user.
   */
  assertIntent(txMeta) {
    const request = this._requests.get(txMeta.id);
    const stored = this.txStateManager.getTx(txMeta.id);
    if (!request && (stored?.walletPurpose || stored?.delegation)) {
      throw new Error('The original migration request is no longer active');
    }
    if (!request && !stored?.frameReplacement) {
      return;
    }
    request?.check();
    const intent = request?.intent ?? stored.txParams;
    const prices = ['gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas'];
    if (!isEqual(omit(txMeta.txParams, prices), omit(intent, prices))) {
      throw new Error(
        'Only fee prices can be changed for this wallet proposal',
      );
    }
  }
}
