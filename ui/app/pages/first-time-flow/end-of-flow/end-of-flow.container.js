import { connect } from 'react-redux';

import withRouter from '../../../helpers/higher-order-components/with-router';
import { getOnboardingInitiator } from '../../../selectors';
import EndOfFlow from './end-of-flow.component';

const mapStateToProps = (state) => {
  return {
    onboardingInitiator: getOnboardingInitiator(state),
  };
};

export default withRouter(connect(mapStateToProps)(EndOfFlow));
