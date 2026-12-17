import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import AppHeader from '..';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';

describe('App Header', function () {
  let props;

  beforeEach(function () {
    props = {
      hideNetworkDropdown: sinon.spy(),
      showNetworkDropdown: sinon.spy(),
      toggleAccountMenu: sinon.spy(),
      navigate: sinon.spy(),
      network: 'test',
      provider: {},
      selectedAddress: '0xAddress',
      disabled: false,
      hideNetworkIndicator: false,
      networkDropdownOpen: false,
      isUnlocked: true,
    };
  });

  const render = (overrides = {}) =>
    renderWithProvider(
      <AppHeader.WrappedComponent {...props} {...overrides} />,
      configureMockStore([thunk])({
        ecfWallet: { network: 'test', provider: {} },
      }),
      { t: (str) => str },
    );

  describe('App Header Logo', function () {
    it('routes to default route when logo is clicked', function () {
      const { container } = render();
      fireEvent.click(container.querySelector('.app-header__logo-container'));
      assert(props.navigate.calledOnce);
      assert.equal(props.navigate.getCall(0).args[0], '/');
    });
  });

  describe('Network', function () {
    it('shows network dropdown when networkDropdownOpen is false', function () {
      const { getByTestId } = render();
      fireEvent.click(getByTestId('network-display'));
      assert(props.showNetworkDropdown.calledOnce);
    });

    it('hides network dropdown when networkDropdownOpen is true', function () {
      const { getByTestId } = render({ networkDropdownOpen: true });
      fireEvent.click(getByTestId('network-display'));
      assert(props.hideNetworkDropdown.calledOnce);
    });

    it('hides network indicator', function () {
      const { queryByTestId } = render({ hideNetworkIndicator: true });
      assert.equal(queryByTestId('network-display'), null);
    });
  });

  describe('Account Menu', function () {
    it('toggles account menu', function () {
      const { container } = render();
      fireEvent.click(container.querySelector('.account-menu__icon'));
      assert(props.toggleAccountMenu.calledOnce);
    });

    it('does not toggle account menu when disabled', function () {
      const { container } = render({ disabled: true });
      fireEvent.click(container.querySelector('.account-menu__icon'));
      assert(props.toggleAccountMenu.notCalled);
    });
  });
});
