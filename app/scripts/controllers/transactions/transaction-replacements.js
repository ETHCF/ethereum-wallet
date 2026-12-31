import {
  bumpFee,
  isFeeMarketTransaction,
  replacementFees,
} from '../../lib/transaction-fees';
import {
  TRANSACTION_TYPE_CANCEL,
  TRANSACTION_TYPE_RETRY,
  TRANSACTION_STATUS_APPROVED,
} from './enums';

/**
 * Cancels and speeds up submitted transactions, by replacing them with ones
 * that have the same nonce and higher fees.
 */
export default class TransactionReplacements {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the transaction controller.
   * @param {object} options.txStateManager - Stores the transactions.
   * @param {Function} options.getChainId - Returns the selected chain's ID.
   * @param {Function} options.getNetworkGeneration - Returns the count of
   * network changes.
   * @param {Function} options.assertNetworkGeneration - Throws if the network
   * changed since a count.
   * @param {Function} options.prepareTransaction - Validates the params of a
   * transaction from the wallet and creates its txMeta.
   * @param {Function} options.addPostQuantumEstimate - Adds the fee budget of
   * a post-quantum transaction.
   * @param {Function} options.addTx - Stores a transaction.
   * @param {Function} options.proposeTx - Stores a transaction and shows it to
   * the user.
   * @param {Function} options.approveTransaction - Signs and submits one.
   * @param {Function} options.simulateTransaction - Previews its balance changes.
   */
  constructor({
    txStateManager,
    getChainId,
    getNetworkGeneration,
    assertNetworkGeneration,
    prepareTransaction,
    addPostQuantumEstimate,
    addTx,
    proposeTx,
    approveTransaction,
    simulateTransaction,
  }) {
    this.txStateManager = txStateManager;
    this._getChainId = getChainId;
    this._getNetworkGeneration = getNetworkGeneration;
    this._assertNetworkGeneration = assertNetworkGeneration;
    this._prepareTransaction = prepareTransaction;
    this._addPostQuantumEstimate = addPostQuantumEstimate;
    this._addTx = addTx;
    this._proposeTx = proposeTx;
    this._approveTransaction = approveTransaction;
    this._simulateTransaction = simulateTransaction;
  }

  /**
   * Creates a cancellation for a previously submitted transaction. The
   * new transaction contains the same nonce as the previous, is a basic ETH transfer of 0x value to
   * the sender's address, and has a higher gasPrice than that of the previous transaction.
   *
   * @param {number} originalTxId - the id of the txMeta that you want to attempt to cancel
   * @param {string} [customGasPrice] - the hex value to use for the cancel transaction
   * @returns {Promise<object>} Resolves with the cancel txMeta.
   */
  async createCancelTransaction(originalTxId, customGasPrice) {
    return this._createReplacementTransaction(
      originalTxId,
      customGasPrice,
      TRANSACTION_TYPE_CANCEL,
      (txParams) => ({
        from: txParams.from,
        to: txParams.from,
        nonce: txParams.nonce,
        gas: '0x5208',
        value: '0x0',
        ...(isFeeMarketTransaction(txParams) ? { type: '0x2' } : {}),
      }),
    );
  }

  /**
   * Creates a speed-up for a previously submitted transaction. The
   * new transaction contains the same nonce as the previous. By default, the new transaction will use
   * the same gas limit and a 10% higher gas price, though it is possible to set a custom value for
   * each instead.
   *
   * @param {number} originalTxId - the id of the txMeta that you want to speed up
   * @param {string} [customGasPrice] - The new custom gas price, in hex
   * @param {string} [customGasLimit] - The new custom gas limt, in hex
   * @returns {Promise<object>} Resolves with the speed-up txMeta.
   */
  async createSpeedUpTransaction(originalTxId, customGasPrice, customGasLimit) {
    return this._createReplacementTransaction(
      originalTxId,
      customGasPrice,
      TRANSACTION_TYPE_RETRY,
      (txParams) => ({
        ...txParams,
        ...(customGasLimit ? { gas: customGasLimit } : {}),
      }),
    );
  }

  /**
   * Creates a replacement with the same nonce and higher fees. Frame
   * replacements require approval of the new total budget.
   *
   * @private
   * @param {number} originalTxId - the id of the txMeta being replaced
   * @param {string} [customGasPrice] - the new custom gas price, in hex
   * @param {string} type - the replacement transaction type
   * @param {Function} getTxParams - builds the replacement txParams, without
   * fees, from the original txParams
   * @returns {Promise<object>} Resolves with the replacement txMeta.
   */
  async _createReplacementTransaction(
    originalTxId,
    customGasPrice,
    type,
    getTxParams,
  ) {
    const originalTxMeta = this.txStateManager.getTx(originalTxId);
    const { txParams } = originalTxMeta;
    if (originalTxMeta.walletPurpose) {
      throw new Error('A migration transaction cannot be replaced');
    }
    if (originalTxMeta.postQuantum) {
      return this._proposeFrameReplacement(originalTxMeta, type, {
        ...getTxParams(txParams),
        ...replacementFees(txParams, customGasPrice),
      });
    }

    const newTxMeta = this.txStateManager.generateTxMeta({
      txParams: {
        ...getTxParams(txParams),
        ...replacementFees(txParams, customGasPrice),
      },
      lastGasPrice: txParams.gasPrice,
      origin: originalTxMeta.origin,
      signingChainId: originalTxMeta.signingChainId,
      loadingDefaults: false,
      status: TRANSACTION_STATUS_APPROVED,
      type,
    });

    this._addTx(newTxMeta);
    await this._approveTransaction(newTxMeta.id);
    return this.txStateManager.getTx(newTxMeta.id) ?? newTxMeta;
  }

  // A cancellation can be much smaller than the original frame transaction.
  // Raise the price enough to bump the aggregate fee, then show that exact
  // budget for approval instead of using the legacy auto-submit path.
  async _proposeFrameReplacement(original, type, params) {
    const networkGeneration = this._getNetworkGeneration();
    if (
      original.status !== 'submitted' ||
      original.signingChainId !== this._getChainId() ||
      !original.postQuantum.maxFee
    ) {
      throw new Error(
        'Only a pending frame transaction on this network can be replaced',
      );
    }
    // Frame transactions always have a fee cap and priority fee, even if
    // the original call was requested with a single legacy gas price.
    const { gasPrice, ...call } = params;
    if (gasPrice) {
      call.type = '0x2';
      call.maxFeePerGas = gasPrice;
      call.maxPriorityFeePerGas = gasPrice;
    }
    const { txMeta } = await this._prepareTransaction({
      ...call,
      from: params.from.toLowerCase(),
    });
    if (txMeta.postQuantum?.keyHash !== original.postQuantum.keyHash) {
      throw new Error('The post-quantum signing key changed');
    }
    await this._addPostQuantumEstimate(txMeta);
    this._assertNetworkGeneration(networkGeneration);
    const { maxGas } = txMeta.postQuantum;
    const minFee = bumpFee(original.postQuantum.maxFee);
    const minTip = bumpFee(
      original.txParams.maxPriorityFeePerGas ?? original.txParams.gasPrice,
    );
    const gas = BigInt(maxGas);
    const minPrice = (BigInt(minFee) + gas - 1n) / gas;
    if (BigInt(txMeta.txParams.maxFeePerGas) < minPrice) {
      txMeta.txParams.maxFeePerGas = `0x${minPrice.toString(16)}`;
      txMeta.postQuantum.maxFee = `0x${(gas * minPrice).toString(16)}`;
    }
    txMeta.frameReplacement = {
      originalId: original.id,
      minFee,
      minTip,
      minPrice: `0x${minPrice.toString(16)}`,
    };
    txMeta.type = type;
    txMeta.loadingDefaults = false;
    this.checkFrameReplacement(txMeta);
    const existing = Object.values(
      this.txStateManager.getUnapprovedTxList(),
    ).find((tx) => tx.frameReplacement?.originalId === original.id);
    if (existing) {
      throw new Error('Review or reject the pending replacement first');
    }
    this._proposeTx(txMeta);
    this._simulateTransaction(txMeta.id);
    return txMeta;
  }

  /**
   * Refuses a frame replacement once the original is no longer pending, or
   * if it does not raise the fees enough for nodes to accept it.
   *
   * @param {object} txMeta - The transaction metadata; others are ignored.
   */
  checkFrameReplacement(txMeta) {
    if (!txMeta.frameReplacement) {
      return;
    }
    const { originalId, minFee, minTip } = txMeta.frameReplacement;
    const original = this.txStateManager.getTx(originalId);
    if (
      original?.status !== 'submitted' ||
      original.txParams.nonce !== txMeta.txParams.nonce ||
      original.txParams.from.toLowerCase() !==
        txMeta.txParams.from.toLowerCase()
    ) {
      throw new Error('The original frame transaction is no longer pending');
    }
    const tip =
      txMeta.txParams.maxPriorityFeePerGas ?? txMeta.txParams.gasPrice;
    if (
      BigInt(txMeta.postQuantum.maxFee) < BigInt(minFee) ||
      BigInt(tip) < BigInt(minTip)
    ) {
      throw new Error(
        'Increase both the total maximum fee and the priority fee by at least 10%',
      );
    }
  }
}
