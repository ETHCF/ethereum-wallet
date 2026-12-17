import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import createMockStore from 'redux-mock-store';
import sinon from 'sinon';

import ConfirmRemoveAccount from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Confirm Remove Account', function () {
  const state = {
    ecfWallet: {},
  };

  const mockStore = createMockStore();
  const store = mockStore(state);

  let props;
  let container;
  let getByText;

  beforeEach(function () {
    props = {
      hideModal: sinon.spy(),
      removeAccount: sinon.stub().resolves(),
      network: '101',
      identity: {
        address: '0xAddress',
        name: 'Account 1',
      },
    };
    ({ container, getByText } = renderWithProvider(
      <ConfirmRemoveAccount.WrappedComponent {...props} />,
      store,
      { t: (str) => str },
    ));
  });

  it('nevermind', function () {
    fireEvent.click(getByText('nevermind'));

    assert(props.hideModal.calledOnce);
  });

  it('remove', async function () {
    fireEvent.click(getByText('remove'));

    assert(props.removeAccount.calledOnce);
    assert.equal(
      props.removeAccount.getCall(0).args[0],
      props.identity.address,
    );

    await waitFor(() => assert(props.hideModal.calledOnce));
  });

  it('closes', function () {
    fireEvent.click(container.querySelector('.modal-container__header-close'));

    assert(props.hideModal.calledOnce);
  });
});
