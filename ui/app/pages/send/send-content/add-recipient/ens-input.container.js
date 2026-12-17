import { connect } from 'react-redux';

import {
  getCurrentNetwork,
  getSendTo,
  getSendToNickname,
  getAddressBookEntry,
} from '../../../../selectors';
import { resolveEnsName } from '../../../../store/actions';
import EnsInput from './ens-input.component';

export default connect(
  (state) => {
    const selectedAddress = getSendTo(state);
    return {
      network: getCurrentNetwork(state),
      selectedAddress,
      selectedName: getSendToNickname(state),
      contact: getAddressBookEntry(state, selectedAddress),
    };
  },
  // Resolving goes to the background and changes no state here.
  () => ({ resolveEnsName }),
)(EnsInput);
