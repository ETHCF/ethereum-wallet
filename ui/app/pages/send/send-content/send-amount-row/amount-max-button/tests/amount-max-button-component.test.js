import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../../test/lib/render-helpers';
import AmountMaxButton from '../amount-max-button.component';

describe('AmountMaxButton Component', function () {
  let container;

  const propsMethodSpies = {
    setAmountToMax: sinon.spy(),
    setMaxModeTo: sinon.spy(),
  };

  before(function () {
    sinon.spy(AmountMaxButton.prototype, 'setMaxAmount');
  });

  beforeEach(function () {
    ({ container } = renderWithProvider(
      <AmountMaxButton
        balance="mockBalance"
        gasTotal="mockGasTotal"
        maxModeOn={false}
        sendToken={{ address: 'mockTokenAddress' }}
        setAmountToMax={propsMethodSpies.setAmountToMax}
        setMaxModeTo={propsMethodSpies.setMaxModeTo}
        tokenBalance="mockTokenBalance"
      />,
      undefined,
      { t: (str) => `${str}_t` },
    ));
  });

  afterEach(function () {
    propsMethodSpies.setAmountToMax.resetHistory();
    propsMethodSpies.setMaxModeTo.resetHistory();
    AmountMaxButton.prototype.setMaxAmount.resetHistory();
  });

  after(function () {
    sinon.restore();
  });

  describe('setMaxAmount', function () {
    it('should call setAmountToMax with the correct params', function () {
      assert.equal(propsMethodSpies.setAmountToMax.callCount, 0);
      fireEvent.click(container.querySelector('.send-v2__amount-max'));
      assert.equal(propsMethodSpies.setAmountToMax.callCount, 1);
      assert.deepEqual(propsMethodSpies.setAmountToMax.getCall(0).args, [
        {
          balance: 'mockBalance',
          gasTotal: 'mockGasTotal',
          sendToken: { address: 'mockTokenAddress' },
          tokenBalance: 'mockTokenBalance',
        },
      ]);
    });
  });

  describe('render', function () {
    it('should call setMaxModeTo and setMaxAmount when the checkbox is checked', function () {
      assert.equal(AmountMaxButton.prototype.setMaxAmount.callCount, 0);
      assert.equal(propsMethodSpies.setMaxModeTo.callCount, 0);
      fireEvent.click(container.querySelector('.send-v2__amount-max'));
      assert.equal(AmountMaxButton.prototype.setMaxAmount.callCount, 1);
      assert.equal(propsMethodSpies.setMaxModeTo.callCount, 1);
      assert.deepEqual(propsMethodSpies.setMaxModeTo.getCall(0).args, [true]);
    });
  });
});
