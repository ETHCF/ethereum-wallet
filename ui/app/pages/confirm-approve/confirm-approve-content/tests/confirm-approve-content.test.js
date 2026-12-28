import { screen } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import ConfirmApproveContent from '../confirm-approve-content.component';

const SPENDER = '0x2f318c334780961fb129d2a6c30d0763d9a5c970';

const render = (props) =>
  renderWithProvider(
    <ConfirmApproveContent
      decimals={18}
      origin="Dapp.example"
      tokenSymbol="TST"
      toAddress={SPENDER}
      showEditApprovalPermissionModal={() => undefined}
      {...props}
    />,
    configureMockStore()({ ecfWallet: { provider: { type: 'mainnet' } } }),
    { t: (key) => key },
  );

describe('ConfirmApproveContent', function () {
  it('shows the checksummed spender and the amount without expanding details', function () {
    render({ tokenAmount: '1234567.000000000000000001' });
    assert.equal(
      screen.getByTestId('approve-spender').textContent,
      '0x2f318C334780961FB129D2a6c30D0763d9a5C970',
    );
    assert.equal(
      screen.getByTestId('approve-amount').textContent,
      '1234567.000000000000000001 TST',
    );
  });

  it('shows native currency sent along, without expanding details', function () {
    const none = render({ tokenAmount: '1', nativeAmount: '0' });
    assert.equal(screen.queryByTestId('approve-native-amount'), null);
    none.unmount();
    render({
      tokenAmount: '1',
      nativeCurrency: 'ETH',
      nativeAmount: '0.000000000000000001',
    });
    assert.equal(
      screen.getByTestId('approve-native-amount').textContent,
      '0.000000000000000001 ETH',
    );
  });

  it('shows no fee when it is unknown', function () {
    const fee = '.confirm-approve-content__transaction-details-content__fee';
    const known = render({
      tokenAmount: '1',
      nativeCurrency: 'ETH',
      ethTransactionFee: '0.5',
    });
    assert.equal(known.container.querySelector(fee).textContent, '0.5 ETH');
    known.unmount();
    const unknown = render({ tokenAmount: '1', nativeCurrency: 'ETH' });
    assert.equal(unknown.container.querySelector(fee).textContent, '');
  });

  it('labels unlimited approvals, and shows a custom amount instead', function () {
    const unlimited = render({
      tokenAmount:
        '115792089237316195423570985008687907853269984665640564039457.584007913129639935',
    });
    assert.equal(
      screen.getByTestId('approve-amount').textContent,
      'unlimited TST',
    );
    unlimited.unmount();
    render({
      tokenAmount:
        '115792089237316195423570985008687907853269984665640564039457.584007913129639935',
      customTokenAmount: '25',
    });
    assert.equal(screen.getByTestId('approve-amount').textContent, '25 TST');
  });
});
