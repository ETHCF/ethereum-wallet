import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

import HexToDecimal from '../hex-to-decimal.component';

describe('HexToDecimal Component', function () {
  it('should render a prefixed hex as a decimal with a className', function () {
    const { container } = render(
      <HexToDecimal value="0x3039" className="hex-to-decimal" />,
    );

    const element = container.firstChild;
    assert.ok(element.classList.contains('hex-to-decimal'));
    assert.equal(element.textContent, '12345');
  });

  it('should render an unprefixed hex as a decimal with a className', function () {
    const { container } = render(
      <HexToDecimal value="1A85" className="hex-to-decimal" />,
    );

    const element = container.firstChild;
    assert.ok(element.classList.contains('hex-to-decimal'));
    assert.equal(element.textContent, '6789');
  });
});
