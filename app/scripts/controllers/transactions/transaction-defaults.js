import * as ethUtil from '@ethereumjs/util';
import BN from 'bn.js';

import { isFeeMarketTransaction } from '../../lib/transaction-fees';
import { bnToHex, hexToBn } from '../../lib/util';
import {
  SEND_ETHER_ACTION_KEY,
  TRANSACTION_NO_CONTRACT_ERROR_KEY,
} from './enums';
import * as txUtils from './lib/util';

const SIMPLE_GAS_COST = '0x5208'; // Hex for 21000, cost of a simple send.
// Priority fee estimate: median of the 20th-percentile tip over recent blocks,
// matching upstream MetaMask's "medium" fee-history estimate.
const FEE_HISTORY_BLOCKS = 5;
const PRIORITY_FEE_PERCENTILE = 20;

/**
 * Suggests the fees and gas limit of transactions that do not set their own.
 */
export default class TransactionDefaults {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the transaction controller.
   * @param {object} options.provider - The selected network's provider.
   * @param {object} options.txGasUtil - Estimates gas.
   * @param {Function} options.getQuery - Returns an EthQuery for the provider.
   */
  constructor({ provider, txGasUtil, getQuery }) {
    this.provider = provider;
    this.txGasUtil = txGasUtil;
    this._getQuery = getQuery;
  }

  /**
   * Chooses the fee fields for a transaction: those it asks for, and the
   * network's current fees for the rest.
   *
   * @param {object} txMeta - The transaction metadata.
   * @param {object} txMeta.txParams - The transaction params.
   * @param {string} [txMeta.origin] - Who asked for the transaction.
   * @param {object} [txMeta.delegation] - The delegation it makes, if any.
   * @returns {Promise<object>} The fee fields.
   */
  async getDefaultFees({ txParams: params, origin, delegation }) {
    const requestedType =
      params.type === undefined ? undefined : Number(params.type);
    // Normalization types an authorization list as 0x4, which is fee market.
    const feeMarket = isFeeMarketTransaction(params);
    // An explicit legacy envelope/price remains a supported choice. The send
    // form's suggested legacy price is replaced by caps on London networks.
    if (
      !feeMarket &&
      ([0, 1].includes(requestedType) ||
        (params.gasPrice && origin !== 'ecf-wallet'))
    ) {
      return this._getLegacyFees(
        params,
        params.accessList && requestedType === undefined,
      );
    }
    const block = await this._getQuery().getBlockByNumber('latest', false);
    if (!block || block.baseFeePerGas === undefined) {
      if (feeMarket) {
        throw new Error(
          'The selected network does not support EIP-1559 transactions',
        );
      }
      return this._getLegacyFees(params, params.accessList);
    }
    if ((requestedType === 4 || delegation) && !block.requestsHash) {
      throw new Error('EIP-7702 requires a network with Prague support');
    }
    const baseFee = hexToBn(block.baseFeePerGas);
    let priority = params.maxPriorityFeePerGas;
    if (!priority) {
      priority = await this._getSuggestedPriorityFee(baseFee);

      // A dapp may supply just a cap, including a cap below the suggested tip.
      if (params.maxFeePerGas) {
        priority = bnToHex(
          BN.min(hexToBn(priority), hexToBn(params.maxFeePerGas)),
        );
      }
    }
    return {
      type: requestedType === 4 ? '0x4' : '0x2',
      maxPriorityFeePerGas: priority,
      maxFeePerGas:
        params.maxFeePerGas || bnToHex(baseFee.muln(2).add(hexToBn(priority))),
    };
  }

  /**
   * Legacy fees: the requested gas price, or the node's suggestion.
   *
   * @param {object} params - The transaction params
   * @param {boolean} accessListType - Whether to mark the envelope as type 0x1
   * @returns {Promise<object>} The fee fields
   */
  async _getLegacyFees(params, accessListType) {
    return {
      gasPrice: params.gasPrice || (await this._getQuery().gasPrice()),
      ...(accessListType ? { type: '0x1' } : {}),
    };
  }

  /**
   * Suggests a priority fee from the node's own suggestion and the rewards paid
   * in recent blocks, taking the higher of the two. Some public RPCs answer
   * eth_maxPriorityFeePerGas with 0 even on networks where a tip is needed,
   * so that answer is not trusted on its own.
   *
   * @param {BN} baseFee - The latest block's base fee
   * @returns {Promise<string>} The suggested priority fee, as a hex quantity
   */
  async _getSuggestedPriorityFee(baseFee) {
    const toBN = (hex) => {
      txUtils.validateEnvelope({ maxPriorityFeePerGas: hex });
      return hexToBn(hex);
    };
    const suggestions = await Promise.all([
      this._sendRpc('eth_maxPriorityFeePerGas', [])
        .then(toBN)
        .catch(() => null),
      this._sendRpc('eth_feeHistory', [
        `0x${FEE_HISTORY_BLOCKS.toString(16)}`,
        'latest',
        [PRIORITY_FEE_PERCENTILE],
      ])
        .then(({ reward }) => {
          const rewards = reward
            .map(([value]) => toBN(value))
            .sort((a, b) => a.cmp(b));
          if (!rewards.length) {
            throw new Error('No fee history');
          }
          return rewards[Math.floor(rewards.length / 2)];
        })
        .catch(() => null),
    ]);
    const valid = suggestions.filter(Boolean);
    if (valid.length) {
      return bnToHex(valid.reduce((a, b) => BN.max(a, b)));
    }
    const price = await this._getQuery().gasPrice();
    return bnToHex(BN.max(hexToBn(price).sub(baseFee), new BN(1000000000)));
  }

  _sendRpc(method, params) {
    return new Promise((resolve, reject) =>
      this.provider.sendAsync(
        { id: Date.now(), jsonrpc: '2.0', method, params },
        (error, response) =>
          error || response.error
            ? reject(error || new Error(response.error.message))
            : resolve(response.result),
      ),
    );
  }

  /**
   * Gets default gas limit, or debug information about why gas estimate failed.
   *
   * @param {object} txMeta - The txMeta object
   * @param {string} [getCodeResponse] - The getCode result for the recipient, used for debugging purposes
   * @returns {Promise<object>} Object containing the default gas limit, or the simulation failure object
   */
  async getDefaultGasLimit(txMeta, getCodeResponse) {
    if (txMeta.txParams.gas) {
      return {};
    } else if (
      !txMeta.txParams.accessList &&
      !txMeta.txParams.authorizationList &&
      txMeta.txParams.to &&
      txMeta.transactionCategory === SEND_ETHER_ACTION_KEY
    ) {
      // if there's data in the params, but there's no contract code, it's not a valid transaction
      if (txMeta.txParams.data) {
        const err = new Error(
          'TxGasUtil - Trying to call a function on a non-contract address',
        );
        // set error key so ui can display localized error message
        err.errorKey = TRANSACTION_NO_CONTRACT_ERROR_KEY;

        // set the response on the error so that we can see in logs what the actual response was
        err.getCodeResponse = getCodeResponse;
        throw err;
      }

      // A plain ETH send costs 21000 gas on most chains, but more where
      // creating a new recipient costs state gas (EIP-8037, as on
      // hegota-devnet-0), so ask the node. Exactly 21000 is kept unbuffered;
      // if the node cannot estimate, 21000 is used as before.
      const { blockGasLimit, estimatedGasHex, simulationFails } =
        await this.txGasUtil.analyzeGasUsage(txMeta);
      const estimated = parseInt(
        ethUtil.stripHexPrefix(String(estimatedGasHex)),
        16,
      );
      if (
        simulationFails ||
        !Number.isSafeInteger(estimated) ||
        estimated <= parseInt(SIMPLE_GAS_COST, 16)
      ) {
        return { gasLimit: SIMPLE_GAS_COST };
      }
      return {
        gasLimit: this.txGasUtil.addGasBuffer(
          ethUtil.addHexPrefix(estimatedGasHex),
          blockGasLimit,
        ),
      };
    }

    const { blockGasLimit, estimatedGasHex, simulationFails } =
      await this.txGasUtil.analyzeGasUsage(txMeta);

    // add additional gas buffer to our estimation for safety
    const gasLimit = this.txGasUtil.addGasBuffer(
      ethUtil.addHexPrefix(estimatedGasHex),
      blockGasLimit,
    );
    return { gasLimit, simulationFails };
  }
}
