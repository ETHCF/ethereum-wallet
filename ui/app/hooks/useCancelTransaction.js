import { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { gasPriceForTransaction } from '../../../app/scripts/lib/transaction-fees';
import {
  getHexGasTotal,
  increaseLastGasPrice,
} from '../helpers/utils/confirm-tx.util';
import { isBalanceSufficient } from '../pages/send/send.utils';
import { getSelectedAccount } from '../selectors';
import { showModal } from '../store/actions';

/**
 * Determine whether a transaction can be cancelled and provide a method to
 * kick off the process of cancellation.
 *
 * Provides a reusable hook that, given a transactionGroup, will return
 * whether or not the account has enough funds to cover the gas cancellation
 * fee, and a method for beginning the cancellation process
 *
 * @param {object} transactionGroup - The transaction group to cancel.
 * @param {Function} [reviewReplacement] - Opens the full frame confirmation.
 * @returns {[boolean, Function]} Whether the account can pay the cancellation
 * fee, and a function that starts the cancellation
 */
export function useCancelTransaction(transactionGroup, reviewReplacement) {
  const { primaryTransaction } = transactionGroup;
  const gasPrice = gasPriceForTransaction(primaryTransaction.txParams);
  const { id, postQuantum } = primaryTransaction;
  const dispatch = useDispatch();
  const selectedAccount = useSelector(getSelectedAccount);
  const cancelTransaction = useCallback(
    (event) => {
      event.stopPropagation();
      if (postQuantum) {
        return reviewReplacement('cancel');
      }

      return dispatch(
        showModal({
          name: 'CANCEL_TRANSACTION',
          transactionId: id,
          originalGasPrice: gasPrice,
        }),
      );
    },
    [dispatch, id, gasPrice, postQuantum, reviewReplacement],
  );

  // The full frame budget and balance check are on the confirmation page.
  if (postQuantum) {
    return [true, cancelTransaction];
  }
  const hasEnoughCancelGas =
    primaryTransaction.txParams &&
    isBalanceSufficient({
      amount: '0x0',
      gasTotal: getHexGasTotal({
        gasPrice: increaseLastGasPrice(gasPrice),
        gasLimit: primaryTransaction.txParams.gas,
      }),
      balance: selectedAccount.balance,
    });

  return [hasEnoughCancelGas, cancelTransaction];
}
