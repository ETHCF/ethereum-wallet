import * as ethUtil from '@ethereumjs/util';
import { connect } from 'react-redux';

import { getMostRecentOverviewPage } from '../../../ducks/history/history';
import {
  getGasLimit,
  getGasPrice,
  getGasTotal,
  getSendToken,
  getSendAmount,
  getSendEditingTransactionId,
  getSendFromObject,
  getSendTo,
  getSendToNickname,
  getSendToAccounts,
  getSendHexData,
  getTokenBalance,
  getUnapprovedTxs,
  isSendFormInError,
  getGasIsLoading,
} from '../../../selectors';
import {
  addToAddressBook,
  clearSend,
  setMaxTransactionId,
  showFailureNotice,
  signTokenTx,
  signTx,
  updateTransaction,
} from '../../../store/actions';
import SendFooter from './send-footer.component';
import {
  addressIsNew,
  constructTxParams,
  constructUpdatedTx,
} from './send-footer.utils';

export default connect(mapStateToProps, mapDispatchToProps)(SendFooter);

function mapStateToProps(state) {
  const editingTransactionId = getSendEditingTransactionId(state);

  return {
    amount: getSendAmount(state),
    data: getSendHexData(state),
    editingTransactionId,
    from: getSendFromObject(state),
    gasLimit: getGasLimit(state),
    gasPrice: getGasPrice(state),
    gasPriceIsCustom: state.ecfWallet.send.gasPriceIsCustom,
    gasTotal: getGasTotal(state),
    inError: isSendFormInError(state),
    sendToken: getSendToken(state),
    to: getSendTo(state),
    toNickname: getSendToNickname(state),
    toAccounts: getSendToAccounts(state),
    tokenBalance: getTokenBalance(state),
    unapprovedTxs: getUnapprovedTxs(state),
    gasIsLoading: getGasIsLoading(state),
    mostRecentOverviewPage: getMostRecentOverviewPage(state),
  };
}

function mapDispatchToProps(dispatch) {
  return {
    clearSend: () => dispatch(clearSend()),
    sign: ({
      sendToken,
      to,
      amount,
      from,
      gas,
      gasPrice,
      gasPriceIsCustom,
      data,
    }) => {
      const txParams = constructTxParams({
        amount,
        data,
        from,
        gas,
        gasPrice,
        gasPriceIsCustom,
        sendToken,
        to,
      });

      return sendToken
        ? dispatch(signTokenTx(sendToken.address, to, amount, txParams))
        : dispatch(signTx(txParams));
    },
    update: async ({
      amount,
      data,
      editingTransactionId,
      from,
      gas,
      gasPrice,
      gasPriceIsCustom,
      sendToken,
      to,
      unapprovedTxs,
    }) => {
      const editingTx = constructUpdatedTx({
        amount,
        data,
        editingTransactionId,
        from,
        gas,
        gasPrice,
        gasPriceIsCustom,
        sendToken,
        to,
        unapprovedTxs,
      });

      try {
        await dispatch(updateTransaction(editingTx));
      } catch (error) {
        dispatch(showFailureNotice(error.message));
        throw error;
      }
      dispatch(setMaxTransactionId(editingTransactionId));
      return editingTransactionId;
    },

    addToAddressBookIfNew: (newAddress, toAccounts, nickname = '') => {
      const hexPrefixedAddress = ethUtil.addHexPrefix(newAddress);
      if (addressIsNew(toAccounts, hexPrefixedAddress)) {
        dispatch(addToAddressBook(hexPrefixedAddress, nickname));
      }
    },
  };
}
