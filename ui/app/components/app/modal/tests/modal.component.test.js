import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import Modal from '../modal.component';

describe('Modal Component', function () {
  it('should render a modal with a submit button', function () {
    const { container } = render(<Modal />);

    assert.equal(container.querySelectorAll('.modal-container').length, 1);
    const buttons = container.querySelectorAll('button');
    assert.equal(buttons.length, 1);
    assert.ok(buttons[0].classList.contains('btn-secondary'));
  });

  it('should render a modal with a cancel and a submit button', function () {
    const handleCancel = sinon.spy();
    const handleSubmit = sinon.spy();
    const { getAllByRole } = render(
      <Modal
        onCancel={handleCancel}
        cancelText="Cancel"
        onSubmit={handleSubmit}
        submitText="Submit"
      />,
    );

    const buttons = getAllByRole('button');
    assert.equal(buttons.length, 2);
    const [cancelButton, submitButton] = buttons;

    assert.ok(cancelButton.classList.contains('btn-default'));
    assert.equal(cancelButton.textContent, 'Cancel');
    assert.equal(handleCancel.callCount, 0);
    fireEvent.click(cancelButton);
    assert.equal(handleCancel.callCount, 1);

    assert.ok(submitButton.classList.contains('btn-secondary'));
    assert.equal(submitButton.textContent, 'Submit');
    assert.equal(handleSubmit.callCount, 0);
    fireEvent.click(submitButton);
    assert.equal(handleSubmit.callCount, 1);
  });

  it('should render a modal with different button types', function () {
    const { getAllByRole } = render(
      <Modal
        onCancel={() => undefined}
        cancelText="Cancel"
        cancelType="secondary"
        onSubmit={() => undefined}
        submitText="Submit"
        submitType="primary"
      />,
    );

    const buttons = getAllByRole('button');
    assert.equal(buttons.length, 2);
    assert.ok(buttons[0].classList.contains('btn-secondary'));
    assert.ok(buttons[1].classList.contains('btn-primary'));
  });

  it('should render a modal with a header', function () {
    const handleCancel = sinon.spy();
    const handleSubmit = sinon.spy();
    const { container } = render(
      <Modal
        onCancel={handleCancel}
        cancelText="Cancel"
        onSubmit={handleSubmit}
        submitText="Submit"
        headerText="My Header"
        onClose={handleCancel}
      />,
    );

    assert.equal(
      container.querySelector('.modal-container__header-text').textContent,
      'My Header',
    );
    assert.equal(handleCancel.callCount, 0);
    assert.equal(handleSubmit.callCount, 0);
    fireEvent.click(container.querySelector('.modal-container__header-close'));
    assert.equal(handleCancel.callCount, 1);
    assert.equal(handleSubmit.callCount, 0);
  });

  it('should disable the submit button if submitDisabled is true', function () {
    const handleCancel = sinon.spy();
    const handleSubmit = sinon.spy();
    const { getAllByRole } = render(
      <Modal
        onCancel={handleCancel}
        cancelText="Cancel"
        onSubmit={handleSubmit}
        submitText="Submit"
        submitDisabled
        headerText="My Header"
        onClose={handleCancel}
      />,
    );

    const buttons = getAllByRole('button');
    assert.equal(buttons.length, 2);
    const [cancelButton, submitButton] = buttons;

    assert.equal(handleCancel.callCount, 0);
    fireEvent.click(cancelButton);
    assert.equal(handleCancel.callCount, 1);

    assert.equal(submitButton.disabled, true);
    assert.equal(handleSubmit.callCount, 0);
    fireEvent.click(submitButton);
    assert.equal(handleSubmit.callCount, 0);
  });
});
