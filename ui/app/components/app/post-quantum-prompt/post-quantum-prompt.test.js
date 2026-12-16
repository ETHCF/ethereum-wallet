import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import PostQuantumPrompt from '.';
import { renderWithProvider } from '../../../../../test/lib/render-helpers';

const ACCOUNT = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';

function walletState(overrides = {}) {
  return {
    ecfWallet: {
      provider: { type: 'hegota-devnet-0' },
      useHegotaPostQuantum: true,
      selectedAddress: ACCOUNT,
      identities: { [ACCOUNT]: { address: ACCOUNT, name: 'Account 1' } },
      keyrings: [{ type: 'HD Key Tree', accounts: [ACCOUNT] }],
      postQuantumAccounts: {},
      ...overrides,
    },
  };
}

describe('PostQuantumPrompt', function () {
  it('offers the migration to an account that can migrate, and opens it', function () {
    const store = configureMockStore([thunk])(walletState());
    const { getByTestId } = renderWithProvider(<PostQuantumPrompt />, store);
    const prompt = getByTestId('post-quantum-prompt');
    assert.equal(prompt.textContent, '[postQuantumPrompt]');
    fireEvent.click(prompt);
    assert.deepEqual(store.getActions()[0].payload, {
      name: 'POST_QUANTUM_MIGRATION',
    });
  });

  it('shows nothing where the migration is not offered', function () {
    const cases = [
      { useHegotaPostQuantum: false },
      { provider: { type: 'sepolia' } },
      { keyrings: [{ type: 'Simple Key Pair', accounts: [ACCOUNT] }] },
      { keyrings: [{ type: 'Ledger Hardware', accounts: [ACCOUNT] }] },
      {
        postQuantumAccounts: {
          '0x2a0f1895': { [ACCOUNT]: { migratedAt: 1 } },
        },
      },
    ];
    for (const overrides of cases) {
      const { queryByTestId, unmount } = renderWithProvider(
        <PostQuantumPrompt />,
        configureMockStore([thunk])(walletState(overrides)),
      );
      assert.equal(
        queryByTestId('post-quantum-prompt'),
        null,
        JSON.stringify(overrides),
      );
      unmount();
    }
  });
});
