import { connect } from 'react-redux';
import { compose } from 'redux';

import { hasMigratedAccounts } from '../../../../../app/scripts/lib/pq/network-settings';
import withRouter from '../../../helpers/higher-order-components/with-router';
import {
  setSelectedSettingsRpcUrl,
  updateAndSetCustomRpc,
  setNetworksTabAddMode,
  editRpc,
  setUseBuiltInNetworks,
  showModal,
} from '../../../store/actions';
import NetworksTab from './networks-tab.component';
import { defaultNetworksData } from './networks-tab.constants';

const defaultNetworks = defaultNetworksData.map((network) => ({
  ...network,
  viewOnly: true,
}));

const mapStateToProps = (state) => {
  const { frequentRpcListDetail, postQuantumAccounts, provider } =
    state.ecfWallet;
  const useBuiltInNetworks = state.ecfWallet.useBuiltInNetworks !== false;
  const { networksTabSelectedRpcUrl, networksTabIsInAddMode } = state.appState;

  const frequentRpcNetworkListDetails = frequentRpcListDetail.map((rpc) => {
    return {
      label: rpc.nickname,
      iconColor: '#6A737D',
      providerType: 'rpc',
      rpcUrl: rpc.rpcUrl,
      chainId: rpc.chainId,
      ticker: rpc.ticker,
      blockExplorerUrl: (rpc.rpcPrefs && rpc.rpcPrefs.blockExplorerUrl) || '',
      postQuantum: rpc.postQuantum,
      postQuantumLocked: hasMigratedAccounts(rpc, postQuantumAccounts),
    };
  });

  const networksToRender = [
    ...(useBuiltInNetworks ? defaultNetworks : []),
    ...frequentRpcNetworkListDetails,
  ];
  let selectedNetwork =
    networksToRender.find(
      (network) => network.rpcUrl === networksTabSelectedRpcUrl,
    ) || {};
  const networkIsSelected = Boolean(selectedNetwork.rpcUrl);

  let networkDefaultedToProvider = false;
  if (!networkIsSelected && !networksTabIsInAddMode) {
    selectedNetwork =
      networksToRender.find((network) => {
        return (
          network.rpcUrl === provider.rpcTarget ||
          (network.providerType !== 'rpc' &&
            network.providerType === provider.type)
        );
      }) || {};
    networkDefaultedToProvider = true;
  }

  return {
    selectedNetwork,
    networksToRender,
    networkIsSelected,
    networksTabIsInAddMode,
    providerType: provider.type,
    providerUrl: provider.rpcTarget,
    networkDefaultedToProvider,
    useBuiltInNetworks,
    hasCustomNetwork: frequentRpcListDetail.length > 0,
  };
};

const mapDispatchToProps = (dispatch) => {
  return {
    setSelectedSettingsRpcUrl: (newRpcUrl) =>
      dispatch(setSelectedSettingsRpcUrl(newRpcUrl)),
    setRpcTarget: (...args) => {
      dispatch(updateAndSetCustomRpc(...args));
    },
    setUseBuiltInNetworks: (value) => dispatch(setUseBuiltInNetworks(value)),
    showConfirmDeleteNetworkModal: ({ target, onConfirm }) => {
      return dispatch(
        showModal({ name: 'CONFIRM_DELETE_NETWORK', target, onConfirm }),
      );
    },
    setNetworksTabAddMode: (isInAddMode) =>
      dispatch(setNetworksTabAddMode(isInAddMode)),
    editRpc: (...args) => {
      dispatch(editRpc(...args));
    },
  };
};

export default compose(
  withRouter,
  connect(mapStateToProps, mapDispatchToProps),
)(NetworksTab);
