import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import CurrencyInput from '../currency-input.component';

describe('CurrencyInput Component', function () {
  const suffixes = (container) =>
    container.querySelectorAll('.unit-input__suffix');
  const input = (container) => container.querySelector('.unit-input__input');

  describe('rendering', function () {
    it('should render properly without a nativeCurrency', function () {
      const { container } = render(<CurrencyInput />);

      assert.equal(container.querySelectorAll('.unit-input').length, 1);
      assert.equal(suffixes(container).length, 1);
      assert.equal(suffixes(container)[0].textContent, 'ETH');
    });

    it('should render properly with a nativeCurrency suffix', function () {
      const { container } = render(<CurrencyInput nativeCurrency="TESTETH" />);

      assert.equal(suffixes(container).length, 1);
      assert.equal(suffixes(container)[0].textContent, 'TESTETH');
    });

    it('should render properly with an ETH value', function () {
      const { container } = render(
        <CurrencyInput value="de0b6b3a7640000" nativeCurrency="ETH" />,
      );

      assert.equal(suffixes(container).length, 1);
      assert.equal(suffixes(container)[0].textContent, 'ETH');
      assert.equal(input(container).value, '1');
    });

    it('should round the displayed value to 6 decimals', function () {
      const { container } = render(
        <CurrencyInput value="f602f2234d0ea" nativeCurrency="ETH" />,
      );

      assert.equal(input(container).value, '0.004328');
    });
  });

  describe('handling actions', function () {
    const handleChangeSpy = sinon.spy();

    afterEach(function () {
      handleChangeSpy.resetHistory();
    });

    it('should call onChange on input changes with the hex value for ETH', function () {
      const { container } = render(
        <CurrencyInput onChange={handleChangeSpy} nativeCurrency="ETH" />,
      );

      assert.equal(handleChangeSpy.callCount, 0);
      assert.equal(input(container).value, '0');

      fireEvent.change(input(container), { target: { value: '1' } });
      assert.equal(handleChangeSpy.callCount, 1);
      assert.ok(handleChangeSpy.calledWith('de0b6b3a7640000'));
      assert.equal(input(container).value, '1');
    });

    it('should change the state and pass in a new decimalValue when props.value changes', function () {
      const { container, rerender } = render(
        <CurrencyInput onChange={handleChangeSpy} nativeCurrency="ETH" />,
      );

      assert.equal(input(container).value, '0');

      rerender(
        <CurrencyInput
          onChange={handleChangeSpy}
          nativeCurrency="ETH"
          value="1bc16d674ec80000"
        />,
      );
      assert.equal(input(container).value, '2');
      assert.equal(handleChangeSpy.callCount, 0);
    });
  });
});
