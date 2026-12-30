import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import AdvancedGasInputs from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Advanced Gas Inputs', function () {
  let props, clock;

  const renderInputs = (extraProps = {}) =>
    renderWithProvider(
      <AdvancedGasInputs.WrappedComponent {...props} {...extraProps} />,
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

  it('steps a typed value up and down by one', function () {
    const { container } = renderInputs();
    const [price, limit] = container.querySelectorAll('input');
    const up = container.querySelectorAll('.fa-angle-up');
    const down = container.querySelectorAll('.fa-angle-down');

    fireEvent.change(price, { target: { value: '20' } });
    fireEvent.click(up[0]);
    assert.equal(price.value, '21');
    fireEvent.change(limit, { target: { value: '21000' } });
    fireEvent.click(up[1]);
    fireEvent.click(down[1]);
    fireEvent.click(down[1]);
    assert.equal(limit.value, '20999');

    clock.tick(500);
    assert.deepEqual(props.updateCustomGasPrice.args, [[21]]);
    assert.deepEqual(props.updateCustomGasLimit.args, [[20999]]);
  });

  it('reports an edit at once, and drops it when unmounted', function () {
    const onEditStart = sinon.spy();
    const { container, unmount } = renderInputs({ onEditStart });

    fireEvent.change(container.querySelectorAll('input')[0], {
      target: { value: '1' },
    });
    fireEvent.change(container.querySelectorAll('input')[1], {
      target: { value: '21000' },
    });
    assert.deepEqual(onEditStart.args, [['gasPrice'], ['gasLimit']]);

    unmount();
    clock.tick(500);
    assert.equal(props.updateCustomGasPrice.callCount, 0);
    assert.equal(props.updateCustomGasLimit.callCount, 0);
  });

  it('updates with prefixed hex, which the background requires', function () {
    const { container } = renderWithProvider(
      <AdvancedGasInputs
        {...props}
        customGasPrice="0x0"
        customGasLimit="0x0"
      />,
      configureMockStore()({}),
      { t: (str) => str },
    );

    fireEvent.change(container.querySelectorAll('input')[0], {
      target: { value: '1' },
    });
    fireEvent.change(container.querySelectorAll('input')[1], {
      target: { value: '21000' },
    });
    clock.tick(500);
    assert.deepEqual(props.updateCustomGasPrice.args, [['0x3b9aca00']]);
    assert.deepEqual(props.updateCustomGasLimit.args, [['0x5208']]);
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
