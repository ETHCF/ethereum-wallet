import { connect } from 'react-redux';

import {
  getSelectedIdentity,
  getRpcPrefsForCurrentProvider,
} from '../../../../selectors';
import { showModal, setAccountLabel } from '../../../../store/actions';
import AccountDetailsModal from './account-details-modal.component';

const mapStateToProps = (state) => {
  return {
    network: state.ecfWallet.network,
    selectedIdentity: getSelectedIdentity(state),
    keyrings: state.ecfWallet.keyrings,
    rpcPrefs: getRpcPrefsForCurrentProvider(state),
  };
};

const mapDispatchToProps = (dispatch) => {
  return {
    showExportPrivateKeyModal: () =>
      dispatch(showModal({ name: 'EXPORT_PRIVATE_KEY' })),
    setAccountLabel: (address, label) =>
      dispatch(setAccountLabel(address, label)),
  };
};

export default connect(
  mapStateToProps,
  mapDispatchToProps,
)(AccountDetailsModal);
