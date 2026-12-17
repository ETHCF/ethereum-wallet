import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

import MetaFoxLogo from '..';

describe('MetaFoxLogo', function () {
  const icon = (container) =>
    container.querySelector('img.app-header__metafox-logo--icon');

  it('sets icon height and width to 42 by default', function () {
    const { container } = render(<MetaFoxLogo />);

    assert.equal(icon(container).getAttribute('width'), '42');
    assert.equal(icon(container).getAttribute('height'), '42');
  });

  it('does not set icon height and width when unsetIconHeight is true', function () {
    const { container } = render(<MetaFoxLogo unsetIconHeight />);

    assert.equal(icon(container).getAttribute('width'), null);
    assert.equal(icon(container).getAttribute('height'), null);
  });
});
