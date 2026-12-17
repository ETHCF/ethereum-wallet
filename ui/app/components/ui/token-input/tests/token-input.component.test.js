import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import TokenInput from '../token-input.component';

describe('TokenInput Component', function () {
  const token = {
    address: '0x1',
    decimals: 4,
    symbol: 'ABC',
  };

  const inputOf = (container) => container.querySelector('.unit-input__input');

  describe('rendering', function () {
    it('should render the token symbol and no conversion', function () {
      const { container } = render(<TokenInput token={token} />);

      assert.equal(
        container.querySelector('.unit-input__suffix').textContent,
        'ABC',
      );
      assert.equal(
        container.querySelectorAll('.currency-input__conversion-component')
          .length,
        0,
      );
    });

    it('should render a hex token value as a decimal amount', function () {
      const { container } = render(<TokenInput value="2710" token={token} />);

      assert.equal(inputOf(container).value, '1');
    });
  });

  describe('handling actions', function () {
    const handleChangeSpy = sinon.spy();

    afterEach(function () {
      handleChangeSpy.resetHistory();
    });

    it('should call onChange on input changes with the hex value', function () {
      const { container } = render(
        <TokenInput onChange={handleChangeSpy} token={token} />,
      );

      const input = inputOf(container);
      assert.equal(input.value, '0');

      fireEvent.change(input, { target: { value: '1' } });
      assert.ok(handleChangeSpy.calledOnceWith('2710'));
      assert.equal(input.value, '1');
    });

    it('should show a new decimal value when props.value changes', function () {
      const { container, rerender } = render(
        <TokenInput onChange={handleChangeSpy} token={token} />,
      );

      assert.equal(inputOf(container).value, '0');

      rerender(
        <TokenInput onChange={handleChangeSpy} token={token} value="2710" />,
      );
      assert.equal(inputOf(container).value, '1');
      assert.equal(handleChangeSpy.callCount, 0);
    });
  });
});
