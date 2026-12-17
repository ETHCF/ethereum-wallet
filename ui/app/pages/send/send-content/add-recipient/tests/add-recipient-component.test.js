import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import AddRecipient from '../add-recipient.component';

const propsMethodSpies = {
  updateSendTo: sinon.spy(),
  updateSendToError: sinon.spy(),
  updateSendToWarning: sinon.spy(),
};

// The identicons in the lists are connected.
const store = configureMockStore()({
  ecfWallet: { network: '1', provider: { type: 'mainnet' } },
});

function render(props = {}) {
  return renderWithProvider(
    <AddRecipient
      inError={false}
      inWarning={false}
      network="mockNetwork"
      to="mockTo"
      toAccounts={['mockAccount']}
      toDropdownOpen={false}
      updateSendTo={propsMethodSpies.updateSendTo}
      updateSendToError={propsMethodSpies.updateSendToError}
      updateSendToWarning={propsMethodSpies.updateSendToWarning}
      addressBook={[
        {
          address: '0x80F061544cC398520615B5d3e7A3BedD70cd4510',
          name: 'Fav 5',
        },
      ]}
      nonContacts={[
        {
          address: '0x70F061544cC398520615B5d3e7A3BedD70cd4510',
          name: 'Fav 7',
        },
      ]}
      contacts={[
        {
          address: '0x60F061544cC398520615B5d3e7A3BedD70cd4510',
          name: 'Fav 6',
        },
      ]}
      {...props}
    />,
    store,
    { t: (str) => `${str}_t` },
  );
}

const TRANSFER_LINK = '.send__select-recipient-wrapper__list__link';
const GROUP = '.send__select-recipient-wrapper__group';
const GROUP_ITEM = '.send__select-recipient-wrapper__group-item';
const GROUP_ITEM_TITLE = '.send__select-recipient-wrapper__group-item__title';

const titles = (container) =>
  [...container.querySelectorAll(GROUP_ITEM_TITLE)].map(
    (title) => title.textContent,
  );

describe('AddRecipient Component', function () {
  afterEach(function () {
    propsMethodSpies.updateSendTo.resetHistory();
    propsMethodSpies.updateSendToError.resetHistory();
    propsMethodSpies.updateSendToWarning.resetHistory();
  });

  describe('selectRecipient', function () {
    it('should call updateSendTo', function () {
      const { getByText } = render();
      assert.equal(propsMethodSpies.updateSendTo.callCount, 0);
      fireEvent.click(getByText('Fav 6'));
      assert.equal(propsMethodSpies.updateSendTo.callCount, 1);
      assert.deepEqual(propsMethodSpies.updateSendTo.getCall(0).args, [
        '0x60F061544cC398520615B5d3e7A3BedD70cd4510',
        'Fav 6',
      ]);
    });
  });

  describe('render', function () {
    it('should render no content if there are no recents, transfers, and contacts', function () {
      const { container } = render({
        ownedAccounts: [],
        addressBook: [],
        contacts: [],
        nonContacts: [],
      });

      assert.equal(container.querySelectorAll(TRANSFER_LINK).length, 0);
      assert.equal(container.querySelectorAll(GROUP).length, 0);
    });

    it('should render transfer', function () {
      const { container, getByText } = render({
        ownedAccounts: [
          { address: '0x123', name: '123' },
          { address: '0x124', name: '124' },
        ],
        addressBook: [{ address: '0x456', name: 'test-name' }],
      });
      fireEvent.click(getByText('transferBetweenAccounts_t'));

      const xferLink = container.querySelectorAll(TRANSFER_LINK);
      assert.equal(xferLink.length, 1);
      assert.equal(xferLink[0].textContent, 'backToAll_t');

      const groups = container.querySelectorAll(GROUP);
      assert.equal(groups.length, 1);
      assert.deepEqual(titles(groups[0]), ['123', '124']);
    });

    it('should render contacts', function () {
      const contacts = [
        { address: '0x125', name: 'alice' },
        { address: '0x126', name: 'alex' },
        { address: '0x127', name: 'catherine' },
      ];
      const { container } = render({ addressBook: contacts, contacts });

      assert.equal(container.querySelectorAll(TRANSFER_LINK).length, 0);

      // Recents, then contacts grouped by first letter.
      const labels = [
        ...container.querySelectorAll(
          '.send__select-recipient-wrapper__group-label',
        ),
      ].map((label) => label.textContent);
      assert.deepEqual(labels, ['recents_t', 'A', 'C']);
      assert.deepEqual(titles(container), [
        'Fav 7',
        'alice',
        'alex',
        'catherine',
      ]);
    });

    it('should render error when query has no results', function () {
      const { container } = render({
        addressBook: [],
        toError: 'bad',
        contacts: [],
        nonContacts: [],
      });

      const dialogs = container.querySelectorAll('.dialog');

      assert.equal(dialogs.length, 1);
      assert(dialogs[0].classList.contains('dialog--error'));
      assert.equal(dialogs[0].textContent, 'bad_t');
    });

    it('should render error when query has ens does not resolve', function () {
      const { container } = render({
        addressBook: [],
        toError: 'bad',
        ensResolutionError: 'very bad',
        contacts: [],
        nonContacts: [],
      });

      const dialogs = container.querySelectorAll('.dialog');

      assert.equal(dialogs.length, 1);
      assert(dialogs[0].classList.contains('dialog--error'));
      assert.equal(dialogs[0].textContent, 'very bad');
    });

    it('should render warning', function () {
      const { container } = render({
        addressBook: [],
        query: 'yo',
        toWarning: 'watchout',
      });

      const dialogs = container.querySelectorAll('.dialog');

      assert.equal(dialogs.length, 1);
      assert(dialogs[0].classList.contains('dialog--warning'));
      assert.equal(dialogs[0].textContent, 'watchout_t');
    });

    it('labels an ENS resolution with the resolved name, not the typed text', function () {
      const { container } = render({
        query: 'paypaI.eth',
        ensResolution: '0x128',
        ensResolutionName: 'paypai.eth',
      });
      const items = container.querySelectorAll(GROUP_ITEM);
      assert.equal(items.length, 1);
      assert.equal(
        items[0].querySelector(GROUP_ITEM_TITLE).textContent,
        'paypai.eth',
      );
      fireEvent.click(items[0]);
      assert.deepEqual(propsMethodSpies.updateSendTo.lastCall.args, [
        '0x128',
        'paypai.eth',
      ]);
    });

    it('warns when the resolved name differs from the typed one, even with contact matches', function () {
      const { container } = render({
        query: 'paypaI.eth',
        ensResolution: '0x128',
        ensResolutionName: 'paypai.eth',
        addressBook: [{ address: '0x125', name: 'paypal.eth' }],
        contacts: [{ address: '0x125', name: 'paypal.eth' }],
      });
      const dialogs = container.querySelectorAll('.dialog');
      assert.equal(dialogs.length, 1);
      assert(dialogs[0].classList.contains('dialog--warning'));
    });

    it('does not warn when the typed name is the resolved one', function () {
      const { container } = render({
        query: 'paypal.eth',
        ensResolution: '0x128',
        ensResolutionName: 'paypal.eth',
      });
      assert.equal(container.querySelectorAll('.dialog').length, 0);
    });

    it('should not render error when ens resolved', function () {
      const { container } = render({
        addressBook: [],
        toError: 'bad',
        ensResolution: '0x128',
      });

      assert.equal(container.querySelectorAll('.dialog').length, 0);
    });

    it('should not render error when query has results', function () {
      const { container } = render({
        addressBook: [
          { address: '0x125', name: 'alice' },
          { address: '0x126', name: 'alex' },
          { address: '0x127', name: 'catherine' },
        ],
        toError: 'bad',
      });

      assert.equal(container.querySelectorAll('.dialog').length, 0);
    });
  });
});
