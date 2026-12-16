import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import { PostQuantumMigrationWatcher } from '.';

const ACCOUNT = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';

function renderWatcher({ progress, unapprovedTxs = {}, modalOpen = false }) {
  const store = configureMockStore([thunk])({
    appState: {
      modal: {
        open: modalOpen,
        modalState: { name: modalOpen ? 'POST_QUANTUM_MIGRATION' : null },
      },
    },
    ecfWallet: {
      selectedAddress: ACCOUNT,
      postQuantumMigration: { [ACCOUNT]: progress },
      unapprovedTxs,
    },
  });
  const { getByTestId } = render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<PostQuantumMigrationWatcher />} />
          <Route
            path="/confirm-transaction/:id"
            element={<div data-testid="confirm-page" />}
          />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
  return { store, getByTestId };
}

const types = (store) => store.getActions().map(({ type }) => type);

describe('PostQuantumMigrationWatcher', function () {
  it('opens a transaction the migration proposes for approval', function () {
    const { store, getByTestId } = renderWatcher({
      progress: {
        running: true,
        awaitingApproval: { id: 7, purpose: 'postQuantumPurposeFundCanary' },
      },
      unapprovedTxs: { 7: { id: 7 } },
      modalOpen: true,
    });
    assert.ok(getByTestId('confirm-page'));
    assert.ok(types(store).includes('UI_MODAL_CLOSE'));
  });

  it('shows the progress again on returning while the migration runs', function () {
    const { store } = renderWatcher({
      progress: { running: true, step: 'canary' },
    });
    assert.deepEqual(
      store.getActions().find(({ type }) => type === 'UI_MODAL_OPEN')?.payload,
      { name: 'POST_QUANTUM_MIGRATION' },
    );
  });

  it('does nothing when no migration runs', function () {
    for (const progress of [undefined, { step: 'confirm', ready: true }]) {
      const { store } = renderWatcher({ progress });
      assert.deepEqual(store.getActions(), []);
    }
  });
});
