import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import ConfirmDeleteNetwork from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Confirm Delete Network', function () {
  let props;

  beforeEach(function () {
    props = {
      hideModal: sinon.spy(),
      delRpcTarget: sinon.stub().resolves(),
      onConfirm: sinon.spy(),
      target: '',
    };
  });

  const render = () =>
    renderWithProvider(
      <ConfirmDeleteNetwork.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str },
    );

  it('clicks cancel to hide modal', function () {
    const { container } = render();
    fireEvent.click(
      container.querySelector(
        '.button.btn-default.modal-container__footer-button',
      ),
    );

    assert(props.hideModal.calledOnce);
  });

  it('clicks delete to delete the target and hides modal', async function () {
    const { container } = render();
    fireEvent.click(
      container.querySelector(
        '.button.btn-danger.modal-container__footer-button',
      ),
    );

    await waitFor(() => assert(props.hideModal.calledOnce));
    assert(props.delRpcTarget.calledOnce);
    assert(props.onConfirm.calledOnce);
  });
});
