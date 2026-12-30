import PropTypes from 'prop-types';
import React from 'react';
import { connect } from 'react-redux';
import { compose } from 'redux';

import withRouter from '../../helpers/higher-order-components/with-router';
import {
  calcTokenAmount,
  getTokenToAddress,
  getTokenValue,
  isOwnTokenTransferFrom,
} from '../../helpers/utils/token-util';
import { getTokenData } from '../../helpers/utils/transactions.util';
import { useTokenDetails } from '../../hooks/useTokenDetails';
import {
  getNativeCurrencyImage,
  transactionFeeSelector,
} from '../../selectors';
import { unapprovedTxsSelector } from '../../selectors/transactions';
import ConfirmTokenTransactionBase from './confirm-token-transaction-base.component';

const mapStateToProps = (state, ownProps) => {
  const { params = {} } = ownProps;
  const { id: paramsTransactionId } = params;
  const { confirmTransaction } = state;

  const {
    txData: {
      id: transactionId,
      txParams: { from: signer, to: tokenAddress, data } = {},
    } = {},
  } = confirmTransaction;

  // currentNetworkTxList is capped, so a site can push a pending transaction
  // out of it. Without the transaction there is no total to show, not a zero.
  const transaction =
    unapprovedTxsSelector(state)[Number(paramsTransactionId) || transactionId];

  const { ethTransactionTotal } = transaction
    ? transactionFeeSelector(state, transaction)
    : {};

  const tokenData = getTokenData(data);
  const tokenValue = tokenData && getTokenValue(tokenData.params);
  const toAddress = tokenData && getTokenToAddress(tokenData.params);

  return {
    toAddress,
    tokenAddress,
    signer,
    transferFromParams:
      tokenData?.name === 'transferFrom' ? tokenData.params : undefined,
    tokenValue: tokenValue === undefined ? undefined : String(tokenValue),
    ethTransactionTotal,
    nativeCurrencyImage: getNativeCurrencyImage(state),
  };
};

/**
 * Shows the token amount with the token's decimals and symbol: the tracked
 * token's, or else those read from the contract. An unknown token's amount is
 * shown in raw units. Amounts stay strings, so none loses precision.
 *
 * @param {object} props - The component props.
 * @param {string} [props.tokenAddress] - The token contract.
 * @param {string} [props.tokenValue] - The amount in base units.
 * @param {string} [props.signer] - The transaction's sender.
 * @param {Array} [props.transferFromParams] - The call's params, if it is a
 * transferFrom. Unless it sends the signer's own tokens, it is shown as a
 * contract call.
 * @param {Function} [props.onEdit] - Opens the send form, given the
 * transaction and its token. Not offered until the token's decimals are known:
 * without them the form would read a typed amount as base units.
 * @returns {React.ReactElement} The confirmation.
 */
function ConfirmTokenTransactionWithDetails({
  tokenAddress,
  tokenValue,
  signer,
  transferFromParams,
  onEdit,
  ...props
}) {
  const { symbol, decimals, known, loading } = useTokenDetails(tokenAddress);
  const tokenAmount =
    tokenValue === undefined || loading
      ? ''
      : calcTokenAmount(tokenValue, decimals).toFixed();
  const asContractCall =
    Boolean(transferFromParams) &&
    !loading &&
    !isOwnTokenTransferFrom({
      tokenParams: transferFromParams,
      signer,
      decimals,
    });
  return (
    <ConfirmTokenTransactionBase
      {...props}
      asContractCall={asContractCall}
      onEdit={
        onEdit && known
          ? (transaction) =>
              onEdit({
                ...transaction,
                token: { address: tokenAddress, symbol, decimals },
              })
          : undefined
      }
      tokenAddress={tokenAddress}
      tokenAmount={tokenAmount}
      tokenSymbol={symbol}
    />
  );
}

ConfirmTokenTransactionWithDetails.propTypes = {
  tokenAddress: PropTypes.string,
  tokenValue: PropTypes.string,
  signer: PropTypes.string,
  transferFromParams: PropTypes.array,
  onEdit: PropTypes.func,
};

export { ConfirmTokenTransactionWithDetails };

export default compose(
  withRouter,
  connect(mapStateToProps),
)(ConfirmTokenTransactionWithDetails);
