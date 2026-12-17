import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import PageFooter from '../page-container-footer.component';

describe('Page Footer', function () {
  let onCancel;
  let onSubmit;

  beforeEach(function () {
    onCancel = sinon.spy();
    onSubmit = sinon.spy();
  });

  const render = (props = {}) =>
    renderWithProvider(
      <PageFooter
        onCancel={onCancel}
        onSubmit={onSubmit}
        cancelText="Cancel"
        submitText="Submit"
        disabled={false}
        submitButtonType="Test Type"
        {...props}
      />,
      undefined,
      { t: (key) => `[${key}]` },
    );

  const buttons = (container) =>
    container.querySelectorAll('.page-container__footer-button');

  it('should render a secondary footer inside page-container__footer when given children', function () {
    const { container, getByText } = renderWithProvider(
      <PageFooter>
        <div>Works</div>
      </PageFooter>,
      undefined,
      { t: (key) => `[${key}]` },
    );

    const secondary = container.querySelectorAll(
      '.page-container__footer .page-container__footer-secondary',
    );
    assert.equal(secondary.length, 1);
    assert.ok(secondary[0].contains(getByText('Works')));
  });

  it('passes text, type and disabled props to the buttons', function () {
    const { container } = render();
    const [cancel, submit] = buttons(container);
    assert.equal(cancel.textContent, 'Cancel');
    assert.equal(submit.textContent, 'Submit');
    // Button maps an unknown type to its default style.
    assert.ok(submit.classList.contains('btn-default'));
    assert.equal(submit.disabled, false);
  });

  it('disables the cancel button and sets custom test ids when asked', function () {
    const { container } = render({
      cancelDisabled: true,
      cancelTestId: 'custom-cancel',
      submitTestId: 'custom-submit',
    });
    const [cancel, submit] = buttons(container);
    assert.equal(cancel.disabled, true);
    assert.equal(cancel.getAttribute('data-testid'), 'custom-cancel');
    assert.equal(submit.getAttribute('data-testid'), 'custom-submit');
  });

  describe('Cancel Button', function () {
    it('should call cancel when click is simulated', function () {
      const { getByText } = render();
      fireEvent.click(getByText('Cancel'));
      assert.equal(onCancel.callCount, 1);
      assert.equal(onSubmit.callCount, 0);
    });
  });

  describe('Submit Button', function () {
    it('should call submit when click is simulated', function () {
      const { getByText } = render();
      fireEvent.click(getByText('Submit'));
      assert.equal(onSubmit.callCount, 1);
      assert.equal(onCancel.callCount, 0);
    });
  });
});
