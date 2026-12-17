import { act } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import SendAmountRow from '../send-amount-row.component';

const FROM = '0x1234567890123456789012345678901234567890';

const store = configureMockStore([thunk])({
  ecfWallet: {
    network: '1',
    provider: { type: 'mainnet' },
    accounts: { [FROM]: { address: FROM, balance: '0x0' } },
    cachedBalances: {},
    send: {
      from: FROM,
      gasLimit: '0x5208',
      gasPrice: '0x1',
      maxModeOn: false,
      token: { address: 'mockTokenAddress' },
      tokenBalance: '0x0',
    },
  },
  gas: { basicEstimateIsLoading: false },
  // An amount error the row shows only when it is in error.
  send: { errors: { amount: 'insufficientFunds' } },
});

// Typed amounts reach the row converted to hex by TokenInput. These tests
// check what the row does with a given amount, so they call the handler the
// field's onChange calls, through a ref to the row.
function renderSendAmountRow(props = {}) {
  const propsMethodSpies = {
    setMaxModeTo: sinon.spy(),
    updateGasFeeError: sinon.spy(),
    updateSendAmount: sinon.spy(),
    updateSendAmountError: sinon.spy(),
  };
  const ref = React.createRef();
  const result = renderWithProvider(
    <SendAmountRow
      ref={ref}
      amount="0xa"
      balance="mockBalance"
      gasTotal="mockGasTotal"
      inError={false}
      primaryCurrency="mockPrimaryCurrency"
      sendToken={{ address: 'mockTokenAddress' }}
      tokenBalance="mockTokenBalance"
      updateGas={() => undefined}
      {...propsMethodSpies}
      {...props}
    />,
    store,
    { t: (str) => `${str}_t` },
  );
  const enterAmount = (amount) => act(() => ref.current.handleChange(amount));

  return { ...result, instance: ref.current, propsMethodSpies, enterAmount };
}

describe('SendAmountRow Component', function () {
  afterEach(function () {
    sinon.restore();
  });

  describe('validateAmount', function () {
    it('should call updateSendAmountError with the correct params', function () {
      const {
        enterAmount,
        propsMethodSpies: { updateSendAmountError },
      } = renderSendAmountRow();

      assert.equal(updateSendAmountError.callCount, 0);

      enterAmount('someAmount');

      assert.ok(
        updateSendAmountError.calledOnceWithExactly({
          amount: 'someAmount',
          balance: 'mockBalance',
          gasTotal: 'mockGasTotal',
          primaryCurrency: 'mockPrimaryCurrency',
          sendToken: { address: 'mockTokenAddress' },
          tokenBalance: 'mockTokenBalance',
        }),
      );
    });

    it('should call updateGasFeeError if sendToken is truthy', function () {
      const {
        enterAmount,
        propsMethodSpies: { updateGasFeeError },
      } = renderSendAmountRow();

      assert.equal(updateGasFeeError.callCount, 0);

      enterAmount('someAmount');

      assert.ok(
        updateGasFeeError.calledOnceWithExactly({
          balance: 'mockBalance',
          gasTotal: 'mockGasTotal',
          primaryCurrency: 'mockPrimaryCurrency',
          sendToken: { address: 'mockTokenAddress' },
          tokenBalance: 'mockTokenBalance',
        }),
      );
    });

    it('should call not updateGasFeeError if sendToken is falsey', function () {
      const {
        enterAmount,
        propsMethodSpies: { updateGasFeeError },
      } = renderSendAmountRow({ sendToken: null });

      enterAmount('someAmount');

      assert.equal(updateGasFeeError.callCount, 0);
    });
  });

  describe('updateAmount', function () {
    it('should call setMaxModeTo', function () {
      const {
        enterAmount,
        propsMethodSpies: { setMaxModeTo },
      } = renderSendAmountRow();

      assert.equal(setMaxModeTo.callCount, 0);

      enterAmount('someAmount');

      assert.ok(setMaxModeTo.calledOnceWithExactly(false));
    });

    it('should call updateSendAmount', function () {
      const {
        enterAmount,
        propsMethodSpies: { updateSendAmount },
      } = renderSendAmountRow();

      assert.equal(updateSendAmount.callCount, 0);

      enterAmount('someAmount');

      assert.ok(updateSendAmount.calledOnceWithExactly('someAmount'));
    });
  });

  describe('render', function () {
    it('should render the amount row, labelled and without an error', function () {
      const { container } = renderSendAmountRow();

      const label = container.querySelector('.send-v2__form-label');
      assert.ok(label.textContent.startsWith('amount_t:'));
      // Only the amount row puts its error beside the field.
      assert.ok(container.querySelector('.send-v2__form-field-container'));
      assert.equal(container.querySelector('.send-v2__error'), null);
    });

    it('should render the max button and the token input with the amount', function () {
      const { container, instance, enterAmount } = renderSendAmountRow();
      const updateGas = sinon.spy(instance, 'updateGas');
      const updateAmount = sinon.spy(instance, 'updateAmount');
      const validateAmount = sinon.spy(instance, 'validateAmount');

      const label = container.querySelector('.send-v2__form-label');
      assert.ok(label.querySelector('.send-v2__amount-max'));
      const field = container.querySelector('.send-v2__form-field');
      assert.equal(field.querySelector('input').value, '10');
      assert.equal(field.querySelector('.unit-input--error'), null);

      enterAmount('mockNewAmount');

      assert.ok(updateGas.calledOnceWithExactly('mockNewAmount'));
      assert.ok(updateAmount.calledOnceWithExactly('mockNewAmount'));
      assert.ok(validateAmount.calledOnceWithExactly('mockNewAmount'));
    });
  });
});
