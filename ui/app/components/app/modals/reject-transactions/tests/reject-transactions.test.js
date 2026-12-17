import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import RejectTransactionsModal from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Reject Transactions Model', function () {
  let getByRole;

  const props = {
    onSubmit: sinon.spy(),
    hideModal: sinon.spy(),
    unapprovedTxCount: 2,
  };

  beforeEach(function () {
    ({ getByRole } = renderWithProvider(
      <RejectTransactionsModal.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str },
    ));
  });

  afterEach(function () {
    props.onSubmit.resetHistory();
    props.hideModal.resetHistory();
  });

  it('hides modal when cancel button is clicked', function () {
    fireEvent.click(getByRole('button', { name: 'cancel' }));

    assert(props.hideModal.calledOnce);
    assert.equal(props.onSubmit.called, false);
  });

  it('onSubmit is called and hides modal when reject all clicked', async function () {
    fireEvent.click(getByRole('button', { name: 'rejectAll' }));

    await waitFor(() => {
      assert(props.onSubmit.calledOnce);
      assert(props.hideModal.calledOnce);
    });
  });
});
