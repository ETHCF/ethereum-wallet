import { act, fireEvent } from '@testing-library/react';
import assert from 'assert';
import PropTypes from 'prop-types';
import proxyquire from 'proxyquire';
import React from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { createStore } from 'redux';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';

// Shows the props the page passes its content, for the tests to read.
const Content = ({
  ethTransactionFee,
  nativeAmount,
  origin,
  customTokenAmount,
  setCustomAmount,
}) => (
  <button
    onClick={() => setCustomAmount('3')}
    data-custom={customTokenAmount}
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
  customTokenAmount: PropTypes.string,
  setCustomAmount: PropTypes.func,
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

  it('pages to another approval without its custom limit', async function () {
    const first = {
      ...approval,
      txParams: {
        ...approval.txParams,
        data: `0x095ea7b3${'0'.repeat(24)}${'3'.repeat(40)}${'0'.repeat(63)}a`,
      },
    };
    const second = { ...first, id: 8 };
    const state = (txData) => ({
      confirmTransaction: { txData },
      ecfWallet: {
        nativeCurrency: 'ETH',
        currentNetworkTxList: [],
        domainMetadata: {},
        unapprovedTxs: { 7: first, 8: second },
      },
    });
    const store = createStore((_, { txData = first }) => state(txData));
    const { getByTestId, getByText } = renderWithProvider(
      <>
        <Link to="/8">next</Link>
        <Routes>
          <Route path="/:id" element={<ConfirmApprove />} />
        </Routes>
      </>,
      store,
      { t: (str) => str, pathname: '/7' },
    );
    const custom = () =>
      getByTestId('approve-content').getAttribute('data-custom');
    fireEvent.click(getByTestId('approve-content'));
    assert.equal(custom(), '3');

    // The transaction is cleared before the next one's route is shown.
    await act(async () => store.dispatch({ type: 'clear', txData: {} }));
    await act(async () => {
      fireEvent.click(getByText('next'));
      store.dispatch({ type: 'set', txData: second });
    });
    assert.equal(custom(), '');
  });

  it('shows no fee rather than zero when the transaction is missing', function () {
    assert.equal(render({}).hasAttribute('data-fee'), false);
  });
});
