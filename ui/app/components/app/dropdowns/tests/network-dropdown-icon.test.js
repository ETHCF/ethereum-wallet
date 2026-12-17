import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

import NetworkDropdownIcon from '../components/network-dropdown-icon';

describe('Network Dropdown Icon', function () {
  it('adds style props based on props', function () {
    const { container } = render(
      <NetworkDropdownIcon
        backgroundColor="red"
        isSelected={false}
        innerBorder="none"
        diameter="12"
      />,
    );
    const { style } = container.querySelector('.menu-icon-circle > div');
    assert.equal(style.background, 'red');
    // jsdom expands the `border: none` shorthand into its longhands.
    assert.equal(style.borderStyle, 'none');
    assert.equal(style.height, '12px');
    assert.equal(style.width, '12px');
  });
});
