import assert from 'assert';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import mockState from '../../../../../../test/data/mock-state.json';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import EthOverview from '../eth-overview';

const ACCOUNT = mockState.ecfWallet.selectedAddress;
const HEGOTA = '0x2a0f1895';

function render({ provider, postQuantumAccounts = {} }) {
  const state = {
    ...mockState,
    ecfWallet: {
      ...mockState.ecfWallet,
      provider: { ...mockState.ecfWallet.provider, ...provider },
      postQuantumAccounts,
    },
  };
  return renderWithProvider(
    <MemoryRouter>
      <EthOverview />
    </MemoryRouter>,
    configureMockStore([thunk])(state),
  );
}

const migrated = {
  [HEGOTA]: { [ACCOUNT]: { migratedAt: 1, keyHash: `0x${'ab'.repeat(32)}` } },
};

describe('EthOverview', function () {
  it('tags a post-quantum account on its post-quantum network', function () {
    const { getByTestId } = render({
      provider: { type: 'hegota-devnet-0' },
      postQuantumAccounts: migrated,
    });
    assert.equal(
      getByTestId('eth-overview__post-quantum-tag').textContent,
      '[postQuantumTag]',
    );
  });

  it('does not tag other accounts, or the account on other networks', function () {
    const cases = [
      { provider: { type: 'hegota-devnet-0' } },
      { provider: { type: 'sepolia' }, postQuantumAccounts: migrated },
      { provider: { type: 'mainnet' }, postQuantumAccounts: migrated },
    ];
    for (const options of cases) {
      const { queryByTestId, unmount } = render(options);
      assert.equal(
        queryByTestId('eth-overview__post-quantum-tag'),
        null,
        JSON.stringify(options),
      );
      unmount();
    }
  });
});
