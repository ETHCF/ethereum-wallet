import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import ButtonGroup from '../button-group.component';

describe('ButtonGroup Component', function () {
  let onClick;

  const buttonGroup = (props = {}) => (
    <ButtonGroup
      defaultActiveButtonIndex={1}
      disabled={false}
      className="someClassName"
      style={{ color: 'red' }}
      {...props}
    >
      {[
        <button onClick={onClick} key="a">
          <div className="mockClass" />
        </button>,
        <button onClick={onClick} key="b"></button>,
        <button onClick={onClick} key="c"></button>,
      ]}
    </ButtonGroup>
  );

  const buttons = (container) =>
    Array.from(container.querySelectorAll('.button-group__button'));
  const activeIndex = (container) =>
    buttons(container).findIndex((button) =>
      button.classList.contains('button-group__button--active'),
    );

  beforeEach(function () {
    onClick = sinon.spy();
  });

  describe('componentDidUpdate', function () {
    it('should set the activeButtonIndex to the updated newActiveButtonIndex', function () {
      const { container, rerender } = render(buttonGroup());
      assert.equal(activeIndex(container), 1);
      rerender(buttonGroup({ newActiveButtonIndex: 2 }));
      assert.equal(activeIndex(container), 2);
    });

    it('should not set the activeButtonIndex to an updated newActiveButtonIndex that is not a number', function () {
      const { container, rerender } = render(buttonGroup());
      assert.equal(activeIndex(container), 1);
      rerender(buttonGroup({ newActiveButtonIndex: null }));
      assert.equal(activeIndex(container), 1);
    });
  });

  describe('handleButtonClick', function () {
    it('should set the activeButtonIndex', function () {
      const { container } = render(buttonGroup());
      assert.equal(activeIndex(container), 1);
      fireEvent.click(buttons(container)[2]);
      assert.equal(activeIndex(container), 2);
    });
  });

  describe('renderButtons', function () {
    it('should render a button for each child', function () {
      const { container } = render(buttonGroup());
      assert.equal(buttons(container).length, 3);
    });

    it('should render the correct button with an active state', function () {
      const { container } = render(buttonGroup());
      const active = container.querySelectorAll(
        '.button-group__button--active',
      );
      assert.equal(active.length, 1);
      assert.equal(active[0], buttons(container)[1]);
    });

    it("should make a button active and call the respective button's onClick method when it is clicked", function () {
      const { container } = render(buttonGroup());
      assert.equal(onClick.callCount, 0);
      buttons(container).forEach((button, index) => {
        fireEvent.click(button);
        assert.equal(activeIndex(container), index);
      });
      assert.equal(onClick.callCount, 3);
    });

    it('should render all child buttons as disabled if props.disabled is true', function () {
      const { container, rerender } = render(buttonGroup());
      buttons(container).forEach((button) => {
        assert.equal(button.disabled, false);
      });
      rerender(buttonGroup({ disabled: true }));
      assert.equal(container.querySelectorAll('button:disabled').length, 3);
    });

    it('should render the children of the button', function () {
      const { container } = render(buttonGroup());
      assert.equal(container.querySelectorAll('.mockClass').length, 1);
    });
  });
});
