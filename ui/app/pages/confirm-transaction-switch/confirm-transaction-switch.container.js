import { connect } from 'react-redux';

import { unconfirmedTransactionsListSelector } from '../../selectors';
import { findUnconfirmed } from '../../selectors/confirm-transaction';
import ConfirmTransactionSwitch from './confirm-transaction-switch.component';

const mapStateToProps = (state, ownProps) => {
  const {
    ecfWallet: { unapprovedTxs },
  } = state;
  const { params = {}, location: { pathname } = {} } = ownProps;
  const urlId = pathname && pathname.match(/\d+/u) && pathname.match(/\d+/u)[0];
  const { id: paramsId } = params;
  const transactionId = paramsId || urlId;

  const unconfirmedTransactions = unconfirmedTransactionsListSelector(state);
  const totalUnconfirmed = unconfirmedTransactions.length;
  const transaction = totalUnconfirmed
    ? unapprovedTxs[transactionId] ||
      findUnconfirmed(unconfirmedTransactions, transactionId) ||
      unconfirmedTransactions[0]
    : {};

  return {
    txData: transaction,
  };
};

export default connect(mapStateToProps)(ConfirmTransactionSwitch);
