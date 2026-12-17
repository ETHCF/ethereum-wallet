import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import SendRowWrapper from '../send-row-wrapper.component';

describe('SendContent Component', function () {
  const store = configureMockStore()({
    send: { errors: { mockErrorType: 'mockErrorMessage' } },
  });

  const renderRow = (props, children) =>
    renderWithProvider(
      <SendRowWrapper
        errorType="mockErrorType"
        label="mockLabel"
        showError={false}
        {...props}
      >
        {children}
      </SendRowWrapper>,
      store,
      { t: (str) => str },
    );

  const oneChild = <span>Mock Form Field</span>;
  const twoChildren = [
    <span key="label">Mock Custom Label Content</span>,
    <span key="field">Mock Form Field</span>,
  ];

  describe('render', function () {
    it('should render the label as a child of the send-v2__form-label', function () {
      const { container } = renderRow({}, oneChild);
      const label = container.querySelector(
        '.send-v2__form-row > .send-v2__form-label',
      );
      assert.equal(label.childNodes[0].textContent, 'mockLabel');
    });

    it('should render its first child as a child of the send-v2__form-field', function () {
      const { container } = renderRow({}, oneChild);
      const field = container.querySelector(
        '.send-v2__form-row > .send-v2__form-field',
      );
      assert.equal(field.children[0].textContent, 'Mock Form Field');
    });

    it('should not render a SendRowErrorMessage if showError is false', function () {
      const { container } = renderRow({}, oneChild);
      assert.equal(container.querySelectorAll('.send-v2__error').length, 0);
    });

    it('should render a SendRowErrorMessage with and errorType props if showError is true', function () {
      const { container } = renderRow({ showError: true }, oneChild);
      const errors = container.querySelectorAll('.send-v2__error');
      assert.equal(errors.length, 1);

      const label = container.querySelector(
        '.send-v2__form-row > .send-v2__form-label',
      );
      const expectedSendRowErrorMessage = label.children[0];
      assert.equal(expectedSendRowErrorMessage, errors[0]);
      // The message is the one stored for the given errorType.
      assert.equal(expectedSendRowErrorMessage.textContent, 'mockErrorMessage');
    });

    it('should render its second child as a child of the send-v2__form-field, if it has two children', function () {
      const { container } = renderRow({}, twoChildren);
      const field = container.querySelector(
        '.send-v2__form-row > .send-v2__form-field',
      );
      assert.equal(field.children[0].textContent, 'Mock Form Field');
    });

    it('should render its first child as the last child of the send-v2__form-label, if it has two children', function () {
      const { container } = renderRow({}, twoChildren);
      const label = container.querySelector(
        '.send-v2__form-row > .send-v2__form-label',
      );
      assert.equal(
        label.lastElementChild.textContent,
        'Mock Custom Label Content',
      );
    });
  });
});
