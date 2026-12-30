import * as ethUtil from '@ethereumjs/util';

import {
  multiplyCurrencies,
  subtractCurrencies,
} from '../../../../../helpers/utils/conversion-util';
import { isBalanceSufficient } from '../../../send.utils';

export function calcMaxAmount({ balance, gasTotal, sendToken, tokenBalance }) {
  const { decimals } = sendToken || {};
  const multiplier = Math.pow(10, Number(decimals || 0));

  // The balance does not cover the fee, so there is nothing to send.
  if (!sendToken && !isBalanceSufficient({ balance, gasTotal })) {
    return '0';
  }

  return sendToken
    ? multiplyCurrencies(tokenBalance, multiplier, {
        toNumericBase: 'hex',
        multiplicandBase: 16,
      })
    : subtractCurrencies(
        ethUtil.addHexPrefix(balance),
        ethUtil.addHexPrefix(gasTotal),
        { toNumericBase: 'hex' },
      );
}
