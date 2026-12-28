import { addHexPrefix } from '@ethereumjs/util';
import { connect } from 'react-redux';

import {
  decGWEIToHexWEI,
  decimalToHex,
  hexWEIToDecGWEI,
} from '../../../../helpers/utils/conversions.util';
import { showModal } from '../../../../store/actions';
import AdvancedGasInputs from './advanced-gas-inputs.component';

function convertGasPriceForInputs(gasPriceInHexWEI) {
  return Number(hexWEIToDecGWEI(gasPriceInHexWEI));
}

function convertGasLimitForInputs(gasLimitInHexWEI) {
  return parseInt(gasLimitInHexWEI, 16) || 0;
}

const mapDispatchToProps = (dispatch) => {
  return {
    showGasPriceInfoModal: () =>
      dispatch(showModal({ name: 'GAS_PRICE_INFO_MODAL' })),
    showGasLimitInfoModal: () =>
      dispatch(showModal({ name: 'GAS_LIMIT_INFO_MODAL' })),
  };
};

const mergeProps = (stateProps, dispatchProps, ownProps) => {
  const {
    customGasPrice,
    customGasLimit,
    updateCustomGasPrice,
    updateCustomGasLimit,
  } = ownProps;
  return {
    ...ownProps,
    ...stateProps,
    ...dispatchProps,
    customGasPrice: convertGasPriceForInputs(customGasPrice),
    customGasLimit: convertGasLimitForInputs(customGasLimit),
    // The background refuses transaction quantities without the prefix.
    updateCustomGasPrice: (price) =>
      updateCustomGasPrice(addHexPrefix(decGWEIToHexWEI(price))),
    updateCustomGasLimit: (limit) =>
      updateCustomGasLimit(addHexPrefix(decimalToHex(limit))),
  };
};

export default connect(null, mapDispatchToProps, mergeProps)(AdvancedGasInputs);
