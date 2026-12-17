import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import AccountMismatchWarning from '../account-mismatch-warning.component';

describe('AccountMismatchWarning', function () {
  const store = configureMockStore()({
    ecfWallet: {
      network: '1',
      selectedAddress: 'mockedAddress',
      accounts: {
        mockedAddress: { address: 'mockedAddress', balance: '0x0' },
      },
      cachedBalances: {},
    },
  });

  it('renders nothing when the addresses match', function () {
    const { container } = renderWithProvider(
      <AccountMismatchWarning address="mockedAddress" />,
      store,
    );
    assert.equal(container.querySelector('.info-icon'), null);
  });

  it('renders a warning info icon when addresses do not match', function () {
    const { container } = renderWithProvider(
      <AccountMismatchWarning address="mockedAddress2" />,
      store,
    );
    assert.equal(
      container.querySelectorAll('.info-icon.info-icon--warning').length,
      1,
    );
  });
});
