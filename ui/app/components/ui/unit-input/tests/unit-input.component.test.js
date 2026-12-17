import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import UnitInput from '../unit-input.component';

describe('UnitInput Component', function () {
  describe('rendering', function () {
    it('should render properly without a suffix', function () {
      const { container } = render(<UnitInput />);

      assert.ok(container.querySelector('.unit-input'));
      assert.equal(container.querySelectorAll('.unit-input__suffix').length, 0);
    });

    it('should render properly with a suffix', function () {
      const { container } = render(<UnitInput suffix="ETH" />);

      const suffixes = container.querySelectorAll('.unit-input__suffix');
      assert.equal(suffixes.length, 1);
      assert.equal(suffixes[0].textContent, 'ETH');
    });

    it('should render properly with a child component', function () {
      const { container } = render(
        <UnitInput>
          <div className="testing">TESTCOMPONENT</div>
        </UnitInput>,
      );

      const children = container.querySelectorAll('.testing');
      assert.equal(children.length, 1);
      assert.equal(children[0].textContent, 'TESTCOMPONENT');
    });

    it('should render with an error class when props.error === true', function () {
      const { container } = render(<UnitInput error />);

      assert.equal(container.querySelectorAll('.unit-input--error').length, 1);
    });
  });

  describe('handling actions', function () {
    const handleChangeSpy = sinon.spy();

    afterEach(function () {
      handleChangeSpy.resetHistory();
    });

    it('should focus the input on component click', function () {
      const { container } = render(<UnitInput />);

      const input = container.querySelector('input');
      assert.notEqual(document.activeElement, input);
      fireEvent.click(container.querySelector('.unit-input'));
      assert.equal(document.activeElement, input);
    });

    it('should call onChange on input changes with the value', function () {
      const { container } = render(<UnitInput onChange={handleChangeSpy} />);

      assert.equal(handleChangeSpy.callCount, 0);
      const input = container.querySelector('input');
      fireEvent.change(input, { target: { value: '123' } });
      assert.equal(handleChangeSpy.callCount, 1);
      assert.ok(handleChangeSpy.calledWith('123'));
      assert.equal(input.value, '123');
    });

    it('should set the component state value with props.value', function () {
      const { container } = render(<UnitInput value={123} />);

      assert.equal(container.querySelector('input').value, '123');
    });

    it('should update the component state value with props.value', function () {
      const { container, rerender } = render(
        <UnitInput onChange={handleChangeSpy} />,
      );

      assert.equal(handleChangeSpy.callCount, 0);
      const input = container.querySelector('input');
      fireEvent.change(input, { target: { value: '123' } });
      assert.equal(input.value, '123');
      assert.equal(handleChangeSpy.callCount, 1);
      assert.ok(handleChangeSpy.calledWith('123'));
      rerender(<UnitInput onChange={handleChangeSpy} value={456} />);
      assert.equal(input.value, '456');
      assert.equal(handleChangeSpy.callCount, 1);
    });
  });
});
