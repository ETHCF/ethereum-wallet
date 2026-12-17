import assert from 'assert';
import React from 'react';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import RequestSite, { displayOrigin } from '../request-site.component';

describe('RequestSite', function () {
  const render = (component) =>
    renderWithProvider(component, undefined, {
      t: (str) => str,
      pathname: '/',
    });

  it("shows an https site's host", function () {
    const { container } = render(
      <RequestSite origin="https://app.example.com:8443" />,
    );
    assert.equal(
      container.querySelector('.request-site__value').textContent,
      'app.example.com:8443',
    );
  });

  it('shows the whole origin when it is not https', function () {
    assert.equal(displayOrigin('http://example.com'), 'http://example.com');
    assert.equal(
      displayOrigin('chrome-extension://abcdef'),
      'chrome-extension://abcdef',
    );
    assert.equal(displayOrigin('not a url'), 'not a url');
  });

  it("shows nothing for the wallet's own requests", function () {
    assert.equal(
      render(<RequestSite origin="ecf-wallet" />).queryByTestId('request-site'),
      null,
    );
    assert.equal(render(<RequestSite />).queryByTestId('request-site'), null);
  });
});
