import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import AccountMenu from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';

describe('Account Menu', function () {
  const mockStore = {
    ecfWallet: {
      provider: {
        type: 'test',
      },
      preferences: {
        useNativeCurrencyAsPrimaryCurrency: true,
      },
    },
  };

  const store = configureMockStore()(mockStore);

  let props;

  const render = (extraProps = {}) =>
    renderWithProvider(
      <AccountMenu.WrappedComponent {...props} {...extraProps} />,
      store,
      { t: (str) => str, pathname: '/' },
    );

  beforeEach(function () {
    props = {
      isAccountMenuOpen: true,
      addressConnectedDomainMap: {},
      accounts: [
        {
          address: '0xAddress',
          name: 'Account 1',
          balance: '0x0',
        },
        {
          address: '0xImportedAddress',
          name: 'Imported Account 1',
          balance: '0x0',
        },
      ],
      keyrings: [
        {
          type: 'HD Key Tree',
          accounts: ['0xAdress'],
        },
        {
          type: 'Simple Key Pair',
          accounts: ['0xImportedAddress'],
        },
      ],
      prevIsAccountMenuOpen: false,
      lockEcfWallet: sinon.spy(),
      showAccountDetail: sinon.spy(),
      showRemoveAccountConfirmationModal: sinon.spy(),
      toggleAccountMenu: sinon.spy(),
      navigate: sinon.spy(),
    };
  });

  describe('Render Content', function () {
    it('renders a name and balance for each account', function () {
      const { container } = render();
      assert.equal(container.querySelectorAll('.account-menu__name').length, 2);
      assert.equal(
        container.querySelectorAll(
          '.currency-display-component.account-menu__balance',
        ).length,
        2,
      );
    });

    it('simulate click', function () {
      const { container } = render();
      fireEvent.click(
        container.querySelector('.account-menu__account.menu__item--clickable'),
      );

      assert(props.showAccountDetail.calledOnce);
      assert.equal(props.showAccountDetail.getCall(0).args[0], '0xAddress');
    });

    it('render imported account label', function () {
      const { container } = render();
      const labels = container.querySelectorAll('.keyring-label.allcaps');
      assert.equal(labels.length, 1);
      assert.equal(labels[0].textContent, 'imported');
    });
  });

  describe('post-quantum accounts', function () {
    it('labels each post-quantum account, beside any keyring label', function () {
      const { container, getAllByTestId } = render({
        postQuantumAddresses: ['0xaddress', '0ximportedaddress'],
      });
      const labels = getAllByTestId('account-menu__post-quantum');
      assert.equal(labels.length, 2);
      assert.equal(labels[0].textContent, 'postQuantumTag');
      // The imported account keeps its own label too.
      assert.ok(
        [...container.querySelectorAll('.keyring-label.allcaps')]
          .map((label) => label.textContent)
          .includes('imported'),
      );
    });

    it('labels nothing without post-quantum accounts', function () {
      const { queryAllByTestId } = render();
      assert.equal(queryAllByTestId('account-menu__post-quantum').length, 0);
    });
  });

  describe('Log Out', function () {
    it('simulate click', function () {
      const { container } = render();
      fireEvent.click(container.querySelector('.account-menu__lock-button'));
      assert(props.lockEcfWallet.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/');
    });
  });

  describe('Create Account', function () {
    it('calls toggle menu and push new-account route to history', function () {
      const { getByText } = render();
      fireEvent.click(getByText('createAccount'));
      assert(props.toggleAccountMenu.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/new-account');
    });
  });

  describe('Import Account', function () {
    it('calls toggle menu and push /new-account/import route to history', function () {
      const { getByText } = render();
      fireEvent.click(getByText('importAccount'));
      assert(props.toggleAccountMenu.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/new-account/import');
    });
  });

  describe('Connect Hardware Wallet', function () {
    it('calls toggle menu and push /new-account/connect route to history', function () {
      const { getByText } = render();
      fireEvent.click(getByText('connectHardwareWallet'));
      assert(props.toggleAccountMenu.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/new-account/connect');
    });
  });

  describe('Info & Help', function () {
    it('calls toggle menu and push /settings/about-us route to history', function () {
      const { getByText } = render();
      fireEvent.click(getByText('infoHelp'));
      assert(props.toggleAccountMenu.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/settings/about-us');
    });
  });

  describe('Settings', function () {
    it('calls toggle menu and push /settings route to history', function () {
      const { getByText } = render();
      fireEvent.click(getByText('settings'));
      assert(props.toggleAccountMenu.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/settings');
    });
  });
});
