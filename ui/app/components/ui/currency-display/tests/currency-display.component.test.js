import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import CurrencyDisplay from '../currency-display.component';

describe('CurrencyDisplay Component', function () {
  const store = configureMockStore()({
    ecfWallet: { provider: { type: 'mainnet', ticker: 'ETH' } },
  });

  it('should render text with a className', function () {
    const { container } = renderWithProvider(
      <CurrencyDisplay
        displayValue="$123.45"
        className="currency-display"
        hideLabel
      />,
      store,
    );

    assert.ok(container.firstChild.classList.contains('currency-display'));
    assert.equal(container.textContent, '$123.45');
  });

  it('should render text with a prefix', function () {
    const { container } = renderWithProvider(
      <CurrencyDisplay
        displayValue="$123.45"
        className="currency-display"
        prefix="-"
        hideLabel
      />,
      store,
    );

    assert.ok(container.firstChild.classList.contains('currency-display'));
    assert.equal(container.textContent, '-$123.45');
  });
});
