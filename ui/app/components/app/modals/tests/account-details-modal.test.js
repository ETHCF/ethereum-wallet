import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import AccountDetailsModal from '../account-details-modal';

describe('Account Details Modal', function () {
  let props;
  let originalPlatform;

  // AccountModalContainer and QrView, inside the modal, are connected.
  const store = configureMockStore()({
    ecfWallet: {
      selectedAddress: '0xAddress',
      identities: {
        '0xAddress': { address: '0xAddress', name: 'Account 1' },
      },
    },
    appState: { warning: null },
  });

  beforeEach(function () {
    originalPlatform = global.platform;
    global.platform = { openTab: sinon.spy() };
    props = {
      hideModal: sinon.spy(),
      setAccountLabel: sinon.spy(),
      showExportPrivateKeyModal: sinon.spy(),
      network: 'test',
      rpcPrefs: {},
      selectedIdentity: {
        address: '0xAddress',
        name: 'Account 1',
      },
      keyrings: [
        {
          type: 'HD Key Tree',
          accounts: ['0xAddress'],
        },
      ],
      identities: {
        '0xAddress': {
          address: '0xAddress',
          name: 'Account 1',
        },
      },
    };
  });

  afterEach(function () {
    global.platform = originalPlatform;
  });

  const render = (overrides = {}) =>
    renderWithProvider(
      <AccountDetailsModal.WrappedComponent {...props} {...overrides} />,
      store,
      { t: (str) => str },
    );

  const modalButtons = (container) =>
    container.querySelectorAll('.account-details-modal__button');

  it('sets account label when changing default account label', function () {
    const { container } = render();
    const label = container.querySelector('.account-details-modal__name');
    fireEvent.click(label.querySelector('.editable-label__icon'));
    fireEvent.change(label.querySelector('input'), {
      target: { value: 'New Label' },
    });
    fireEvent.click(label.querySelector('.editable-label__icon'));

    assert(props.setAccountLabel.calledOnce);
    assert.equal(props.setAccountLabel.getCall(0).args[1], 'New Label');
  });

  it('opens new tab when view block explorer is clicked', function () {
    const { container } = render();
    fireEvent.click(modalButtons(container)[0]);
    assert(global.platform.openTab.calledOnce);
  });

  it('shows export private key modal when clicked', function () {
    const { container } = render();
    const buttons = modalButtons(container);
    fireEvent.click(buttons[buttons.length - 1]);
    assert(props.showExportPrivateKeyModal.calledOnce);
  });

  it('sets blockexplorerview text when block explorer url in rpcPrefs exists', function () {
    const blockExplorerUrl = 'https://block.explorer';
    const { container } = render({ rpcPrefs: { blockExplorerUrl } });

    const blockExplorerLink = modalButtons(container)[0];

    assert.equal(blockExplorerLink.tagName, 'BUTTON');
    assert.equal(
      blockExplorerLink.className,
      'button btn-secondary account-details-modal__button',
    );
    assert.equal(blockExplorerLink.textContent, 'blockExplorerView');
  });
});
