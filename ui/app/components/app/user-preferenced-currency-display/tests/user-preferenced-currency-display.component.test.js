import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import UserPreferencedCurrencyDisplay from '../user-preferenced-currency-display.component';

describe('UserPreferencedCurrencyDisplay Component', function () {
  describe('rendering', function () {
    it('should pass all props to the CurrencyDisplay child component', function () {
      const store = configureMockStore()({
        ecfWallet: {
          network: '1',
          provider: { type: 'mainnet', ticker: 'ETH' },
        },
      });
      const { getByTestId } = renderWithProvider(
        <UserPreferencedCurrencyDisplay
          data-testid="currency-display"
          className="test-class"
          style={{ color: 'red' }}
          prefix="-"
          displayValue="1"
        />,
        store,
      );

      const display = getByTestId('currency-display');
      assert(display.classList.contains('currency-display-component'));
      assert(display.classList.contains('test-class'));
      assert.equal(display.style.color, 'red');
      assert.equal(display.getAttribute('title'), '-1 ETH');
      assert.equal(
        display.querySelector('.currency-display-component__text').textContent,
        '-1',
      );
      assert.equal(
        display.querySelector('.currency-display-component__suffix')
          .textContent,
        'ETH',
      );
    });
  });
});
