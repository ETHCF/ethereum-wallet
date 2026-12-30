import assert from 'assert';

import { calcMaxAmount } from '../amount-max-button.utils';

describe('amount-max-button utils', function () {
  describe('calcMaxAmount()', function () {
    it('should calculate the correct amount when no sendToken defined', function () {
      assert.deepEqual(
        calcMaxAmount({
          balance: 'ffffff',
          gasTotal: 'ff',
          sendToken: false,
        }),
        'ffff00',
      );
    });

    it('is zero, not negative, when the balance does not cover the fee', function () {
      assert.equal(calcMaxAmount({ balance: '0xff', gasTotal: '0x100' }), '0');
    });

    it('should calculate the correct amount when a sendToken is defined', function () {
      assert.deepEqual(
        calcMaxAmount({
          sendToken: {
            decimals: 10,
          },
          tokenBalance: '64',
        }),
        'e8d4a51000',
      );
    });
  });
});
