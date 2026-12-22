import { connect } from 'react-redux';
import { compose } from 'redux';

import withRouter from '../../../helpers/higher-order-components/with-router';
import { getFirstTimeFlowTypeRoute } from '../../../selectors';
import { setFirstTimeFlowType } from '../../../store/actions';
import Welcome from './select-action.component';

const mapStateToProps = (state) => {
  return {
    networksChosen: state.ecfWallet.useBuiltInNetworks !== null,
    nextRoute: getFirstTimeFlowTypeRoute(state),
  };
};

const mapDispatchToProps = (dispatch) => {
  return {
    setFirstTimeFlowType: (type) => dispatch(setFirstTimeFlowType(type)),
  };
};

export default compose(
  withRouter,
  connect(mapStateToProps, mapDispatchToProps),
)(Welcome);
