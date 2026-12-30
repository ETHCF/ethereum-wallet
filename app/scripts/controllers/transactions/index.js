import * as ethUtil from '@ethereumjs/util';
import EthQuery from '@metamask/eth-query';
import { NonceTracker } from '@metamask/nonce-tracker';
import { ObservableStore } from '@metamask/obs-store';
import { providerErrors, rpcErrors } from '@metamask/rpc-errors';
import EventEmitter from '@metamask/safe-event-emitter';
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import BN from 'bn.js';
import abi from 'human-standard-token-abi';
import { cloneDeep, isEqual, omit } from 'lodash';
import log from 'loglevel';
import pify from 'pify';

import { TRANSACTION_NO_CONTRACT_ERROR_KEY } from '../../../../ui/app/helpers/constants/error-keys';
import {
  TOKEN_METHOD_APPROVE,
  TOKEN_METHOD_TRANSFER,
  TOKEN_METHOD_TRANSFER_FROM,
  SEND_ETHER_ACTION_KEY,
  DEPLOY_CONTRACT_ACTION_KEY,
  CONTRACT_INTERACTION_KEY,
} from '../../../../ui/app/helpers/constants/transactions';
import createMethodDecoder from '../../lib/abi-method-decoder';
import cleanErrorStack from '../../lib/cleanErrorStack';
import { callContract } from '../../lib/contract-call';
import {
  checksFailedAlert,
  decodeCall,
  getTransactionAlerts,
} from '../../lib/security-checks';
import { createTransaction } from '../../lib/transaction-codec';
import {
  bumpFee,
  isFeeMarketTransaction,
  replacementFees,
} from '../../lib/transaction-fees';
import {
  SIMULATION_STATUS,
  createProviderRequest,
  simulateTransaction,
  simulationInputsChanged,
} from '../../lib/transaction-simulation';
import { bnToHex, hexToBn } from '../../lib/util';
import {
  TRANSACTION_TYPE_CANCEL,
  TRANSACTION_TYPE_RETRY,
  TRANSACTION_TYPE_STANDARD,
  TRANSACTION_STATUS_UNAPPROVED,
  TRANSACTION_STATUS_APPROVED,
  TRANSACTION_STATUS_SIGNED,
} from './enums';
import * as txUtils from './lib/util';
import PendingTransactionTracker from './pending-tx-tracker';
import { POST_QUANTUM_STATUS, frameReceiptSucceeded } from './post-quantum';
import TxGasUtil from './tx-gas-utils';
import TransactionStateManager from './tx-state-manager';

const decodeTokenMethod = createMethodDecoder(abi);

const SIMPLE_GAS_COST = '0x5208'; // Hex for 21000, cost of a simple send.
// Priority fee estimate: median of the 20th-percentile tip over recent blocks,
// matching upstream MetaMask's "medium" fee-history estimate.
const FEE_HISTORY_BLOCKS = 5;
const PRIORITY_FEE_PERCENTILE = 20;
const MAX_MEMSTORE_TX_LIST_SIZE = 100; // Number of transactions (by unique nonces) to keep in memory

/**
 * Applies default fees to tx params; fee-market params drop any gas price.
 *
 * @param {object} txParams - The tx params, modified in place
 * @param {object} fees - The fee fields to apply
 * @returns {object} The tx params
 */
function applyFees(txParams, fees) {
  Object.assign(txParams, fees);
  if (isFeeMarketTransaction(txParams)) {
    delete txParams.gasPrice;
  }
  return txParams;
}

/**
 * Transaction Controller is an aggregate of sub-controllers and trackers
 * composing them in a way to be exposed to the EcfWalletController
 * <br>- txStateManager
 * responsible for the state of a transaction and
 * storing the transaction
 * <br>- pendingTxTracker
 * watching blocks for transactions to be include
 * and emitting confirmed events
 * <br>- txGasUtil
 * gas calculations and safety buffering
 * <br>- nonceTracker
 * calculating nonces
 *
 * @class
 * @param {object} opts - Controller options.
 * @param {object} opts.initState - initial transaction list default is an empty array
 * @param {object} opts.networkStore - an observable store for network number
 * @param {object} opts.blockTracker - An instance of eth-blocktracker
 * @param {object} opts.provider - A network provider.
 * @param {Function} opts.signTransaction - ethTx signer that returns a rawTx
 * @param {Function} opts.getPermittedAccounts - get accounts that an origin has permissions for
 * @param {Function} [opts.getChainId] - Returns the chain ID to sign for; defaults to the network store's state
 * @param {Function} [opts.getSecurityContext] - Returns the addresses the transaction checks compare against
 * @param {number} [opts.txHistoryLimit] - number *optional* for limiting how many transactions are in state
 * @param {object} opts.preferencesStore - The preferences controller store.
 * @param {object} [opts.postQuantum] - Signs for accounts migrated to
 * post-quantum keys (a PostQuantumTransactions).
 */

export default class TransactionController extends EventEmitter {
  constructor(opts) {
    super();
    this.networkStore = opts.networkStore || new ObservableStore({});
    this.preferencesStore = opts.preferencesStore || new ObservableStore({});
    this.provider = opts.provider;
    this.getSigningChainId = opts.getChainId;
    this.getPermittedAccounts = opts.getPermittedAccounts;
    this.getSecurityContext = opts.getSecurityContext;
    this.blockTracker = opts.blockTracker;
    this.signEthTx = opts.signTransaction;
    this.postQuantum = opts.postQuantum;
    this.inProcessOfSigning = new Set();
    this.networkGeneration = 0;
    // The latest balance-change preview run for each transaction, so that an
    // older run finishing late does not replace a newer one.
    this.simulationRuns = new Map();
    this.pendingEdits = new Map();
    // Only the background holds the original proposal and signing callback.
    this.walletRequests = new Map();

    this.memStore = new ObservableStore({});
    this.query = pify(new EthQuery(this.provider));
    this.txGasUtil = new TxGasUtil(this.provider);

    this._mapMethods();
    this.txStateManager = new TransactionStateManager({
      initState: opts.initState,
      txHistoryLimit: opts.txHistoryLimit,
      getNetwork: this.getNetwork.bind(this),
    });
    this._onBootCleanUp();

    this.store = this.txStateManager.store;
    this.nonceTracker = this._createNonceTracker();

    this.pendingTxTracker = new PendingTransactionTracker({
      provider: this.provider,
      nonceTracker: this.nonceTracker,
      publishTransaction: (rawTx) => this.query.sendRawTransaction(rawTx),
      getPendingTransactions: () => {
        const pending = this.txStateManager.getPendingTransactions();
        const approved = this.txStateManager.getApprovedTransactions();
        return [...pending, ...approved];
      },
      approveTransaction: this.approveTransaction.bind(this),
      getCompletedTransactions:
        this.txStateManager.getConfirmedTransactions.bind(this.txStateManager),
    });

    this.txStateManager.store.subscribe(() => this.emit('update:badge'));
    this._setupListeners();
    // memstore is computed from a few different stores
    this._updateMemstore();
    this.txStateManager.store.subscribe(() => this._updateMemstore());
    this.preferencesStore.subscribe(() => this.checkWalletRequests());
    this.networkStore.subscribe(() => {
      this.networkGeneration += 1;
      this.checkWalletRequests();
      // Nonce locks belong to one network's provider, so use a new tracker
      // for each network.
      this.nonceTracker = this._createNonceTracker();
      this.pendingTxTracker.nonceTracker = this.nonceTracker;
      this._loadInterruptedGasDefaults();
      this._updateMemstore();
    });

    // request state update to finalize initialization
    // Pending transactions are checked again on every new block, so a skipped
    // first check (block tracking stopped before a block arrived) is harmless.
    this._updatePendingTxsAfterFirstBlock().catch((error) =>
      log.warn('TransactionController - first pending check skipped', error),
    );
  }

  /**
   * Gets the current chainId in the network store as a number, returning 0 if
   * the chainId parses to NaN.
   *
   * @returns {number} The numerical chainId.
   */
  getChainId() {
    const networkState = this.getSigningChainId
      ? this.getSigningChainId()
      : this.networkStore.getState();
    // eslint-disable-next-line radix
    const integerChainId = parseInt(networkState);
    if (Number.isNaN(integerChainId)) {
      return 0;
    }
    return integerChainId;
  }

  /**
   * Adds a tx to the txlist
   *
   * @param {object} txMeta - The transaction metadata to add.
   * @fires TransactionController#event:"${txMeta.id}:unapproved"
   */
  addTx(txMeta) {
    this.txStateManager.addTx(txMeta);
    this.emit(`${txMeta.id}:unapproved`, txMeta);
  }

  /**
   * Add a new unapproved transaction to the pipeline
   *
   * @returns {Promise<string>} the hash of the transaction after being submitted to the network
   * @param {object} txParams - txParams for the transaction
   * @param {object} opts - with the key origin to put the origin on the txMeta
   */
  async newUnapprovedTransaction(txParams, opts = {}) {
    log.debug(
      `EcfWalletController newUnapprovedTransaction ${JSON.stringify(txParams)}`,
    );

    const initialTxMeta = await this.addUnapprovedTransaction(
      txParams,
      opts.origin,
    );

    // listen for tx completion (success, fail)
    return new Promise((resolve, reject) => {
      this.txStateManager.once(
        `${initialTxMeta.id}:finished`,
        (finishedTxMeta) => {
          switch (finishedTxMeta.status) {
            case 'submitted':
              return resolve(finishedTxMeta.hash);
            case 'rejected':
              return reject(
                cleanErrorStack(
                  providerErrors.userRejectedRequest(
                    'ecf-wallet Tx Signature: User denied transaction signature.',
                  ),
                ),
              );
            case 'failed':
              return reject(
                cleanErrorStack(rpcErrors.internal(finishedTxMeta.err.message)),
              );
            default:
              return reject(
                cleanErrorStack(
                  rpcErrors.internal(
                    `ecf-wallet Tx Signature: Unknown problem: ${JSON.stringify(finishedTxMeta.txParams)}`,
                  ),
                ),
              );
          }
        },
      );
    });
  }

  /**
   * Validates and generates a txMeta with defaults and puts it in txStateManager
   * store.
   *
   * @param {object} txParams - The transaction parameters.
   * @param {string} origin - The origin of the request.
   * @returns {Promise<object>} Resolves with the new txMeta.
   */
  async addUnapprovedTransaction(txParams, origin) {
    const { txMeta, getCodeResponse } = await this._prepareTransaction(
      txParams,
      origin,
    );
    let defaulted;
    // A site's transaction is stored only once its defaults are known. The
    // origin throttler counts requests, so a request that fails after storing
    // its transaction would leave a prompt behind that no limit sees.
    if (origin === 'ecf-wallet') {
      defaulted = await this._addWalletTransaction(txMeta, getCodeResponse);
    } else {
      defaulted = await this.addTxGasDefaults(txMeta, getCodeResponse);
      defaulted.loadingDefaults = false;
      this.addTx(defaulted);
      this.emit('newUnapprovedTx', defaulted);
    }
    this._simulateTransaction(defaulted.id);
    return defaulted;
  }

  /**
   * Adds a transaction from the wallet's own send form. Unlike a request
   * through the provider, which answers only once the transaction is submitted,
   * this gives its ID as soon as it is stored, so that the form can open that
   * transaction rather than whichever is first in the queue.
   *
   * @param {object} txParams - The transaction parameters.
   * @returns {Promise<number>} The new transaction's ID.
   */
  async createSendTransaction(txParams) {
    const { txMeta, getCodeResponse } = await this._prepareTransaction(
      txParams,
      'ecf-wallet',
    );
    // Stores the transaction before it first waits.
    this._addWalletTransaction(txMeta, getCodeResponse)
      .then(({ id }) => this._simulateTransaction(id))
      .catch((error) =>
        log.warn('Unable to load the defaults of a new transaction', error),
      );
    return txMeta.id;
  }

  async _prepareTransaction(txParams, origin) {
    // validate
    const normalizedTxParams = txUtils.normalizeTxParams(txParams);

    txUtils.validateTxParams(normalizedTxParams);
    if (
      origin !== 'ecf-wallet' &&
      (normalizedTxParams.authorizationList !== undefined ||
        Number(normalizedTxParams.type) === 4)
    ) {
      throw new Error('External EIP-7702 transactions are not supported');
    }
    if (
      normalizedTxParams.chainId &&
      Number(normalizedTxParams.chainId) !== this.getChainId()
    ) {
      throw new Error(
        'Transaction chainId does not match the selected network',
      );
    }

    /**
     * `generateTxMeta` adds the default txMeta properties to the passed object.
     * These include the tx's `id`. As we use the id for determining order of
     * txes in the tx-state-manager, it is necessary to call the asynchronous
     * method `this._determineTransactionCategory` after `generateTxMeta`.
     */
    const txMeta = this.txStateManager.generateTxMeta({
      txParams: normalizedTxParams,
      signingChainId: this.getChainId(),
      type: TRANSACTION_TYPE_STANDARD,
    });

    if (origin === 'ecf-wallet') {
      // Assert the from address is the selected address
      if (normalizedTxParams.from !== this.getSelectedAddress()) {
        throw rpcErrors.internal({
          message: `Internally initiated transaction is using invalid account.`,
          data: {
            origin,
            fromAddress: normalizedTxParams.from,
            selectedAddress: this.getSelectedAddress(),
          },
        });
      }
    } else {
      // Assert that the origin has permissions to initiate transactions from
      // the specified address
      const permittedAddresses = await this.getPermittedAccounts(origin);
      if (!permittedAddresses.includes(normalizedTxParams.from)) {
        throw providerErrors.unauthorized({ data: { origin } });
      }
    }

    txMeta.origin = origin;

    // An account migrated to a post-quantum key sends frame transactions,
    // which carry no access list or authorizations.
    const postQuantum = await this._getPostQuantumStatus(
      normalizedTxParams.from,
    );
    if (postQuantum.status === POST_QUANTUM_STATUS.MIGRATED) {
      this.postQuantum.assertSupported(normalizedTxParams);
      txMeta.postQuantum = { keyHash: postQuantum.keyHash };
    }

    const { transactionCategory, getCodeResponse } =
      await this._determineTransactionCategory(txParams);
    txMeta.transactionCategory = transactionCategory;
    txMeta.securityAlerts = await this._getSecurityAlerts(txMeta.txParams);

    // ensure value
    txMeta.txParams.value = txMeta.txParams.value
      ? ethUtil.addHexPrefix(txMeta.txParams.value)
      : '0x0';

    return { txMeta, getCodeResponse };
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
  async requestWalletTransaction(
    txParams,
    { purpose, assertCurrent, delegation } = {},
  ) {
    const { networkGeneration } = this;
    const check = () => {
      this.assertNetworkGeneration(networkGeneration);
      assertCurrent?.();
    };
    check();
    const { txMeta, getCodeResponse } = await this._prepareTransaction(
      txParams,
      'ecf-wallet',
    );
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
    await this.addTxGasDefaults(txMeta, getCodeResponse);
    check();
    txMeta.loadingDefaults = false;
    const request = {
      check,
      delegation,
      intent: cloneDeep(txMeta.txParams),
    };
    this.walletRequests.set(txMeta.id, request);
    const finished = new Promise((resolve, reject) => {
      const onFinished = (finishedTxMeta) => {
        this.walletRequests.delete(txMeta.id);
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
      this.addTx(txMeta);
      this.emit('newUnapprovedTx', txMeta);
      // An ordinary self-call would simulate different code. Never send a
      // signed delegation to an RPC for a preview.
      if (!delegation) {
        this._simulateTransaction(txMeta.id);
      }
    } catch (error) {
      this.walletRequests.delete(txMeta.id);
      this.txStateManager.removeListener(
        `${txMeta.id}:finished`,
        request.onFinished,
      );
      throw error;
    }
    return { txMeta, finished };
  }

  /** Settle obsolete approval requests even if their network is now hidden. */
  checkWalletRequests() {
    for (const [id, request] of this.walletRequests) {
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

  _assertWalletIntent(txMeta) {
    const request = this.walletRequests.get(txMeta.id);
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

  /**
   * Adds the default fees and gas limit to the tx params
   *
   * @param {object} txMeta - the txMeta object
   * @param {string} [getCodeResponse] - The getCode result for the recipient,
   * attached to a gas estimation error for debugging.
   * @returns {Promise<object>} resolves with txMeta
   */
  async addTxGasDefaults(txMeta, getCodeResponse) {
    const fees = await this._getDefaultFees(txMeta);
    txMeta.txParams = applyFees({ ...txMeta.txParams }, fees);
    txUtils.validateTxParams(txMeta.txParams);
    const { gasLimit: defaultGasLimit, simulationFails } =
      await this._getDefaultGasLimit(txMeta, getCodeResponse);

    // A stored transaction may have been edited while the lookups ran.
    // eslint-disable-next-line no-param-reassign
    txMeta = this.txStateManager.getTx(txMeta.id) ?? txMeta;
    applyFees(txMeta.txParams, fees);
    if (simulationFails) {
      txMeta.simulationFails = simulationFails;
    }
    if (defaultGasLimit && !txMeta.txParams.gas) {
      txMeta.txParams.gas = defaultGasLimit;
    }
    await this._addPostQuantumEstimate(txMeta);
    return txMeta;
  }

  /**
   * The post-quantum status of an account on the selected chain; an account
   * whose ECDSA key is disabled under someone else's key cannot be used.
   *
   * @private
   * @param {string} address - The account.
   * @returns {Promise<object>} Its status (see PostQuantumTransactions).
   */
  async _getPostQuantumStatus(address) {
    if (!this.postQuantum) {
      return { status: POST_QUANTUM_STATUS.NONE };
    }
    const { networkGeneration } = this;
    const chainId = this.getChainId();
    const check = () => this.assertNetworkGeneration(networkGeneration);
    const status = await this.postQuantum.getStatus(address);
    check();
    if (status.status === POST_QUANTUM_STATUS.MIGRATED) {
      // Discovery may not have run yet after restoring a wallet. Refresh
      // before quoting and signing, including changes from another device.
      await this.postQuantum.syncSignatureUsage(
        address,
        chainId,
        status.keyHash,
        check,
      );
      check();
    }
    if (status.status === POST_QUANTUM_STATUS.FOREIGN) {
      throw new Error(
        'This account is controlled by a post-quantum key this wallet does not hold on this network',
      );
    }
    return status;
  }

  /**
   * Adds the total gas and fee budget of a post-quantum transaction, which
   * its proof frame makes far larger than the call's own gas.
   *
   * @private
   * @param {object} txMeta - The transaction metadata, modified in place.
   */
  async _addPostQuantumEstimate(txMeta) {
    if (!txMeta.postQuantum || !txMeta.txParams.gas) {
      return;
    }
    const { key } = await this.postQuantum.getKey(txMeta.txParams.from);
    Object.assign(
      txMeta.postQuantum,
      await this.postQuantum.estimate(
        txMeta.txParams,
        this.getChainId(),
        key.publicKey,
      ),
    );
  }

  /**
   * Makes an unapproved post-quantum ETH send from the wallet's send form
   * send the whole balance (the form's Max): its value becomes the balance
   * less the transaction's fee budget, which is charged up front and is far
   * more than a plain send's. Fee edits keep it fitted (see
   * updateTransaction).
   *
   * @param {number} txId - The transaction's id.
   * @returns {Promise<object>} The updated txMeta.
   */
  async setPostQuantumSendMax(txId) {
    const stored = this._getUnapprovedTx(txId);
    if (
      !stored.postQuantum ||
      stored.loadingDefaults ||
      this.walletRequests.has(txId) ||
      stored.walletPurpose ||
      stored.frameReplacement
    ) {
      throw new Error('Only a post-quantum transaction is fitted this way');
    }
    if (stored.origin !== 'ecf-wallet' || stored.txParams.data) {
      throw new Error('Only an ETH send from the wallet can send the maximum');
    }
    return this._withLatestEdit(txId, { sendMax: true }, async (isLatest) => {
      const txMeta = cloneDeep(stored);
      txMeta.postQuantum = { keyHash: stored.postQuantum.keyHash };
      await this._fitPostQuantumSendMax(txMeta);
      if (!isLatest()) {
        return this._getUnapprovedTx(txId);
      }
      this.txStateManager.updateTx(
        txMeta,
        'confTx: sends the whole balance less the post-quantum fee',
      );
      this._simulateTransaction(txId);
      return txMeta;
    });
  }

  // The newest edit owns the write, even when an older lookup resolves last.
  async _withLatestEdit(id, revision, edit) {
    const { networkGeneration } = this;
    this.pendingEdits.set(id, revision);
    try {
      return await edit(() => {
        this.assertNetworkGeneration(networkGeneration);
        this._getUnapprovedTx(id);
        return this.pendingEdits.get(id) === revision;
      });
    } catch (error) {
      if (this.pendingEdits.get(id) !== revision) {
        return false;
      }
      throw error;
    } finally {
      if (this.pendingEdits.get(id) === revision) {
        this.pendingEdits.delete(id);
      }
    }
  }

  /**
   * Sets a post-quantum send's value to the balance less its fee budget, and
   * adds the estimate. The budget depends on the encoded size, the value's
   * included, so it is refitted for the value sent; a smaller value never
   * encodes longer, so this settles within a few rounds.
   *
   * @private
   * @param {object} txMeta - The transaction metadata, modified in place.
   */
  async _fitPostQuantumSendMax(txMeta) {
    const { from } = txMeta.txParams;
    const balance = BigInt(await this.query.getBalance(from, 'latest'));
    let fee = 0n;
    for (let round = 0; round < 5; round++) {
      if (balance <= fee) {
        break;
      }
      txMeta.txParams.value = `0x${(balance - fee).toString(16)}`;
      await this._addPostQuantumEstimate(txMeta);
      // It fits when the budget for this value is no more than was left.
      const needed = BigInt(txMeta.postQuantum.maxFee);
      if (needed <= fee) {
        txMeta.postQuantum.sendMax = true;
        return;
      }
      fee = needed;
    }
    throw new Error('The balance does not cover the post-quantum fee');
  }

  /**
   * Stores a transaction from the wallet's own send form, then adds its gas
   * defaults. The form has already moved to the confirmation page, so a
   * failure still leaves a transaction there to show.
   *
   * @private
   * @param {object} txMeta - The transaction metadata.
   * @param {string} [getCodeResponse] - The getCode result for the recipient.
   * @returns {Promise<object>} Resolves with the stored txMeta.
   */
  async _addWalletTransaction(txMeta, getCodeResponse) {
    this.addTx(txMeta);
    this.emit('newUnapprovedTx', txMeta);

    let defaulted;
    try {
      defaulted = await this.addTxGasDefaults(txMeta, getCodeResponse);
    } catch (error) {
      log.warn(error);
      const stored = this.txStateManager.getTx(txMeta.id);
      stored.loadingDefaults = false;
      this.txStateManager.updateTx(stored, 'Failed to calculate gas defaults.');
      throw error;
    }

    defaulted.loadingDefaults = false;
    // save txMeta
    this.txStateManager.updateTx(
      defaulted,
      'Added new unapproved transaction.',
    );
    return defaulted;
  }

  async _getDefaultFees({ txParams: params, origin, delegation }) {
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
    const block = await this.query.getBlockByNumber('latest', false);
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
      gasPrice: params.gasPrice || (await this.query.gasPrice()),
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
    const price = await this.query.gasPrice();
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

  _createNonceTracker() {
    return new NonceTracker({
      provider: this.provider,
      blockTracker: this.blockTracker,
      getPendingTransactions: this.txStateManager.getPendingTransactions.bind(
        this.txStateManager,
      ),
      getConfirmedTransactions:
        this.txStateManager.getConfirmedTransactions.bind(this.txStateManager),
    });
  }

  /**
   * Gets default gas limit, or debug information about why gas estimate failed.
   *
   * @param {object} txMeta - The txMeta object
   * @param {string} [getCodeResponse] - The getCode result for the recipient, used for debugging purposes
   * @returns {Promise<object>} Object containing the default gas limit, or the simulation failure object
   */
  async _getDefaultGasLimit(txMeta, getCodeResponse) {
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

    this.addTx(newTxMeta);
    await this.approveTransaction(newTxMeta.id);
    return newTxMeta;
  }

  // A cancellation can be much smaller than the original frame transaction.
  // Raise the price enough to bump the aggregate fee, then show that exact
  // budget for approval instead of using the legacy auto-submit path.
  async _proposeFrameReplacement(original, type, params) {
    const { networkGeneration } = this;
    if (
      original.status !== 'submitted' ||
      original.signingChainId !== this.getChainId() ||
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
    const { txMeta } = await this._prepareTransaction(
      { ...call, from: params.from.toLowerCase() },
      'ecf-wallet',
    );
    if (txMeta.postQuantum?.keyHash !== original.postQuantum.keyHash) {
      throw new Error('The post-quantum signing key changed');
    }
    await this._addPostQuantumEstimate(txMeta);
    this.assertNetworkGeneration(networkGeneration);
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
    this._checkFrameReplacement(txMeta);
    const existing = Object.values(
      this.txStateManager.getUnapprovedTxList(),
    ).find((tx) => tx.frameReplacement?.originalId === original.id);
    if (existing) {
      throw new Error('Review or reject the pending replacement first');
    }
    this.addTx(txMeta);
    this.emit('newUnapprovedTx', txMeta);
    this._simulateTransaction(txMeta.id);
    return txMeta;
  }

  _checkFrameReplacement(txMeta) {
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

  /**
   * updates the txMeta in the txStateManager
   *
   * @param {object} txMeta - the updated txMeta
   * @returns {Promise<boolean>} Whether this edit was still the latest.
   */
  async updateTransaction(txMeta) {
    txUtils.validateTxParams(txMeta.txParams);
    const stored = this._getUnapprovedTx(txMeta.id);
    this._assertWalletIntent(txMeta);
    this._assertOnlyApprovalAmountChanged(stored, txMeta);
    if (stored.postQuantum && stored.loadingDefaults) {
      throw new Error('Wait for the post-quantum fee estimate');
    }
    // Preserve Max even when its first balance lookup is still in flight.
    // An explicit amount change ends Max, including on subsequent edits.
    const sendMax = Boolean(
      stored.postQuantum &&
      (this.pendingEdits.get(txMeta.id)?.sendMax ??
        stored.postQuantum.sendMax) &&
      BigInt(stored.txParams.value ?? 0) === BigInt(txMeta.txParams.value ?? 0),
    );
    return this._withLatestEdit(txMeta.id, { sendMax }, async (isLatest) => {
      let { securityAlerts, transactionCategory } = stored;
      if (
        stored.txParams.to !== txMeta.txParams.to ||
        stored.txParams.data !== txMeta.txParams.data
      ) {
        // The category picks the confirmation page, so it has to follow an
        // edit that turns a token transfer into an ETH send, or the reverse.
        [securityAlerts, { transactionCategory }] = await Promise.all([
          this._getSecurityAlerts(txMeta.txParams),
          this._determineTransactionCategory(txMeta.txParams),
        ]);
      }
      // The checks are async, so the transaction may have been approved since.
      const edited = this._editedTxMeta(txMeta);
      if (edited.postQuantum) {
        edited.postQuantum = { keyHash: edited.postQuantum.keyHash };
        if (sendMax) {
          await this._fitPostQuantumSendMax(edited);
        } else {
          await this._addPostQuantumEstimate(edited);
        }
      }
      if (!isLatest()) {
        return false;
      }
      this._checkFrameReplacement(edited);
      this.txStateManager.updateTx(
        { ...edited, securityAlerts, transactionCategory },
        'confTx: user updated transaction',
      );
      // Fee edits do not change the balance-change preview.
      if (simulationInputsChanged(stored.txParams, edited.txParams)) {
        this._simulateTransaction(txMeta.id);
      }
      return true;
    });
  }

  /**
   * Previews an unapproved transaction's balance changes in the background,
   * with eth_simulateV1 on the wallet's own provider, and stores the result
   * on the txMeta as `simulation`. The preview is display-only: it never
   * blocks or changes the transaction, and a failure only leaves it
   * unavailable.
   *
   * @private
   * @param {number} txId - The transaction's id.
   */
  _simulateTransaction(txId) {
    const txMeta = this.txStateManager.getTx(txId);
    if (
      !txMeta ||
      txMeta.delegation ||
      txMeta.status !== TRANSACTION_STATUS_UNAPPROVED
    ) {
      return;
    }
    const run = (this.simulationRuns.get(txId) || 0) + 1;
    this.simulationRuns.set(txId, run);
    const { networkGeneration } = this;
    const txParams = { ...txMeta.txParams };
    // The UI treats a preview loading for too long as unavailable, in case a
    // network change interrupted it.
    txMeta.simulation = {
      status: SIMULATION_STATUS.LOADING,
      startedAt: Date.now(),
    };
    this.txStateManager.updateTx(
      txMeta,
      'transactions#simulateTransaction: started balance-change preview',
    );
    simulateTransaction({
      txParams,
      request: createProviderRequest(this.provider),
      query: this.query,
    })
      .then((simulation) => {
        if (this.simulationRuns.get(txId) !== run) {
          return undefined;
        }
        this.simulationRuns.delete(txId);
        const current = this.txStateManager.getTx(txId);
        if (
          networkGeneration !== this.networkGeneration ||
          !current ||
          current.status !== TRANSACTION_STATUS_UNAPPROVED ||
          simulationInputsChanged(txParams, current.txParams)
        ) {
          return undefined;
        }
        current.simulation = simulation;
        this.txStateManager.updateTx(
          current,
          'transactions#simulateTransaction: added balance-change preview',
        );
        return undefined;
      })
      .catch((error) => log.warn('Transaction simulation failed', error));
  }

  /**
   * updates and approves the transaction
   *
   * @param {object} txMeta - The transaction metadata, as edited by the user.
   */
  async updateAndApproveTransaction(txMeta) {
    txUtils.validateTxParams(txMeta.txParams);
    const stored = this._getUnapprovedTx(txMeta.id);
    this._assertSameCounterparties(stored, txMeta);
    this._assertWalletIntent(txMeta);
    this._assertOnlyApprovalAmountChanged(stored, txMeta);
    if (this.pendingEdits.has(stored.id)) {
      throw new Error('Wait for the latest fee edit to finish');
    }
    // The spending-limit UI supplies the custom amount at confirmation.
    // Its only permitted change is validated above. The signer still checks
    // the resulting encoded transaction against the approved fee.
    const customLimit = decodeCall(stored.txParams.data)?.kind === 'approve';
    const reviewed = customLimit
      ? { ...stored.txParams, data: txMeta.txParams.data }
      : stored.txParams;
    if (
      stored.postQuantum &&
      (stored.loadingDefaults ||
        !stored.postQuantum.maxFee ||
        stored.postQuantum.maxFee !== txMeta.postQuantum?.maxFee ||
        Boolean(stored.postQuantum.signatureHistoryUncertain) !==
          Boolean(txMeta.postQuantum?.signatureHistoryUncertain) ||
        !isEqual(reviewed, txMeta.txParams))
    ) {
      throw new Error(
        'Review the updated post-quantum transaction and maximum fee before approving',
      );
    }
    // Nothing is awaited between the status check and approveTransaction
    // setting the status to approved, so a second approval fails the check.
    this.txStateManager.updateTx(
      this._editedTxMeta(txMeta),
      'confTx: user approved transaction',
    );
    await this.approveTransaction(txMeta.id);
  }

  /**
   * Returns a stored transaction that is still awaiting the user's approval.
   *
   * @private
   * @param {number} txId - The transaction's id.
   * @returns {object} The stored transaction metadata.
   * @throws {Error} If the transaction is unknown or no longer unapproved.
   */
  _getUnapprovedTx(txId) {
    const stored = this.txStateManager.getTx(txId);
    if (!stored || stored.status !== TRANSACTION_STATUS_UNAPPROVED) {
      throw new Error(`Transaction ${txId} is not awaiting approval`);
    }
    return stored;
  }

  /**
   * Applies the user's edits to a stored unapproved transaction. A UI copy
   * may be stale, so the fields the wallet owns come from the stored copy.
   *
   * @private
   * @param {object} txMeta - The transaction metadata, as edited by the user.
   * @returns {object} The transaction metadata to store.
   */
  _editedTxMeta(txMeta) {
    const stored = this._getUnapprovedTx(txMeta.id);
    return {
      ...txMeta,
      delegation: stored.delegation,
      frameReplacement: stored.frameReplacement,
      loadingDefaults: stored.loadingDefaults,
      type: stored.type,
      status: stored.status,
      origin: stored.origin,
      ecfWalletNetworkId: stored.ecfWalletNetworkId,
      signingChainId: stored.signingChainId,
      securityAlerts: stored.securityAlerts,
      simulation: stored.simulation,
      history: stored.history,
      // Set by the background only; recomputed below from the edited params.
      postQuantum: stored.postQuantum,
      walletPurpose: stored.walletPurpose,
    };
  }

  /**
   * sets the tx status to approved
   * auto fills the nonce
   * signs the transaction
   * publishes the transaction
   * if any of these steps fails the tx status will be set to failed
   *
   * @param {number} txId - the tx's Id
   */
  async approveTransaction(txId) {
    // Approval is async, so track what is currently being signed so that a
    // repeated approval does not increment the nonce and resubmit a
    // transaction that is already being incremented and signed.
    if (this.inProcessOfSigning.has(txId)) {
      return;
    }
    this.inProcessOfSigning.add(txId);
    try {
      await this._approveTransaction(txId);
    } finally {
      this.inProcessOfSigning.delete(txId);
    }
  }

  /**
   * Approves, signs and publishes a transaction; see `approveTransaction`.
   * Callers must ensure the transaction is not already being approved.
   *
   * @private
   * @param {number} txId - the tx's Id
   */
  async _approveTransaction(txId) {
    const { networkGeneration } = this;
    const request = this.walletRequests.get(txId);
    let nonceLock;
    try {
      const proposed = this.txStateManager.getTx(txId);
      if (proposed) {
        this._assertWalletIntent(proposed);
      }
      this.txStateManager.setTxStatusApproved(txId);
      // get next nonce
      const txMeta = this.txStateManager.getTx(txId);
      const fromAddress = txMeta.txParams.from;
      // wait for a nonce
      nonceLock = await this.nonceTracker.getNonceLock(fromAddress);
      this.assertNetworkGeneration(networkGeneration);
      // add nonce to txParams
      // Preserve explicit and replacement nonces; otherwise allocate the next nonce.
      const nonce =
        txMeta.txParams.nonce === undefined
          ? nonceLock.nextNonce
          : txMeta.txParams.nonce;

      txMeta.txParams.nonce = ethUtil.addHexPrefix(nonce.toString(16));
      // add nonce debugging information to txMeta
      txMeta.nonceDetails = nonceLock.nonceDetails;
      this.txStateManager.updateTx(txMeta, 'transactions#approveTransaction');
      // sign transaction
      const rawTx = await this.signTransaction(txId, request);
      request?.check();
      await this.publishTransaction(txId, rawTx, networkGeneration);
      // must set transaction to submitted/failed before releasing lock
      nonceLock.releaseLock();
    } catch (err) {
      // this is try-catch wrapped so that we can guarantee that the nonceLock is released
      try {
        this.txStateManager.setTxStatusFailed(txId, err);
      } catch (err2) {
        log.error(err2);
      }
      // must set transaction to submitted/failed before releasing lock
      if (nonceLock) {
        nonceLock.releaseLock();
      }
      // continue with error chain
      throw err;
    }
  }

  /**
   * adds the chain id and signs the transaction and set the status to signed
   *
   * @param {number} txId - the tx's Id
   * @param {object} [request] - Wallet request under the nonce lock.
   * @returns {Promise<string>} rawTx
   */
  async signTransaction(txId, request) {
    const { networkGeneration } = this;
    const txMeta = this.txStateManager.getTx(txId);
    // add network/chain id
    const chainId = this.getChainId();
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
    this.assertNetworkGeneration(networkGeneration);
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
        txMeta.status !== TRANSACTION_STATUS_APPROVED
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
    const ethTx = await this.signEthTx(unsignedTx, fromAddress);
    this.assertNetworkGeneration(networkGeneration);
    if (this.getChainId() !== chainId) {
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
    txMeta.r = signatureHex(ethTx.r);
    txMeta.s = signatureHex(ethTx.s);
    txMeta.v = signatureHex(ethTx.v);

    this.txStateManager.updateTx(
      txMeta,
      'transactions#signTransaction: add r, s, v values',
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
    this.assertNetworkGeneration(networkGeneration);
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
    if (this.getChainId() !== chainId) {
      throw new Error(
        'Network changed while signing. Please submit the transaction again.',
      );
    }
    txMeta.txParams.chainId = `0x${chainId.toString(16)}`;
    txMeta.postQuantum = {
      ...txMeta.postQuantum,
      keyHash: signed.keyHash,
      maxGas: signed.maxGas,
      maxFee: signed.maxFee,
      hash: signed.hash,
      signatures: signed.signatures,
      nearSignatureLimit: signed.nearLimit,
    };
    this.txStateManager.updateTx(
      txMeta,
      'transactions#signTransaction: post-quantum frame transaction',
    );
    this.txStateManager.setTxStatusSigned(txMeta.id);
    return signed.rawTx;
  }

  assertNetworkGeneration(generation) {
    if (generation !== this.networkGeneration) {
      throw new Error(
        'Network changed while signing. Please submit the transaction again.',
      );
    }
  }

  /**
   * publishes the raw tx and sets the txMeta to submitted
   *
   * @param {number} txId - the tx's Id
   * @param {string} rawTx - the hex string of the serialized signed transaction
   * @param {number} networkGeneration - the network generation when approval began
   * @returns {Promise<void>}
   */
  async publishTransaction(
    txId,
    rawTx,
    networkGeneration = this.networkGeneration,
  ) {
    this.assertNetworkGeneration(networkGeneration);
    const txMeta = this.txStateManager.getTx(txId);
    const chainId = txMeta?.signingChainId ?? txMeta?.txParams?.chainId;
    if (
      !txMeta ||
      (chainId !== undefined && Number(chainId) !== this.getChainId())
    ) {
      throw new Error(
        'Network changed before publishing. Please submit the transaction again.',
      );
    }
    txMeta.rawTx = rawTx;
    this.txStateManager.updateTx(txMeta, 'transactions#publishTransaction');
    let txHash;
    // A frame transaction's hash is not keccak256(rawTx): it binds the
    // signature hash to the proofs.
    const expectedHash =
      txMeta.postQuantum?.hash ??
      ethUtil.bytesToHex(
        keccak256(ethUtil.toBytes(ethUtil.addHexPrefix(rawTx))),
      );
    try {
      txHash = await this.query.sendRawTransaction(rawTx);
    } catch (error) {
      // A node can accept the transaction and its answer still get lost. If it
      // was then marked failed, the user could be led to pay twice.
      if (
        txUtils.isKnownTransactionError(error) ||
        (await this._isTransactionOnNetwork(expectedHash))
      ) {
        txHash = expectedHash;
      } else {
        throw error;
      }
    }
    if (
      txMeta.postQuantum &&
      String(txHash).toLowerCase() !== expectedHash.toLowerCase()
    ) {
      log.warn(
        `TransactionController - node returned frame transaction hash ${txHash}, expected ${expectedHash}`,
      );
      txHash = expectedHash;
    }
    this.setTxHash(txId, txHash);

    this.txStateManager.setTxStatusSubmitted(txId);
  }

  /**
   * Whether the network has a transaction, pending or mined.
   *
   * @private
   * @param {string} hash - The transaction's hash.
   * @returns {Promise<boolean>} False if it does not, or that is unknown.
   */
  async _isTransactionOnNetwork(hash) {
    try {
      const transaction = await this.query.getTransactionByHash(hash);
      return transaction?.hash?.toLowerCase() === hash.toLowerCase();
    } catch (error) {
      log.warn(error);
      return false;
    }
  }

  /**
   * Stores the receipt, sets the status of the transaction to confirmed and sets the status of
   * nonce duplicates as dropped
   *
   * @param {number} txId - The tx's ID
   * @param {object} txReceipt - The transaction receipt.
   * @returns {Promise<void>}
   */
  async confirmTransaction(txId, txReceipt) {
    const txMeta = this.txStateManager.getTx(txId);

    if (!txMeta) {
      return;
    }

    try {
      // store the receipt before marking the transaction confirmed, so the
      // ui has it when it receives the update
      txMeta.txReceipt = { ...txReceipt };
      // A frame transaction succeeded only if every frame did.
      if (txMeta.postQuantum && txReceipt) {
        txMeta.txReceipt.status = frameReceiptSucceeded(txReceipt)
          ? '0x1'
          : '0x0';
      }

      this.txStateManager.updateTx(
        txMeta,
        'transactions#confirmTransaction - add txReceipt',
      );
    } catch (err) {
      log.error(err);
    }

    this.txStateManager.setTxStatusConfirmed(txId);
    this._markNonceDuplicatesDropped(txId);
  }

  /**
   * Convenience method for the ui thats sets the transaction to rejected
   *
   * @param {number} txId - the tx's Id
   * @returns {Promise<void>}
   */
  async cancelTransaction(txId) {
    this.txStateManager.setTxStatusRejected(txId);
  }

  /**
   * Sets the txHas on the txMeta
   *
   * @param {number} txId - the tx's Id
   * @param {string} txHash - the hash for the txMeta
   */
  setTxHash(txId, txHash) {
    // Add the tx hash to the persisted meta-tx object
    const txMeta = this.txStateManager.getTx(txId);
    txMeta.hash = txHash;
    this.txStateManager.updateTx(txMeta, 'transactions#setTxHash');
  }

  //
  //           PRIVATE METHODS
  //
  /** maps methods for convenience*/
  _mapMethods() {
    /**
     * Gets the memory store state.
     *
     * @returns {object} the state in transaction controller
     */
    this.getState = () => this.memStore.getState();

    /**
     * Gets the current network.
     *
     * @returns {string|number} the network number stored in networkStore
     */
    this.getNetwork = () => this.networkStore.getState();

    /**
     * Gets the selected address.
     *
     * @returns {string} the user selected address
     */
    this.getSelectedAddress = () =>
      this.preferencesStore.getState().selectedAddress;

    /**
     * Counts the unapproved transactions.
     *
     * @returns {number} the number of transactions whose status is unapproved
     */
    this.getUnapprovedTxCount = () =>
      Object.keys(this.txStateManager.getUnapprovedTxList()).length;

    /**
     * see txStateManager
     *
     * @param {object} opts - The filter options, passed to txStateManager.
     * @returns {Array<object>} The matching txMetas.
     */
    this.getFilteredTxList = (opts) =>
      this.txStateManager.getFilteredTxList(opts);
  }

  // called once on startup
  async _updatePendingTxsAfterFirstBlock() {
    // wait for first block so we know we're ready
    await this.blockTracker.getLatestBlock();
    // get status update for all pending transactions (for the current network)
    await this.pendingTxTracker.updatePendingTxs();
  }

  /**
   * Cleans up after a restart, as upstream's TransactionController does. A
   * site's request for an unapproved transaction did not survive it, and the
   * site is told to retry, so the transaction is dropped rather than left for
   * the user to approve a second time. A transaction approved or signed but
   * not yet submitted was interrupted, so it is marked failed. This covers
   * every network, not only the selected one.
   */
  _onBootCleanUp() {
    this.txStateManager.clearUnapprovedTxs();
    this.txStateManager
      .getFullTxList()
      .filter(({ status }) =>
        [TRANSACTION_STATUS_APPROVED, TRANSACTION_STATUS_SIGNED].includes(
          status,
        ),
      )
      .forEach((txMeta) => {
        const error = new Error(
          `Transaction found as "${txMeta.status}" during boot - possibly stuck during signing or submission`,
        );
        this.txStateManager.setTxStatusFailed(txMeta.id, error);
      });
  }

  /**
   * Finishes loading the gas defaults of unapproved transactions on the
   * newly selected network whose loading a network change interrupted.
   * Approved transactions are left alone, since one may be in the middle of
   * signing, such as on a hardware wallet.
   */
  _loadInterruptedGasDefaults() {
    this.txStateManager
      .getFilteredTxList({
        status: TRANSACTION_STATUS_UNAPPROVED,
        loadingDefaults: true,
      })
      .forEach((tx) => {
        this.addTxGasDefaults(tx)
          .then((txMeta) => {
            txMeta.loadingDefaults = false;
            this.txStateManager.updateTx(
              txMeta,
              'transactions: gas estimation after network change',
            );
            return undefined;
          })
          .catch((error) => {
            const txMeta = this.txStateManager.getTx(tx.id);
            txMeta.loadingDefaults = false;
            this.txStateManager.updateTx(
              txMeta,
              'failed to estimate gas after network change.',
            );
            this.txStateManager.setTxStatusFailed(txMeta.id, error);
          });
      });
  }

  /**
   * is called in constructor applies the listeners for pendingTxTracker txStateManager
   * and blockTracker
   */
  _setupListeners() {
    this.txStateManager.on(
      'tx:status-update',
      this.emit.bind(this, 'tx:status-update'),
    );
    this._setupBlockTrackerListener();
    this.pendingTxTracker.on('tx:warning', (txMeta) => {
      this.txStateManager.updateTx(
        txMeta,
        'transactions/pending-tx-tracker#event: tx:warning',
      );
    });
    this.pendingTxTracker.on(
      'tx:failed',
      this.txStateManager.setTxStatusFailed.bind(this.txStateManager),
    );
    this.pendingTxTracker.on('tx:confirmed', (txId, transactionReceipt) =>
      this.confirmTransaction(txId, transactionReceipt),
    );
    this.pendingTxTracker.on(
      'tx:dropped',
      this.txStateManager.setTxStatusDropped.bind(this.txStateManager),
    );
    this.pendingTxTracker.on('tx:block-update', (txMeta, latestBlockNumber) => {
      if (!txMeta.firstRetryBlockNumber) {
        txMeta.firstRetryBlockNumber = latestBlockNumber;
        this.txStateManager.updateTx(
          txMeta,
          'transactions/pending-tx-tracker#event: tx:block-update',
        );
      }
    });
    this.pendingTxTracker.on('tx:retry', (txMeta) => {
      if (!Object.prototype.hasOwnProperty.call(txMeta, 'retryCount')) {
        txMeta.retryCount = 0;
      }
      txMeta.retryCount += 1;
      this.txStateManager.updateTx(
        txMeta,
        'transactions/pending-tx-tracker#event: tx:retry',
      );
    });
  }

  /**
   * The confirmation's alerts describe who receives funds or permissions. A
   * change to those at approval time would skip that review, so it is refused.
   * Amounts may change, for example with a custom spending limit.
   *
   * @param {object} [stored] - The stored txMeta.
   * @param {object} updated - The txMeta as approved by the user.
   */
  _assertSameCounterparties(stored, updated) {
    if (!stored) {
      return;
    }
    const parties = ({ txParams: { to, data } }) => {
      const call = decodeCall(data);
      return [to, call?.recipient, call?.spender].map((address) =>
        address?.toLowerCase(),
      );
    };
    if (
      parties(stored).some(
        (address, index) => address !== parties(updated)[index],
      )
    ) {
      throw new Error(
        'The transaction recipient changed after it was reviewed. Review it again.',
      );
    }
  }

  /**
   * A custom spending limit may change only the amount an approval grants.
   * Every other byte of the reviewed call, including calldata after its
   * arguments, must stay as reviewed, so an edit cannot change what the
   * approval means without the review that produced its alerts.
   *
   * @param {object} stored - The stored txMeta.
   * @param {object} updated - The txMeta as edited by the user.
   */
  _assertOnlyApprovalAmountChanged(stored, updated) {
    const before = stored.txParams.data?.toLowerCase();
    const after = updated.txParams.data?.toLowerCase();
    const kind = decodeCall(before)?.kind;
    if (before === after || (kind !== 'approve' && kind !== 'approveAll')) {
      return;
    }
    // approve(spender, amount), the only call whose limit the user can edit:
    // the amount is the second argument word.
    const amountStart = 2 + 8 + 64;
    const amountEnd = amountStart + 64;
    if (
      before.slice(2, 10) !== '095ea7b3' ||
      after?.length !== before.length ||
      after.slice(0, amountStart) !== before.slice(0, amountStart) ||
      after.slice(amountEnd) !== before.slice(amountEnd) ||
      decodeCall(after)?.malformed !== false
    ) {
      throw new Error(
        'Only the spending limit of an approval can change after it was reviewed. Review it again.',
      );
    }
  }

  /**
   * Runs the on-device checks for a new transaction. A failing check must not
   * block the transaction, so errors yield an alert that the checks failed.
   *
   * @param {object} txParams - The transaction.
   * @returns {Promise<object[]>} Alerts to show with the confirmation.
   */
  async _getSecurityAlerts(txParams) {
    if (!this.getSecurityContext) {
      return [];
    }
    try {
      const { ownAccounts, contacts, tokenContracts } =
        this.getSecurityContext();
      const knownAddresses = new Set(contacts);
      for (const {
        txParams: previous,
        status,
      } of this.txStateManager.getTxList()) {
        if (['submitted', 'confirmed'].includes(status) && previous.to) {
          const recipient = decodeCall(previous.data)?.recipient || previous.to;
          knownAddresses.add(recipient.toLowerCase());
        }
      }
      return await getTransactionAlerts({
        txParams,
        getCode: (address) => this.query.getCode(address),
        call: (address, signature, outputTypes, args) =>
          callContract(this.query, address, signature, outputTypes, args),
        ownAccounts,
        knownAddresses,
        tokenContracts,
      });
    } catch (error) {
      log.warn('Transaction checks failed', error);
      return [checksFailedAlert()];
    }
  }

  /**
   * Returns a category for a transaction out of the following list: sentEther, transfer, approve,
   * transferfrom, contractDeployment, contractInteraction
   *
   * @param {object} txParams - The transaction parameters.
   * @returns {Promise<{ transactionCategory: string, getCodeResponse: string | null | undefined }>}
   * The category, and the getCode result for the recipient when it was fetched.
   */
  async _determineTransactionCategory(txParams) {
    const { data, to } = txParams;
    const { name } = (data && decodeTokenMethod(data)) || {};
    const tokenMethodName = [
      TOKEN_METHOD_APPROVE,
      TOKEN_METHOD_TRANSFER,
      TOKEN_METHOD_TRANSFER_FROM,
    ].find((methodName) => methodName === name && name.toLowerCase());

    let result;
    if (txParams.data && tokenMethodName) {
      result = tokenMethodName;
    } else if (txParams.data && !to) {
      result = DEPLOY_CONTRACT_ACTION_KEY;
    }

    let code;
    if (!result) {
      try {
        code = await this.query.getCode(to);
      } catch (e) {
        code = null;
        log.warn(e);
      }

      const codeIsEmpty = !code || code === '0x' || code === '0x0';

      result = codeIsEmpty ? SEND_ETHER_ACTION_KEY : CONTRACT_INTERACTION_KEY;
    }

    return { transactionCategory: result, getCodeResponse: code };
  }

  /**
   * Sets other txMeta statuses to dropped if the txMeta that has been confirmed has other transactions
   * in the list have the same nonce
   *
   * @param {number} txId - the txId of the transaction that has been confirmed in a block
   */
  _markNonceDuplicatesDropped(txId) {
    // get the confirmed transactions nonce and from address
    const txMeta = this.txStateManager.getTx(txId);
    const { nonce, from } = txMeta.txParams;
    const sameNonceTxs = this.txStateManager.getFilteredTxList({ nonce, from });
    // mark all same nonce transactions as dropped and give them a replacedBy hash
    sameNonceTxs.forEach((otherTxMeta) => {
      if (otherTxMeta.id === txId) {
        return;
      }
      otherTxMeta.replacedBy = txMeta.hash;
      this.txStateManager.updateTx(
        otherTxMeta,
        'transactions/pending-tx-tracker#event: tx:confirmed reference to confirmed txHash with same nonce',
      );
      this.txStateManager.setTxStatusDropped(otherTxMeta.id);
    });
  }

  _setupBlockTrackerListener() {
    let listenersAreActive = false;
    const latestBlockHandler = this._onLatestBlock.bind(this);
    const { blockTracker, txStateManager } = this;

    txStateManager.on('tx:status-update', updateSubscription);
    updateSubscription();

    function updateSubscription() {
      const pendingTxs = txStateManager.getPendingTransactions();
      if (!listenersAreActive && pendingTxs.length > 0) {
        blockTracker.on('latest', latestBlockHandler);
        listenersAreActive = true;
      } else if (listenersAreActive && !pendingTxs.length) {
        blockTracker.removeListener('latest', latestBlockHandler);
        listenersAreActive = false;
      }
    }
  }

  async _onLatestBlock(blockNumber) {
    try {
      await this.pendingTxTracker.updatePendingTxs();
    } catch (err) {
      log.error(err);
    }
    try {
      await this.pendingTxTracker.resubmitPendingTxs(blockNumber);
    } catch (err) {
      log.error(err);
    }
  }

  /**
   * Updates the memStore in transaction controller
   */
  _updateMemstore() {
    const unapprovedTxs = this.txStateManager.getUnapprovedTxList();
    const currentNetworkTxList = this.txStateManager.getTxList(
      MAX_MEMSTORE_TX_LIST_SIZE,
    );
    this.memStore.updateState({ unapprovedTxs, currentNetworkTxList });
  }
}
