import { render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

import Identicon from '../identicon.component';

describe('Identicon', function () {
  it('renders default eth_logo identicon with no props', function () {
    const { container } = render(<Identicon />);

    assert.equal(
      container.querySelector('img.identicon__eth-logo').getAttribute('src'),
      './images/eth_logo.svg',
    );
  });

  it('renders custom image and add className props', function () {
    const { container } = render(
      <Identicon className="test-image" image="test-image" />,
    );

    const image = container.querySelector('img.test-image');
    assert.equal(image.getAttribute('class'), 'identicon test-image');
    assert.equal(image.getAttribute('src'), 'test-image');
  });

  it('renders a monochrome identicon with address prop', function () {
    const { container } = render(
      <Identicon className="test-address" address="0xTest" />,
    );

    assert.equal(
      container.querySelector('svg.test-address').getAttribute('class'),
      'identicon test-address',
    );
  });
});
