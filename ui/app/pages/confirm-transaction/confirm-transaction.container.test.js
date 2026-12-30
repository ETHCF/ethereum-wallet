import assert from 'assert';
import React from 'react';
import { Route, Routes } from 'react-router-dom';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import { renderWithProvider } from '../../../../test/lib/render-helpers';
import ConfirmTransactionSwitch from '../confirm-transaction-switch';
import ConfirmTransaction from './confirm-transaction.container';

describe('Opening a pending request by its id', function () {
  const message = (id, time) => ({
    id,
    time,
    type: 'personal_sign',
    status: 'unapproved',
    msgParams: { data: '0x1234', from: '0x1', origin: 'https://site.test' },
  });
  const state = {
    ecfWallet: {
      network: '1',
      provider: { type: 'mainnet', chainId: '0x1' },
      unapprovedTxs: {},
      unapprovedPersonalMsgs: { 1: message(1, 1), 2: message(2, 2) },
      currentNetworkTxList: [],
      cachedBalances: {},
      selectedAddress: '0x1',
      accounts: { '0x1': { address: '0x1', balance: '0x0' } },
      identities: { '0x1': { address: '0x1', name: 'Account 1' } },
      addressBook: {},
      domainMetadata: {},
      frequentRpcListDetail: [],
      preferences: {},
      send: {},
    },
    appState: {},
    history: { mostRecentOverviewPage: '/' },
    confirmTransaction: { txData: {} },
  };
  const newStore = () => configureMockStore([thunk])(state);

  it('selects a signature request that is not the oldest', function () {
    const store = newStore();
    renderWithProvider(
      <Routes>
        <Route
          path="/confirm-transaction/:id?/*"
          element={<ConfirmTransaction />}
        />
      </Routes>,
      store,
      { t: (key) => key, pathname: '/confirm-transaction/2/unmatched' },
    );
    const updates = store
      .getActions()
      .filter(({ type }) => type.endsWith('UPDATE_TX_DATA'));
    assert.deepEqual(
      updates.map(({ payload }) => payload.id),
      [2],
    );
  });

  it('redirects to the request named in the URL', function () {
    const { container } = renderWithProvider(
      <Routes>
        <Route
          path="/confirm-transaction/2"
          element={<ConfirmTransactionSwitch />}
        />
        <Route
          path="/confirm-transaction/2/signature-request"
          element="second"
        />
        <Route path="*" element="other" />
      </Routes>,
      newStore(),
      { t: (key) => key, pathname: '/confirm-transaction/2' },
    );
    assert.equal(container.textContent, 'second');
  });
});
