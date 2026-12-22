import { connect } from 'react-redux';
import { compose } from 'redux';

import withRouter from '../../../helpers/higher-order-components/with-router';
import {
  chooseBuiltInNetworks,
  chooseFortressNetwork,
  probeRpc,
} from '../../../store/actions';
import NetworkSetup from './network-setup.component';

const mapDispatchToProps = (dispatch) => ({
  chooseBuiltInNetworks: () => dispatch(chooseBuiltInNetworks()),
  chooseFortressNetwork: (network) => dispatch(chooseFortressNetwork(network)),
  probeRpc: (rpcUrl) => dispatch(probeRpc(rpcUrl)),
});

export default compose(
  withRouter,
  connect(null, mapDispatchToProps),
)(NetworkSetup);
