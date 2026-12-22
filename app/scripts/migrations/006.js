// next version number
/*

Keeps the built-in networks available in wallets set up before the user could
choose between them and fortress mode. Only a new wallet starts without a
choice.

*/

import { cloneDeep } from 'lodash';

const version = 6;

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

function transformState(state) {
  const preferences = state.PreferencesController;
  if (preferences && typeof preferences === 'object') {
    preferences.useBuiltInNetworks = true;
  }
  return state;
}
