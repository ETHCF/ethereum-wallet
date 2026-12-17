import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';

import mockState from '../../../../../../test/data/mock-state.json';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import gasReducer from '../../../../ducks/gas/gas.duck';
import sendReducer from '../../../../ducks/send/send.duck';
import SendContent from '../send-content.component';

describe('SendContent Component', function () {
  // The rows are connected to the send form's state.
  const store = configureMockStore([thunk])({
    ...mockState,
    send: sendReducer(undefined, { type: '' }),
    gas: gasReducer(undefined, { type: '' }),
  });

  const t = (str) => `${str}_t`;

  // What each child of the form is: the add-contact dialog, or a row by its
  // label.
  const renderRows = (props = {}) => {
    const { container } = renderWithProvider(
      <SendContent showHexData {...props} />,
      store,
      { t },
    );
    const form = container.querySelector(
      '.page-container__content .send-v2__form',
    );
    return [...form.children].map((child) =>
      child.classList.contains('send__dialog')
        ? 'Dialog'
        : child.querySelector(':scope > .send-v2__form-label').firstChild
            .textContent,
    );
  };

  describe('render', function () {
    it('should render the dialog and rows in order inside the PageContainerContent component', function () {
      assert.deepEqual(renderRows(), [
        'Dialog',
        'asset_t:',
        'amount_t:',
        'transactionFee_t:',
        'hexData_t:',
      ]);
    });

    it('should not render the SendHexDataRow if props.showHexData is false', function () {
      assert.deepEqual(renderRows({ showHexData: false }), [
        'Dialog',
        'asset_t:',
        'amount_t:',
        'transactionFee_t:',
      ]);
    });

    it('should not render the Dialog if contact has a name', function () {
      assert.deepEqual(
        renderRows({ showHexData: false, contact: { name: 'testName' } }),
        ['asset_t:', 'amount_t:', 'transactionFee_t:'],
      );
    });

    it('should not render the Dialog if it is an ownedAccount', function () {
      assert.deepEqual(
        renderRows({ showHexData: false, isOwnedAccount: true }),
        ['asset_t:', 'amount_t:', 'transactionFee_t:'],
      );
    });
  });
});
