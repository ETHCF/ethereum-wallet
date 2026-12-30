import { ObservableStore } from '@metamask/obs-store';
import EventEmitter from '@metamask/safe-event-emitter';
import { cloneDeep } from 'lodash';
import log from 'loglevel';

import createId from '../../lib/random-id';
import {
  generateHistoryEntry,
  replayHistory,
  snapshotFromTxMeta,
} from './lib/tx-state-history-helpers';
import { getFinalStates, normalizeTxParams } from './lib/util';

/**
 * TransactionStateManager is responsible for the state of a transaction and
 * storing the transaction
 * it also has some convenience methods for finding subsets of transactions
 *
 * The stored transactions are never changed in place. Every method returns
 * copies, so a change to one counts only once it is passed to updateTx. A copy
 * goes stale while its holder waits for something, and saving it then would
 * undo what happened meanwhile: use modifyTx after an await.
 *
 * STATUS METHODS
 * <br>statuses:
 * <br>   - `'unapproved'` the user has not responded
 * <br>   - `'rejected'` the user has responded no!
 * <br>   - `'approved'` the user has approved the tx
 * <br>   - `'signed'` the tx is signed
 * <br>   - `'submitted'` the tx is sent to a server
 * <br>   - `'confirmed'` the tx has been included in a block.
 * <br>   - `'failed'` the tx failed for some reason, included on tx data.
 * <br>   - `'dropped'` the tx nonce was already used
 *
 * @param {object} opts - Manager options.
 * @param {object} [opts.initState={ transactions: [] }] - initial transactions list with the key transaction {array}
 * @param {number} [opts.txHistoryLimit] - limit for how many finished
 * transactions can hang around in state
 * @param {Function} opts.getNetwork - return network number
 * @class
 */
export default class TransactionStateManager extends EventEmitter {
  constructor({ initState, txHistoryLimit, getNetwork }) {
    super();

    this.store = new ObservableStore({ transactions: [], ...initState });
    this.txHistoryLimit = txHistoryLimit;
    this.getNetwork = getNetwork;
  }

  /**
   * Generates a new txMeta with default values.
   *
   * @param {object} opts - the object to use when overwriting defaults
   * @returns {txMeta} the default txMeta object
   */
  generateTxMeta(opts) {
    const netId = this.getNetwork();
    if (netId === 'loading') {
      throw new Error('ecf-wallet is having trouble connecting to the network');
    }
    return {
      id: createId(),
      time: new Date().getTime(),
      status: 'unapproved',
      ecfWalletNetworkId: netId,
      loadingDefaults: true,
      ...opts,
    };
  }

  /**
   * Returns the full tx list for the current network
   *
   * The list is iterated backwards as new transactions are pushed onto it.
   *
   * @param {number} [limit] - a limit for the number of transactions to return
   * @returns {object[]} The `txMeta`s, filtered to the current network
   */
  getTxList(limit) {
    return cloneDeep(this._getNetworkTxs(limit));
  }

  /**
   * The stored transactions on the current network, not copied.
   *
   * @private
   * @param {number} [limit] - a limit for the number of transactions to return
   * @returns {object[]} The stored `txMeta`s, which must not be changed
   */
  _getNetworkTxs(limit) {
    const network = this.getNetwork();
    const fullTxList = this._getStoredTxs();

    const nonces = new Set();
    const txs = [];
    for (let i = fullTxList.length - 1; i > -1; i--) {
      const txMeta = fullTxList[i];
      if (txMeta.ecfWalletNetworkId !== network) {
        continue;
      }

      if (limit !== undefined) {
        const { nonce } = txMeta.txParams;
        if (!nonces.has(nonce)) {
          if (nonces.size < limit) {
            nonces.add(nonce);
          } else {
            continue;
          }
        }
      }

      txs.unshift(txMeta);
    }
    return txs;
  }

  /**
   * Gets every txMeta in the store, for all networks.
   *
   * @returns {Array} of all the txMetas in store
   */
  getFullTxList() {
    return cloneDeep(this._getStoredTxs());
  }

  /**
   * Every stored transaction, not copied.
   *
   * @private
   * @returns {object[]} The stored `txMeta`s, which must not be changed
   */
  _getStoredTxs() {
    return this.store.getState().transactions;
  }

  /**
   * Finds a stored transaction on any network. A request in progress has to
   * finish even if its network is no longer selected.
   *
   * @private
   * @param {number} txId - the txMeta id
   * @returns {object|undefined} The stored `txMeta`, which must not be changed
   */
  _getStoredTx(txId) {
    return this._getStoredTxs().find(({ id }) => id === txId);
  }

  /**
   * Gets the unapproved transactions on the current network.
   *
   * @returns {object} the txMetas whose status is unapproved, by id
   */
  getUnapprovedTxList() {
    const txList = this.getTxsByMetaData('status', 'unapproved');
    return txList.reduce((result, tx) => {
      result[tx.id] = tx;
      return result;
    }, {});
  }

  /**
   * Gets the approved transactions.
   *
   * @param {string} [address] - hex prefixed address to sort the txMetas for [optional]
   * @returns {Array} the tx list whose status is approved if no address is provide
   * returns all txMetas who's status is approved for the current network
   */
  getApprovedTransactions(address) {
    return this._getByStatus('approved', address);
  }

  /**
   * Gets the submitted transactions.
   *
   * @param {string} [address] - hex prefixed address to sort the txMetas for [optional]
   * @returns {Array} the tx list whose status is submitted if no address is provide
   * returns all txMetas who's status is submitted for the current network
   */
  getPendingTransactions(address) {
    return this._getByStatus('submitted', address);
  }

  /**
   * Gets the confirmed transactions.
   *
   * @param {string} [address] - hex prefixed address to sort the txMetas for [optional]
   * @returns {Array} the tx list whose status is confirmed if no address is provide
   * returns all txMetas who's status is confirmed for the current network
   */
  getConfirmedTransactions(address) {
    return this._getByStatus('confirmed', address);
  }

  /**
   * Gets the transactions on the current network with the given status.
   *
   * @private
   * @param {string} status - the status to filter by
   * @param {string} [address] - hex prefixed from address to filter by
   * @returns {Array} the matching txMetas
   */
  _getByStatus(status, address) {
    const opts = { status };
    if (address) {
      opts.from = address;
    }
    return this.getFilteredTxList(opts);
  }

  /**
   * Adds the txMeta to the list of transactions in the store.
   * if the list is over txHistoryLimit it will remove a transaction that
   * is in its final state
   * it will also add the key `history` to the txMeta with the snap shot of the original
   * object
   *
   * @param {object} newTxMeta - the txMeta to add, which is copied
   * @returns {object} a copy of the stored txMeta
   */
  addTx(newTxMeta) {
    const txMeta = this._prepareTx(newTxMeta);
    // the history starts with a snapshot of the original txMeta
    txMeta.history = [snapshotFromTxMeta(txMeta)];

    const transactions = [...this._getStoredTxs()];
    const txCount = transactions.length;
    const { txHistoryLimit } = this;

    // checks if the length of the tx history is
    // longer then desired persistence limit
    // and then if it is removes only tx's in a final state
    // (rejected, confirmed, failed or dropped).
    // not tx's that are pending or unapproved
    if (txCount > txHistoryLimit - 1) {
      const index = transactions.findIndex((metaTx) => {
        return getFinalStates().includes(metaTx.status);
      });
      if (index !== -1) {
        transactions.splice(index, 1);
      }
    }
    const newTxIndex = transactions.findIndex(
      (currentTxMeta) => currentTxMeta.time > txMeta.time,
    );

    newTxIndex === -1
      ? transactions.push(txMeta)
      : transactions.splice(newTxIndex, 0, txMeta);
    this._saveTxList(transactions);
    return cloneDeep(txMeta);
  }

  /**
   * Gets a transaction by id.
   *
   * @param {number} txId - the txMeta id
   * @returns {object} the txMeta who matches the given id if none found
   * for the network returns undefined
   */
  getTx(txId) {
    const txMeta = this.getTxsByMetaData('id', txId)[0];
    return txMeta;
  }

  /**
   * Replaces the stored txMeta with the same id and adds a history entry. The
   * history itself belongs to the store, so the one on the given txMeta is
   * ignored. Does nothing if the transaction is gone, such as once rejected.
   *
   * @param {object} txMeta - the updated txMeta, which is copied
   * @param {string} [note] - a note about the update for history
   */
  updateTx(txMeta, note) {
    this._commitTx(this._prepareTx(txMeta), note);
  }

  /**
   * Changes a transaction as it is stored now, on any network. Nothing can
   * happen between reading and saving it, so unlike updateTx with a copy read
   * before an await, this never undoes another change.
   *
   * @param {number} txId - the txMeta id
   * @param {string} note - a note about the update for history
   * @param {Function} change - Synchronously changes the txMeta it is given.
   * @returns {object|undefined} a copy of the updated txMeta, or undefined if
   * there is no such transaction
   */
  modifyTx(txId, note, change) {
    const txMeta = cloneDeep(this._getStoredTx(txId));
    if (!txMeta) {
      return undefined;
    }
    change(txMeta);
    this.updateTx(txMeta, note);
    return cloneDeep(this._getStoredTx(txId));
  }

  /**
   * Copies a txMeta, with its txParams normalized and validated if present.
   *
   * @private
   * @param {object} txMeta - the txMeta
   * @returns {object} The copy.
   */
  _prepareTx(txMeta) {
    const copy = cloneDeep(txMeta);
    if (copy.txParams) {
      copy.txParams = this.normalizeAndValidateTxParams(copy.txParams);
    }
    return copy;
  }

  /**
   * Saves a new version of a stored transaction, with a history entry.
   *
   * @private
   * @param {object} txMeta - the new version, which must not be changed later
   * @param {string} [note] - a note about the update for history
   */
  _commitTx(txMeta, note) {
    const stored = this._getStoredTx(txMeta.id);
    if (!stored) {
      return;
    }
    const history = stored.history?.length
      ? [...stored.history]
      : [snapshotFromTxMeta(stored)];
    const entry = generateHistoryEntry(
      replayHistory(history),
      snapshotFromTxMeta(txMeta),
      note,
    );
    if (entry.length) {
      history.push(entry);
    }
    this._saveTxList(
      this._getStoredTxs().map((tx) =>
        tx === stored ? { ...txMeta, history } : tx,
      ),
    );
  }

  /**
   * normalize and validate txParams members
   *
   * @param {object} txParams - txParams
   * @returns {object} The normalized txParams.
   */
  normalizeAndValidateTxParams(txParams) {
    const normalizedTxParams = normalizeTxParams(txParams, false);
    this.validateTxParams(normalizedTxParams);
    return normalizedTxParams;
  }

  /**
   * validates txParams members by type
   *
   * @param {object} txParams - txParams to validate
   */
  validateTxParams(txParams) {
    Object.keys(txParams).forEach((key) => {
      const value = txParams[key];
      // validate types
      switch (key) {
        case 'accessList':
        case 'authorizationList':
          if (!Array.isArray(value)) {
            throw new Error(`${key} must be an array`);
          }
          break;
        case 'chainId':
          if (typeof value !== 'number' && typeof value !== 'string') {
            throw new Error(
              `${key} in txParams is not a Number or hex string. got: (${value})`,
            );
          }
          break;
        default:
          if (typeof value !== 'string') {
            throw new Error(
              `${key} in txParams is not a string. got: (${value})`,
            );
          }
          break;
      }
    });
  }

  /**
   * Returns the transactions whose fields match every given search value.
   *
   * @param {object} opts - an object of fields to search for eg:<br>
   * let <code>thingsToLookFor = {<br>
   * to: '0x0..',<br>
   * from: '0x0..',<br>
   * status: 'signed', \\ (status) => status !== 'rejected' give me all txs who's status is not rejected<br>
   * err: undefined,<br>
   * }<br></code>
   * optionally the values of the keys can be functions for situations like where
   * you want all but one status.
   * @param {Array} [initialList] - the list to search; defaults to
   * this.getTxList()
   * @returns {Array} array of txMeta with all
   * options matching
   */
  /*
  ****************HINT****************
  | `err: undefined` is like looking |
  | for a tx with no err             |
  | so you can also search txs that  |
  | dont have something as well by   |
  | setting the value as undefined   |
  ************************************

  this is for things like filtering a the tx list
  for only tx's from 1 account
  or for filtering for all txs from one account
  and that have been 'confirmed'
  */
  getFilteredTxList(opts, initialList) {
    let filteredTxList = initialList ?? this._getNetworkTxs();
    Object.keys(opts).forEach((key) => {
      filteredTxList = this._filterTxs(key, opts[key], filteredTxList);
    });
    return cloneDeep(filteredTxList);
  }

  /**
   * Filters transactions by a txMeta or txParams field.
   *
   * @param {string} key - the key to check
   * @param {any} value - the value your looking for can also be a function that returns a bool
   * @param {Array} [txList] - the list to search. default is the txList
   * from txStateManager#getTxList
   * @returns {Array} a list of txMetas who matches the search params
   */
  getTxsByMetaData(key, value, txList = this._getNetworkTxs()) {
    return cloneDeep(this._filterTxs(key, value, txList));
  }

  _filterTxs(key, value, txList) {
    const filter = typeof value === 'function' ? value : (v) => v === value;

    return txList.filter((txMeta) => {
      if (Object.prototype.hasOwnProperty.call(txMeta.txParams, key)) {
        return filter(txMeta.txParams[key]);
      }
      return filter(txMeta[key]);
    });
  }

  // get::set status

  /**
   * should update the status of the tx to 'rejected'.
   *
   * @param {number} txId - the txMeta Id
   */
  setTxStatusRejected(txId) {
    this._setTxStatus(txId, 'rejected');
    this._removeTx(txId);
  }

  /**
   * should update the status of the tx to 'approved'.
   *
   * @param {number} txId - the txMeta Id
   */
  setTxStatusApproved(txId) {
    this._setTxStatus(txId, 'approved');
  }

  /**
   * should update the status of the tx to 'signed'.
   *
   * @param {number} txId - the txMeta Id
   */
  setTxStatusSigned(txId) {
    this._setTxStatus(txId, 'signed');
  }

  /**
   * should update the status of the tx to 'submitted'.
   * and add a time stamp for when it was called
   *
   * @param {number} txId - the txMeta Id
   */
  setTxStatusSubmitted(txId) {
    const stored = this._getStoredTx(txId);
    if (!stored) {
      return;
    }
    this._commitTx(
      { ...stored, submittedTime: new Date().getTime() },
      'txStateManager - add submitted time stamp',
    );
    this._setTxStatus(txId, 'submitted');
  }

  /**
   * should update the status of the tx to 'confirmed'.
   *
   * @param {number} txId - the txMeta Id
   */
  setTxStatusConfirmed(txId) {
    this._setTxStatus(txId, 'confirmed');
  }

  /**
   * should update the status of the tx to 'dropped'.
   *
   * @param {number} txId - the txMeta Id
   */
  setTxStatusDropped(txId) {
    this._setTxStatus(txId, 'dropped');
  }

  /**
   * should update the status of the tx to 'failed'.
   * and put the error on the txMeta
   *
   * @param {number} txId - the txMeta Id
   * @param {Error} [err] - error object
   */
  setTxStatusFailed(txId, err) {
    const error = err || new Error('Internal ecf-wallet failure');

    const stored = this._getStoredTx(txId);
    if (!stored) {
      return;
    }
    this._commitTx(
      {
        ...stored,
        err: {
          message: error.toString(),
          rpc: cloneDeep(error.value),
          stack: error.stack,
        },
      },
      'transactions:tx-state-manager#fail - add error',
    );
    this._setTxStatus(txId, 'failed');
  }

  //
  //           PRIVATE METHODS
  //

  /**
   * Sets the status of a transaction and emits the status events.
   *
   * @param {number} txId - the txMeta Id
   * @param {string} status - the status to set on the txMeta
   * @fires TransactionStateManager#event:"tx:status-update" - passes txId and status
   * @fires TransactionStateManager#event:"${txMeta.id}:finished" - if it is a finished state. Passes the txMeta
   */
  _setTxStatus(txId, status) {
    const stored = this._getStoredTx(txId);
    if (!stored) {
      return;
    }

    try {
      this._commitTx(
        { ...stored, status },
        `txStateManager: setting status to ${status}`,
      );
      this.emit(`${txId}:${status}`, txId);
      this.emit(`tx:status-update`, txId, status);
      if (['submitted', 'rejected', 'failed'].includes(status)) {
        this.emit(`${txId}:finished`, cloneDeep(this._getStoredTx(txId)));
      }
    } catch (error) {
      log.error(error);
    }
  }

  /**
   * Saves the new/updated txList.
   *
   * @param {Array} transactions - the list of transactions to save
   */
  // Function is intended only for internal use
  _saveTxList(transactions) {
    this.store.updateState({ transactions });
  }

  _removeTx(txId) {
    this._saveTxList(this._getStoredTxs().filter(({ id }) => id !== txId));
  }

  /**
   * Rejects the unapproved transactions, which removes them. A request still
   * waiting on one is answered, so it does not hang and keep its place in the
   * origin throttler's count.
   */

  clearUnapprovedTxs() {
    this._getStoredTxs()
      .filter((tx) => tx.status === 'unapproved')
      .forEach((tx) => this.setTxStatusRejected(tx.id));
  }
}
