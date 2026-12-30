import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import CancelTransaction from '../cancel-transaction.component';

describe('CancelTransaction Component', function () {
  const t = (key) => key;

  it('should pass the correct props to the Modal component', async function () {
    const createCancelTransactionSpy = sinon
      .stub()
      .callsFake(() => Promise.resolve());
    const hideModalSpy = sinon.spy();

    const { container, getByText } = renderWithProvider(
      <CancelTransaction
        defaultNewGasPrice="0x3b9aca00"
        createCancelTransaction={createCancelTransactionSpy}
        hideModal={hideModalSpy}
        showTransactionConfirmedModal={() => undefined}
      />,
      configureMockStore([thunk])({
        ecfWallet: { provider: { type: 'mainnet', ticker: 'ETH' } },
      }),
      { t },
    );

    assert.equal(container.querySelectorAll('.modal-container').length, 1);
    assert.equal(
      container.querySelector('.modal-container__header-text').textContent,
      'attemptToCancel',
    );

    assert.equal(createCancelTransactionSpy.callCount, 0);
    assert.equal(hideModalSpy.callCount, 0);
    fireEvent.click(getByText('yesLetsTry'));
    assert.equal(createCancelTransactionSpy.callCount, 1);
    await waitFor(() => assert.equal(hideModalSpy.callCount, 1));
    fireEvent.click(getByText('nevermind'));
    assert.equal(hideModalSpy.callCount, 2);
  });

  it('can be tried again after it fails', async function () {
    const createCancelTransaction = sinon.stub().rejects(new Error('failed'));
    const hideModal = sinon.spy();
    const { getByText } = renderWithProvider(
      <CancelTransaction
        createCancelTransaction={createCancelTransaction}
        hideModal={hideModal}
        showTransactionConfirmedModal={() => undefined}
        transactionStatus="submitted"
      />,
      configureMockStore([thunk])({
        ecfWallet: { provider: { type: 'mainnet', ticker: 'ETH' } },
      }),
      { t },
    );
    fireEvent.click(getByText('yesLetsTry'));
    assert.equal(getByText('yesLetsTry').disabled, true);
    await waitFor(() => assert.equal(getByText('yesLetsTry').disabled, false));
    assert.equal(hideModal.callCount, 0);
  });
});
