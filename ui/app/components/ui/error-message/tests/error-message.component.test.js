import assert from 'assert';
import React from 'react';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import ErrorMessage from '../error-message.component';

describe('ErrorMessage Component', function () {
  const t = (key) => `translate ${key}`;

  it('should render a message from props.errorMessage', function () {
    const { container } = renderWithProvider(
      <ErrorMessage errorMessage="This is an error." />,
      undefined,
      { t },
    );

    assert.equal(container.querySelectorAll('.error-message').length, 1);
    assert.equal(container.querySelectorAll('.error-message__icon').length, 1);
    assert.equal(
      container.querySelector('.error-message__text').textContent,
      'ALERT: This is an error.',
    );
  });

  it('should render a message translated from props.errorKey', function () {
    const { container } = renderWithProvider(
      <ErrorMessage errorKey="testKey" />,
      undefined,
      { t },
    );

    assert.equal(container.querySelectorAll('.error-message').length, 1);
    assert.equal(container.querySelectorAll('.error-message__icon').length, 1);
    assert.equal(
      container.querySelector('.error-message__text').textContent,
      'ALERT: translate testKey',
    );
  });
});
