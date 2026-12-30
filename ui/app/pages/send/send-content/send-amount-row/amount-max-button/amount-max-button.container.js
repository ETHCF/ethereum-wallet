import { connect } from 'react-redux';

import { updateSendErrors } from '../../../../../ducks/send/send.duck';
import {
  getGasTotal,
  getSendToken,
  getSendFromBalance,
  getTokenBalance,
  getSendMaxModeState,
  getBasicGasEstimateLoadingStatus,
} from '../../../../../selectors';
import { updateSendAmount, setMaxModeTo } from '../../../../../store/actions';
import { getAmountErrorObject } from '../../../send.utils';
import AmountMaxButton from './amount-max-button.component';
import { calcMaxAmount } from './amount-max-button.utils';

export default connect(mapStateToProps, mapDispatchToProps)(AmountMaxButton);

function mapStateToProps(state) {
  return {
    balance: getSendFromBalance(state),
    buttonDataLoading: getBasicGasEstimateLoadingStatus(state),
    gasTotal: getGasTotal(state),
    maxModeOn: getSendMaxModeState(state),
    sendToken: getSendToken(state),
    tokenBalance: getTokenBalance(state),
  };
}

function mapDispatchToProps(dispatch) {
  const setAmount = (amount, amountDataObject) => {
    dispatch(
      updateSendErrors(getAmountErrorObject({ ...amountDataObject, amount })),
    );
    dispatch(updateSendAmount(amount));
  };

  return {
    setAmountToMax: (maxAmountDataObject) =>
      setAmount(calcMaxAmount(maxAmountDataObject), maxAmountDataObject),
    clearMaxAmount: (amountDataObject) => setAmount('0', amountDataObject),
    setMaxModeTo: (bool) => dispatch(setMaxModeTo(bool)),
  };
}
