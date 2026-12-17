import assert from 'assert';
import React from 'react';

import { renderWithProvider } from '../../../../../../../../test/lib/render-helpers';
import SendRowErrorMessage from '../send-row-error-message.component';

describe('SendRowErrorMessage Component', function () {
  const render = (errors) =>
    renderWithProvider(
      <SendRowErrorMessage errors={errors} errorType="error3" />,
      undefined,
      { t: (str) => `${str}_t` },
    );

  describe('render', function () {
    it('should render null if the passed errors do not contain an error of errorType', function () {
      const { container } = render({ error1: 'abc', error2: 'def' });
      assert.equal(container.querySelectorAll('.send-v2__error').length, 0);
      assert.equal(container.innerHTML, '');
    });

    it('should render an error message if the passed errors contain an error of errorType', function () {
      const { container } = render({
        error1: 'abc',
        error2: 'def',
        error3: 'xyz',
      });
      const errors = container.querySelectorAll('.send-v2__error');
      assert.equal(errors.length, 1);
      assert.equal(errors[0].textContent, 'xyz_t');
    });
  });
});
