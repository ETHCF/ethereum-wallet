import assert from 'assert';
import PropTypes from 'prop-types';
import proxyquire from 'proxyquire';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';

// Shows the props the page passes its content, for the tests to read.
const Content = ({ ethTransactionFee, nativeAmount, origin }) => (
  <div
    data-testid="approve-content"
    data-fee={ethTransactionFee}
    data-native={nativeAmount}
    data-origin={origin}
  />
);

Content.propTypes = {
  ethTransactionFee: PropTypes.string,
  nativeAmount: PropTypes.string,
  origin: PropTypes.string,
};

const { default: ConfirmApprove } = proxyquire('../confirm-approve.js', {
  './confirm-approve-content': {
    __esModule: true,
    default: Content,
    '@noCallThru': true,
  },
  '../confirm-transaction-base': {
    __esModule: true,
    default: ({ contentComponent }) => contentComponent,
    '@noCallThru': true,
  },
  '../../hooks/useI18nContext': { useI18nContext: () => (key) => key },
  '../../hooks/useTokenDetails': {
    useTokenDetails: () => ({ symbol: 'TST', decimals: 18 }),
  },
  '../../hooks/useTokenTracker': {
    useTokenTracker: () => ({ tokensWithBalances: [] }),
  },
});

describe('ConfirmApprove', function () {
  const approval = {
    id: 7,
    origin: 'https://dapp.example',
    txParams: {
      to: '0x1111111111111111111111111111111111111111',
      data: `0x095ea7b3${'3'.repeat(64)}${'0'.repeat(63)}a`,
      value: '0x4563918244f40001',
      gas: '0x5208',
      gasPrice: '0x174876e800',
    },
  };

  const render = (unapprovedTxs) => {
    const store = configureMockStore()({
      confirmTransaction: { txData: approval },
      ecfWallet: {
        nativeCurrency: 'ETH',
        currentNetworkTxList: [],
        domainMetadata: {},
        unapprovedTxs,
      },
    });
    return renderWithProvider(<ConfirmApprove />, store, {
      t: (str) => str,
      pathname: '/',
    }).getByTestId('approve-content');
  };

  it('uses a pending transaction that is not in the capped list', function () {
    const content = render({ 7: approval });
    // The attached value is shown apart from the fee, and is not rounded.
    assert.equal(content.getAttribute('data-fee'), '0.0021');
    assert.equal(content.getAttribute('data-native'), '5.000000000000000001');
    assert.equal(content.getAttribute('data-origin'), 'Https://dapp.example');
  });

  it('shows no fee rather than zero when the transaction is missing', function () {
    assert.equal(render({}).hasAttribute('data-fee'), false);
  });
});
