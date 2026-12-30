import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useParams } from 'react-router-dom';

import { getValueFromWeiHex } from '../../helpers/utils/conversions.util';
import {
  calcTokenAmount,
  getTokenToAddress,
  getTokenValue,
} from '../../helpers/utils/token-util';
import { getTokenData } from '../../helpers/utils/transactions.util';
import { useI18nContext } from '../../hooks/useI18nContext';
import { useTokenDetails } from '../../hooks/useTokenDetails';
import { useTokenTracker } from '../../hooks/useTokenTracker';
import {
  transactionFeeSelector,
  txDataSelector,
} from '../../selectors/confirm-transaction';
import { getDomainMetadata } from '../../selectors/selectors';
import { getNativeCurrency } from '../../selectors/send';
import { unapprovedTxsSelector } from '../../selectors/transactions';
import { showModal } from '../../store/actions';
import ConfirmTransactionBase from '../confirm-transaction-base';
import ConfirmApproveContent from './confirm-approve-content';
import {
  formatApprovalAmount,
  getCustomTxParamsData,
} from './confirm-approve.util';

export default function ConfirmApprove() {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const { id: paramsTransactionId } = useParams();
  const { id: transactionId, txParams: { to: tokenAddress, data } = {} } =
    useSelector(txDataSelector);

  const nativeCurrency = useSelector(getNativeCurrency);
  const unapprovedTxs = useSelector(unapprovedTxsSelector);
  const domainMetadata = useSelector(getDomainMetadata);

  // currentNetworkTxList is capped, so a site can push a pending transaction
  // out of it. Without the transaction there is no fee to show, not a zero.
  const transaction =
    unapprovedTxs[Number(paramsTransactionId) || transactionId];
  const { ethTransactionFee, hexTransactionAmount } = useSelector((state) =>
    transaction ? transactionFeeSelector(state, transaction) : {},
  );
  // Not rounded, so that a small amount does not show as none.
  const nativeAmount = getValueFromWeiHex({
    value: hexTransactionAmount || '0x0',
    fromCurrency: nativeCurrency,
    toCurrency: nativeCurrency,
  });

  const { tokensWithBalances } = useTokenTracker([{ address: tokenAddress }]);
  const tokenTrackerBalance = tokensWithBalances[0]?.balance || '';

  // An untracked token's details are read from its contract. If they cannot
  // be, amounts (including a custom spending limit) are in raw units.
  const { symbol: tokenSymbol, decimals } = useTokenDetails(tokenAddress);
  const tokenData = getTokenData(data);
  const tokenValue = tokenData && getTokenValue(tokenData.params);
  const toAddress = tokenData && getTokenToAddress(tokenData.params);
  const tokenAmount =
    tokenData && calcTokenAmount(tokenValue, decimals).toFixed();

  // Kept with its transaction's id, so that paging to another approval does not
  // carry the limit over to it.
  const currentId = String(paramsTransactionId || transactionId || '');
  const [customPermission, setCustomPermission] = useState({});
  const customPermissionAmount =
    customPermission.id === currentId ? customPermission.amount : '';
  const setCustomPermissionAmount = useCallback(
    (amount) => setCustomPermission({ id: currentId, amount }),
    [currentId],
  );

  const previousTokenAmount = useRef(tokenAmount);

  useEffect(() => {
    if (customPermissionAmount && previousTokenAmount.current !== tokenAmount) {
      setCustomPermissionAmount(tokenAmount);
    }
    previousTokenAmount.current = tokenAmount;
  }, [customPermissionAmount, setCustomPermissionAmount, tokenAmount]);

  const { origin } = transaction ?? {};
  const formattedOrigin = origin
    ? origin[0].toUpperCase() + origin.slice(1)
    : '';
  const txData = transaction;

  const { icon: siteImage = '' } = domainMetadata[origin] || {};

  const tokensText = `${formatApprovalAmount(tokenAmount, decimals, t)} ${tokenSymbol}`;
  const tokenBalance = tokenTrackerBalance
    ? calcTokenAmount(tokenTrackerBalance, decimals).toFixed()
    : '';
  // Paging to another transaction clears this one's data before navigating.
  const customData =
    customPermissionAmount && data
      ? getCustomTxParamsData(data, { customPermissionAmount, decimals })
      : null;

  return (
    <ConfirmTransactionBase
      toAddress={toAddress}
      identiconAddress={tokenAddress}
      showAccountInHeader
      title={tokensText}
      contentComponent={
        <ConfirmApproveContent
          decimals={decimals}
          siteImage={siteImage}
          setCustomAmount={setCustomPermissionAmount}
          customTokenAmount={String(customPermissionAmount)}
          tokenAmount={tokenAmount}
          origin={formattedOrigin}
          tokenSymbol={tokenSymbol}
          tokenBalance={tokenBalance}
          showCustomizeGasModal={() =>
            dispatch(showModal({ name: 'CUSTOMIZE_GAS', txData }))
          }
          showEditApprovalPermissionModal={({
            customTokenAmount,
            decimals,
            origin,
            setCustomAmount,
            tokenAmount,
            tokenBalance,
            tokenSymbol,
          }) =>
            dispatch(
              showModal({
                name: 'EDIT_APPROVAL_PERMISSION',
                customTokenAmount,
                decimals,
                origin,
                setCustomAmount,
                tokenAmount,
                tokenBalance,
                tokenSymbol,
              }),
            )
          }
          data={customData || data}
          toAddress={toAddress}
          nativeCurrency={nativeCurrency}
          ethTransactionFee={ethTransactionFee}
          nativeAmount={nativeAmount}
        />
      }
      hideSenderToRecipient
      customTxParamsData={customData}
    />
  );
}
