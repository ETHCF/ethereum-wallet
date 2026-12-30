import assert from 'assert';
import proxyquire from 'proxyquire';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';

const TOKEN = '0x1111111111111111111111111111111111111111';
const RECIPIENT = `0x${'3'.repeat(40)}`;

// The props the page gives the confirmation it renders.
let baseProps;
let details;

const { default: ConfirmTokenTransactionBase } = proxyquire(
  '../../confirm-token-transaction-base/confirm-token-transaction-base.container.js',
  {
    './confirm-token-transaction-base.component': {
      __esModule: true,
      default: (props) => {
        baseProps = props;
        return null;
      },
      '@noCallThru': true,
    },
    '../../hooks/useTokenDetails': { useTokenDetails: () => details },
  },
);
const { default: ConfirmSendTokenComponent } = proxyquire(
  '../confirm-send-token.component.js',
  {
    '../confirm-token-transaction-base': {
      __esModule: true,
      default: ConfirmTokenTransactionBase,
      '@noCallThru': true,
    },
  },
);
const { default: ConfirmSendToken } = proxyquire(
  '../confirm-send-token.container.js',
  {
    './confirm-send-token.component': {
      __esModule: true,
      default: ConfirmSendTokenComponent,
      '@noCallThru': true,
    },
  },
);

describe('ConfirmSendToken', function () {
  const txData = {
    id: 7,
    txParams: {
      from: '0x2222222222222222222222222222222222222222',
      to: TOKEN,
      data: `0xa9059cbb${'0'.repeat(24)}${'3'.repeat(40)}${'0'.repeat(63)}a`,
      gas: '0x5208',
      gasPrice: '0x1',
    },
  };
  const tokenData = {
    params: [
      { name: '_to', value: RECIPIENT },
      { name: '_value', value: '1000000000000000000' },
    ],
  };

  const render = () => {
    const store = configureMockStore([thunk])({
      confirmTransaction: { txData, tokenData },
      ecfWallet: {
        nativeCurrency: 'ETH',
        currentNetworkTxList: [],
        unapprovedTxs: {},
        provider: { chainId: '0x1' },
      },
    });
    renderWithProvider(<ConfirmSendToken />, store, { pathname: '/' });
    return store;
  };

  it('edits a transfer with its token’s decimals and symbol', function () {
    details = { symbol: 'DAI', decimals: 18, known: true, loading: false };
    const store = render();
    baseProps.onEdit({ txData, tokenData });
    const { value } = store
      .getActions()
      .find(({ type }) => type === 'UPDATE_SEND');
    assert.deepEqual(value.token, {
      address: TOKEN,
      symbol: 'DAI',
      decimals: 18,
    });
    assert.equal(value.to, RECIPIENT);
    assert.equal(value.amount, 'de0b6b3a7640000');
    assert.equal(value.editingTransactionId, '7');
  });

  it('does not offer to edit a transfer while its decimals are unknown', function () {
    details = { symbol: '', decimals: 0, known: false, loading: true };
    render();
    assert.equal(baseProps.onEdit, undefined);
  });
});
