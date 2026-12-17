import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import TransactionConfirmed from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Transaction Confirmed', function () {
  it('clicks ok to submit and hide modal', function () {
    const props = {
      onSubmit: sinon.spy(),
      hideModal: sinon.spy(),
    };
    const { container } = renderWithProvider(
      <TransactionConfirmed.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str },
    );
    fireEvent.click(
      container.querySelector('.btn-secondary.modal-container__footer-button'),
    );

    assert(props.onSubmit.calledOnce);
    assert(props.hideModal.calledOnce);
  });
});
