import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import Sidebar from '../sidebar.component';

const t = (str1, str2) => (str2 ? str1 + str2 : str1);
const ACCOUNT = '0xd8f6a2ffb0fc5952d16c9768b71cfd35b6399aa5';

describe('Sidebar Component', function () {
  let hideSidebar;

  beforeEach(function () {
    hideSidebar = sinon.spy();
  });

  // Enough state for the customize-gas content, the connected
  // GasModalPageContainer, outside of a confirmation.
  const store = () =>
    configureMockStore([thunk])({
      appState: { modal: { modalState: { props: {} } } },
      ecfWallet: {
        send: { amount: '0x0', gasLimit: '0x5208', gasPrice: '0x3b9aca00' },
        currentNetworkTxList: [],
        provider: { type: 'mainnet' },
        selectedAddress: ACCOUNT,
        identities: { [ACCOUNT]: { address: ACCOUNT, name: 'Account 1' } },
        accounts: { [ACCOUNT]: { address: ACCOUNT, balance: '0x0' } },
        cachedBalances: {},
        conversionRate: 1000,
        currentCurrency: 'usd',
        preferences: {},
      },
      gas: { basicEstimates: {}, customData: {} },
      confirmTransaction: { txData: {} },
    });

  const render = (props = {}) =>
    renderWithProvider(
      <Sidebar
        sidebarOpen={false}
        hideSidebar={hideSidebar}
        transitionName="someTransition"
        type="customize-gas"
        {...props}
      />,
      store(),
      { t },
    );

  describe('overlay', function () {
    it('should call hideSidebar when clicked', function () {
      const { container } = render({ sidebarOpen: true });
      assert.equal(hideSidebar.callCount, 0);
      fireEvent.click(container.querySelector('.sidebar-overlay'));
      assert.equal(hideSidebar.callCount, 1);
    });
  });

  describe('sidebar content', function () {
    it('should render the customize gas page with the type customize-gas', function () {
      const { container } = render({ sidebarOpen: true });
      const sidebar = container.querySelector('.sidebar-left');
      assert(sidebar);
      assert(sidebar.querySelector('.gas-modal-page-container'));
    });

    it('should not render with an unrecognized type', function () {
      const { container } = render({ sidebarOpen: true, type: 'foobar' });
      assert.equal(container.querySelector('.sidebar-left'), null);
      assert.equal(container.querySelector('.gas-modal-page-container'), null);
    });
  });

  describe('render', function () {
    it('should render the transition group without any children', function () {
      const { container } = render();
      const root = container.firstElementChild;
      assert.equal(root.children.length, 1);
      assert.equal(root.firstElementChild.children.length, 0);
      assert.equal(container.querySelector('.sidebar-overlay'), null);
    });

    it('should render sidebar content and the overlay if sidebarOpen is true', function () {
      const { container } = render({ sidebarOpen: true });
      const root = container.firstElementChild;
      assert.equal(root.children.length, 2);
      assert(root.children[1].classList.contains('sidebar-overlay'));
      const transitionGroup = root.children[0];
      assert.equal(transitionGroup.children.length, 1);
      const sidebar = transitionGroup.children[0];
      assert(sidebar.classList.contains('sidebar-left'));
      assert(
        sidebar.firstElementChild.classList.contains(
          'gas-modal-page-container',
        ),
      );
    });
  });
});
