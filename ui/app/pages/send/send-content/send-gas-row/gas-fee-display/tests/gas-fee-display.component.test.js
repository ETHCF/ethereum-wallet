import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../../test/lib/render-helpers';
import GasFeeDisplay from '../gas-fee-display.component';

describe('GasFeeDisplay Component', function () {
  describe('render', function () {
    let onReset;
    let result;

    beforeEach(function () {
      onReset = sinon.spy();
      result = renderWithProvider(
        // 0.0001 ETH
        <GasFeeDisplay gasTotal="0x5af3107a4000" onReset={onReset} />,
        configureMockStore([thunk])({
          ecfWallet: { network: '1', provider: { type: 'mainnet' } },
        }),
        { t: (str) => `${str}_t` },
      );
    });

    it('should render the CurrencyDisplay with the gas total', function () {
      const display = result.container.querySelector(
        '.currency-display .currency-display-component',
      );
      assert.equal(display.textContent, '0.0001ETH');
    });

    it('should render the reset button with the correct props', function () {
      const button = result.getByText('reset_t');
      assert.equal(button.tagName, 'BUTTON');
      assert.equal(button.className, 'gas-fee-reset');
      assert.equal(onReset.callCount, 0);
      fireEvent.click(button);
      assert.equal(onReset.callCount, 1);
    });
  });
});
