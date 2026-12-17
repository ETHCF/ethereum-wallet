import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

import Alert from '..';

describe('Alert', function () {
  const errorMessage = 'Error Message';

  it('renders nothing when not visible', function () {
    const { container } = render(<Alert visible={false} />);
    assert.equal(container.querySelectorAll('.global-alert').length, 0);
  });

  it('renders the message once it becomes visible', function () {
    const { container, rerender } = render(<Alert visible={false} />);
    rerender(<Alert visible msg={errorMessage} />);

    const alert = container.querySelectorAll('.global-alert');
    assert.equal(alert.length, 1);
    assert.ok(alert[0].classList.contains('visible'));
    assert.equal(container.querySelector('.msg').textContent, errorMessage);
  });

  it('animates out, clearing the message, once it stops being visible', function () {
    const { container, rerender } = render(<Alert visible={false} />);
    rerender(<Alert visible msg={errorMessage} />);
    rerender(<Alert visible={false} />);

    const alert = container.querySelector('.global-alert');
    assert.ok(alert.classList.contains('hidden'));
    assert.equal(container.querySelector('.msg').textContent, '');
  });
});
