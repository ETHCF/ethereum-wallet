// next version number
/*

Custom networks used to be identified by their hex chain ID ("0x1"), and
built-in ones by their network ID ("1"). Both now use the decimal ID, so
transactions, cached balances and contacts saved under a hex ID move to it.

*/

import { cloneDeep } from 'lodash';

import { normalizeChainId } from '../controllers/network/chain-utils';

const version = 7;

export default {
  version,

  async migrate(originalVersionedData) {
    const versionedData = cloneDeep(originalVersionedData);
    versionedData.meta.version = version;
    const state = versionedData.data;
    const newState = transformState(state);
    versionedData.data = newState;
    return versionedData;
  },
};

function toNetworkId(id) {
  const chainId =
    typeof id === 'string' && /^0x/iu.test(id) && normalizeChainId(id);
  return chainId ? String(parseInt(chainId, 16)) : id;
}

// Moves the entries saved under hex IDs. An entry that the decimal ID already
// has is kept.
function moveKeys(byNetwork) {
  const moved = {};
  for (const [id, entries] of Object.entries(byNetwork)) {
    const networkId = toNetworkId(id);
    moved[networkId] =
      networkId === id
        ? { ...moved[networkId], ...entries }
        : { ...entries, ...moved[networkId] };
  }
  return moved;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function transformState(state) {
  const transactions = state.TransactionController?.transactions;
  if (Array.isArray(transactions)) {
    for (const txMeta of transactions) {
      if (txMeta?.ecfWalletNetworkId) {
        txMeta.ecfWalletNetworkId = toNetworkId(txMeta.ecfWalletNetworkId);
      }
    }
  }

  const balances = state.CachedBalancesController;
  if (isObject(balances?.cachedBalances)) {
    balances.cachedBalances = moveKeys(balances.cachedBalances);
  }

  const contacts = state.AddressBookController;
  if (isObject(contacts?.addressBook)) {
    contacts.addressBook = moveKeys(contacts.addressBook);
    for (const entries of Object.values(contacts.addressBook)) {
      for (const entry of Object.values(entries)) {
        if (entry?.chainId) {
          entry.chainId = toNetworkId(entry.chainId);
        }
      }
    }
  }
  return state;
}
