import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { DropdownMenuItem } from '../components/dropdown';

describe('Dropdown', function () {
  let onClickSpy;
  let closeMenuSpy;
  let item;

  beforeEach(function () {
    onClickSpy = sinon.spy();
    closeMenuSpy = sinon.spy();
    const { container } = render(
      <DropdownMenuItem
        onClick={onClickSpy}
        style={{ color: 'red' }}
        closeMenu={closeMenuSpy}
      />,
    );
    item = container.querySelector('li.dropdown-menu-item');
  });

  it('adds style based on props passed', function () {
    assert.equal(item.style.color, 'red');
  });

  it('simulates click event and calls onClick and closeMenu', function () {
    fireEvent.click(item);
    assert.equal(onClickSpy.callCount, 1);
    assert.equal(closeMenuSpy.callCount, 1);
  });
});
