import { fireEvent, screen } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import SendGasRow from '../send-gas-row.component';

const store = configureMockStore()({
  ecfWallet: {
    network: '1',
    provider: { type: 'mainnet', ticker: 'ETH' },
    nativeCurrency: 'ETH',
    currentCurrency: 'usd',
    conversionRate: 1000,
    preferences: { useNativeCurrencyAsPrimaryCurrency: true },
  },
  send: { errors: { gasFee: 'insufficientFundsForGas' } },
});

describe('SendGasRow Component', function () {
  let propsMethodSpies;

  const render = (props) =>
    renderWithProvider(
      <SendGasRow
        convertedCurrency="mockConvertedCurrency"
        gasFeeError
        gasLoadingError={false}
        gasTotal="0x5208"
        gasButtonGroupShown={false}
        showCustomizeGasModal={propsMethodSpies.showCustomizeGasModal}
        resetGasButtons={propsMethodSpies.resetGasButtons}
        gasPriceButtonGroupProps={{
          gasButtonInfo: [
            {
              gasEstimateType: 'SLOW',
              feeInPrimaryCurrency: '0.1 ETH',
              priceInHexWei: '0x1',
            },
            {
              gasEstimateType: 'FAST',
              feeInPrimaryCurrency: '0.3 ETH',
              priceInHexWei: '0x3',
            },
          ],
          handleGasPriceSelection: propsMethodSpies.handleGasPriceSelection,
        }}
        isMainnet
        {...props}
      />,
      store,
      { t: (str) => `${str}_t` },
    );

  beforeEach(function () {
    propsMethodSpies = {
      showCustomizeGasModal: sinon.spy(),
      resetGasButtons: sinon.spy(),
      handleGasPriceSelection: sinon.spy(),
    };
  });

  describe('render', function () {
    it('should label the row and show the gas fee error', function () {
      const { container } = render();
      const label = container.querySelector('.send-v2__form-label');

      assert.ok(label.textContent.startsWith('transactionFee_t:'));
      assert.equal(
        label.querySelector('.send-v2__error').textContent,
        'insufficientFundsForGas_t',
      );
    });

    it('should render the GasFeeDisplay', function () {
      const { container } = render();
      const display = container.querySelector('.send-v2__gas-fee-display');

      // The gas total, 21000 wei, rather than a loading or error message.
      assert.equal(
        display.querySelector('.currency-display').textContent,
        '0.000000000000021ETH',
      );
      assert.equal(propsMethodSpies.resetGasButtons.callCount, 0);
      fireEvent.click(screen.getByText('reset_t'));
      assert.equal(propsMethodSpies.resetGasButtons.callCount, 1);
    });

    it('should render the GasPriceButtonGroup if gasButtonGroupShown is true', function () {
      const { container } = render({ gasButtonGroupShown: true });

      assert.equal(container.querySelector('.send-v2__gas-fee-display'), null);
      const group = container.querySelector('.gas-price-button-group--small');
      assert.ok(group);
      assert.equal(group.querySelector('.button-check-wrapper'), null);
      const buttons = group.querySelectorAll('button');
      assert.deepEqual(
        [...buttons].map((button) => button.textContent),
        ['slow_t0.1 ETH', 'fast_t0.3 ETH'],
      );
      fireEvent.click(buttons[1]);
      assert.ok(
        propsMethodSpies.handleGasPriceSelection.calledOnceWithExactly('0x3'),
      );
    });

    it('should render an advanced options button if gasButtonGroupShown is true', function () {
      render({ gasButtonGroupShown: true });
      const advancedOptionsButton = screen.getByText('advancedOptions_t');

      assert.ok(
        advancedOptionsButton.classList.contains('advanced-gas-options-btn'),
      );
      assert.equal(propsMethodSpies.showCustomizeGasModal.callCount, 0);
      fireEvent.click(advancedOptionsButton);
      assert.equal(propsMethodSpies.showCustomizeGasModal.callCount, 1);
    });
  });
});
