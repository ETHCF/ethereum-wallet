import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import TextField from '../text-field.component';

describe('TextField', function () {
  it('labels the input and passes input props through', function () {
    const onChange = sinon.spy();
    const { getByLabelText } = render(
      <TextField
        id="password"
        label="Password"
        type="password"
        value=""
        onChange={onChange}
        autoComplete="current-password"
      />,
    );
    const input = getByLabelText('Password');
    assert.equal(input.tagName, 'INPUT');
    assert.equal(input.id, 'password');
    assert.equal(input.getAttribute('type'), 'password');
    assert.equal(input.getAttribute('autocomplete'), 'current-password');
    fireEvent.change(input, { target: { value: 'secret' } });
    assert.ok(onChange.calledOnce);
  });

  it('shows the error under the input and links it for screen readers', function () {
    const { container, getByRole } = render(
      <TextField id="amount" error="Too low" />,
    );
    const input = getByRole('textbox');
    assert.equal(
      container.querySelector('.text-field__helper-text').textContent,
      'Too low',
    );
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(input.getAttribute('aria-describedby'), 'amount-helper-text');
    assert.equal(
      document.getElementById('amount-helper-text').textContent,
      'Too low',
    );
    assert.ok(
      container
        .querySelector('.text-field')
        .classList.contains('text-field--error'),
    );
  });

  it('raises the material label when the field is focused or filled', function () {
    const props = {
      id: 'password',
      label: 'Password',
      theme: 'material',
      onChange: () => undefined,
    };
    const { container, getByLabelText, rerender } = render(
      <TextField {...props} value="" />,
    );
    const raised = () =>
      container
        .querySelector('label')
        .classList.contains('text-field__label--raised');
    assert.equal(raised(), false);
    fireEvent.focus(getByLabelText('Password'));
    assert.equal(raised(), true);
    fireEvent.blur(getByLabelText('Password'));
    assert.equal(raised(), false);
    rerender(<TextField {...props} value="secret" />);
    assert.equal(raised(), true);
  });

  it('renders the start adornment before the input', function () {
    const { container } = render(
      <TextField startAdornment={<img alt="search" />} />,
    );
    const root = container.querySelector('.text-field__input-root');
    assert.equal(root.children[0].querySelectorAll('img').length, 1);
    assert.equal(root.children[1].tagName, 'INPUT');
  });
});
