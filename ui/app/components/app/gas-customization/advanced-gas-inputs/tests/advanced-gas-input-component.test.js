import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import AdvancedTabContent from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Advanced Gas Inputs', function () {
  let props, clock;

  const renderInputs = (extraProps = {}) =>
    renderWithProvider(
      <AdvancedTabContent.WrappedComponent {...props} {...extraProps} />,
      undefined,
      { t: (str) => str },
    );

  beforeEach(function () {
    clock = sinon.useFakeTimers();
    props = {
      updateCustomGasPrice: sinon.spy(),
      updateCustomGasLimit: sinon.spy(),
      showGasPriceInfoModal: sinon.spy(),
      showGasLimitInfoModal: sinon.spy(),
      customGasPrice: 0,
      customGasLimit: 0,
      insufficientBalance: false,
      customPriceIsSafe: true,
      isSpeedUp: false,
    };
  });

  afterEach(function () {
    clock.restore();
  });

  it('wont update gasPrice in props before debounce', function () {
    const { container } = renderInputs();

    fireEvent.change(container.querySelectorAll('input')[0], {
      target: { value: '1' },
    });
    clock.tick(499);

    assert.equal(props.updateCustomGasPrice.callCount, 0);
  });

  it('simulates onChange on gas price after debounce', function () {
    const { container } = renderInputs();

    fireEvent.change(container.querySelectorAll('input')[0], {
      target: { value: '1' },
    });
    clock.tick(500);

    assert.equal(props.updateCustomGasPrice.calledOnce, true);
    assert.equal(props.updateCustomGasPrice.calledWith(1), true);
  });

  it('wont update gasLimit in props before debounce', function () {
    const { container } = renderInputs();

    fireEvent.change(container.querySelectorAll('input')[1], {
      target: { value: '21000' },
    });
    clock.tick(499);

    assert.equal(props.updateCustomGasLimit.callCount, 0);
  });

  it('simulates onChange on gas limit after debounce', function () {
    const { container } = renderInputs();

    fireEvent.change(container.querySelectorAll('input')[1], {
      target: { value: '21000' },
    });
    clock.tick(500);

    assert.equal(props.updateCustomGasLimit.calledOnce, true);
    assert.equal(props.updateCustomGasLimit.calledWith(21000), true);
  });

  it('errors when insufficientBalance under gas price and gas limit', function () {
    const { container } = renderInputs({ insufficientBalance: true });
    const renderError = container.querySelectorAll(
      '.advanced-gas-inputs__gas-edit-row__error-text',
    );
    assert.equal(renderError.length, 2);

    assert.equal(renderError[0].textContent, 'insufficientBalance');
    assert.equal(renderError[1].textContent, 'insufficientBalance');
  });

  it('errors zero gas price / speed up', function () {
    const { container } = renderInputs({ isSpeedUp: true });

    const renderError = container.querySelectorAll(
      '.advanced-gas-inputs__gas-edit-row__error-text',
    );
    assert.equal(renderError.length, 2);

    assert.equal(renderError[0].textContent, 'zeroGasPriceOnSpeedUpError');
    assert.equal(renderError[1].textContent, 'gasLimitTooLow');
  });

  it('warns when custom gas price is too low', function () {
    const { container } = renderInputs({ customPriceIsSafe: false });

    const renderWarning = container.querySelectorAll(
      '.advanced-gas-inputs__gas-edit-row__warning-text',
    );
    assert.equal(renderWarning.length, 1);

    assert.equal(renderWarning[0].textContent, 'gasPriceExtremelyLow');
  });
});
