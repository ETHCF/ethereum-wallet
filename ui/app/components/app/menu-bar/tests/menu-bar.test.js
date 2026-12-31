import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import createMockStore from 'redux-mock-store';

import MenuBar from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';

const initState = {
  activeTab: {},
  ecfWallet: {
    network: '1',
    selectedAddress: '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc',
    identities: {
      '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc': {
        address: '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc',
        name: 'Account 1',
      },
    },
    keyrings: [
      {
        type: 'HD Key Tree',
        accounts: ['0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc'],
      },
    ],
    frequentRpcListDetail: [],
  },
};
const mockStore = createMockStore();

describe('MenuBar', function () {
  const render = () =>
    renderWithProvider(<MenuBar />, mockStore(initState), {
      t: (str) => str,
      pathname: '/',
    });

  const accountOptionsMenu = (baseElement) =>
    baseElement.querySelector('.account-options-menu');

  it('opens account detail menu when account options is clicked', async function () {
    const { baseElement, getByTestId } = render();
    assert.equal(accountOptionsMenu(baseElement), null);
    fireEvent.click(getByTestId('account-options-menu-button'));
    await waitFor(() => assert.ok(accountOptionsMenu(baseElement)));
    assert.ok(getByTestId('account-options-menu__sign-message'));
  });

  it('closes the account options menu when clicked outside of it', async function () {
    const { baseElement, getByTestId } = render();
    fireEvent.click(getByTestId('account-options-menu-button'));
    await waitFor(() => assert.ok(accountOptionsMenu(baseElement)));
    fireEvent.click(baseElement.querySelector('.menu__background'));
    await waitFor(() => assert.equal(accountOptionsMenu(baseElement), null));
  });
});
