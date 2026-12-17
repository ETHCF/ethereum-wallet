import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import EditApprovalPermission from '../edit-approval-permission.component';

// The spend limit is given as the starting custom amount, which selects the
// custom option; the limit is validated as the modal renders.
const renderedError = (customTokenAmount) => {
  const { container, unmount } = renderWithProvider(
    <EditApprovalPermission
      decimals={18}
      hideModal={() => undefined}
      origin="https://dapp.example"
      tokenAmount="1000"
      tokenSymbol="TST"
      tokenBalance="5"
      selectedIdentity={{ name: 'Account 1', address: '0x0' }}
      customTokenAmount={customTokenAmount}
    />,
    configureMockStore()({ ecfWallet: { provider: { type: 'mainnet' } } }),
    { t: (key) => key },
  );
  const error = container.querySelector(
    '.text-field__helper-text',
  )?.textContent;
  unmount();
  return error;
};

describe('EditApprovalPermission', function () {
  describe('validateSpendLimit', function () {
    it('reports input that is not a number instead of throwing', function () {
      for (const customSpendLimit of ['abc', '2,5', 'NaN', '-1']) {
        assert.equal(
          renderedError(customSpendLimit),
          'spendLimitInvalid',
          customSpendLimit,
        );
      }
    });

    it('accepts large and small amounts and rejects ones beyond uint256', function () {
      for (const customSpendLimit of ['1000', '1e+21', '0.0000001']) {
        assert.equal(
          renderedError(customSpendLimit),
          undefined,
          customSpendLimit,
        );
      }
      assert.equal(renderedError('1e+60'), 'spendLimitTooLarge');
    });
  });
});
