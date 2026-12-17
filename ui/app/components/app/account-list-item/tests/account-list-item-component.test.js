import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import * as utils from '../../../../helpers/utils/util';
import AccountListItem from '../account-list-item';

describe('AccountListItem Component', function () {
  let propsMethodSpies, checksumAddressStub;

  // AccountMismatchWarning, inside the item, reads the selected account.
  const store = configureMockStore()({
    ecfWallet: {
      network: '1',
      selectedAddress: 'mockAddress',
      accounts: { mockAddress: { address: 'mockAddress', balance: '0x0' } },
      cachedBalances: {},
    },
  });

  const render = (props = {}) =>
    renderWithProvider(
      <AccountListItem
        account={{
          address: 'mockAddress',
          name: 'mockName',
          balance: 'mockBalance',
        }}
        className="mockClassName"
        displayAddress={false}
        handleClick={propsMethodSpies.handleClick}
        icon={<i className="mockIcon" />}
        {...props}
      />,
      store,
      { t: (str) => `${str}_t` },
    );

  describe('render', function () {
    beforeEach(function () {
      checksumAddressStub = sinon
        .stub(utils, 'checksumAddress')
        .returns('mockCheckSumAddress');
      propsMethodSpies = {
        handleClick: sinon.spy(),
      };
    });

    afterEach(function () {
      sinon.restore();
    });

    it('should render a div with the passed className', function () {
      const { container } = render();
      const items = container.querySelectorAll('.mockClassName');
      assert.equal(items.length, 1);
      assert.equal(items[0].tagName, 'DIV');
      assert(items[0].classList.contains('account-list-item'));
    });

    it('should call handleClick with the expected props when the root div is clicked', function () {
      const { container } = render();
      assert.equal(propsMethodSpies.handleClick.callCount, 0);
      fireEvent.click(container.querySelector('.mockClassName'));
      assert.equal(propsMethodSpies.handleClick.callCount, 1);
      assert.deepEqual(propsMethodSpies.handleClick.getCall(0).args, [
        { address: 'mockAddress', name: 'mockName', balance: 'mockBalance' },
      ]);
    });

    it('should show the account name if it exists', function () {
      const { container } = render();
      assert.equal(
        container.querySelector(
          '.mockClassName > .account-list-item__top-row .account-list-item__account-name',
        ).textContent,
        'mockName',
      );
    });

    it('should show the account address if there is no name', function () {
      const { container } = render({
        account: { address: 'addressButNoName' },
      });
      assert.equal(
        container.querySelector(
          '.mockClassName > .account-list-item__top-row .account-list-item__account-name',
        ).textContent,
        'addressButNoName',
      );
    });

    it('should render the passed icon', function () {
      const { container } = render();
      const icon = container.querySelector(
        '.mockClassName > .account-list-item__top-row .account-list-item__icon',
      );
      const child = icon.firstElementChild;
      assert.equal(child.tagName, 'I');
      assert(child.classList.contains('mockIcon'));
    });

    it('should not render an icon if none is passed', function () {
      const { container } = render({ icon: null });
      assert.equal(
        container.querySelectorAll(
          '.mockClassName > .account-list-item__top-row .account-list-item__icon',
        ).length,
        0,
      );
    });

    it('should render the account address as a checksumAddress if displayAddress is true and name is provided', function () {
      const { container } = render({ displayAddress: true });
      const addresses = container.querySelectorAll(
        '.account-list-item__account-address',
      );
      assert.equal(addresses.length, 1);
      assert.equal(addresses[0].textContent, 'mockCheckSumAddress');
      assert(checksumAddressStub.calledWith('mockAddress'));
    });

    it('should not render the account address as a checksumAddress if displayAddress is false', function () {
      const { container } = render({ displayAddress: false });
      assert.equal(
        container.querySelectorAll('.account-list-item__account-address')
          .length,
        0,
      );
    });

    it('should not render the account address as a checksumAddress if name is not provided', function () {
      const { container } = render({
        account: { address: 'someAddressButNoName' },
        displayAddress: true,
      });
      assert.equal(
        container.querySelectorAll('.account-list-item__account-address')
          .length,
        0,
      );
    });
  });
});
