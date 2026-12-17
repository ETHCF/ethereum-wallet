import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import Preloader from '../../icon/preloader/preloader-icon.component';
import Send from '../../icon/send-icon.component';
import ListItem from '../list-item.component';

const TITLE = 'Hello World';
const SUBTITLE = <p>I am a list item</p>;
const CLASSNAME = 'list-item-test';
const RIGHT_CONTENT = <p>Content rendered to the right</p>;
const CHILDREN = <button>I am a button</button>;
const MID_CONTENT = <p>Content rendered in the middle</p>;

describe('ListItem', function () {
  let clickHandler;
  let container;
  let getByTestId;

  beforeEach(function () {
    clickHandler = sinon.fake();
    ({ container, getByTestId } = render(
      <ListItem
        className={CLASSNAME}
        title={TITLE}
        data-testid="test-id"
        subtitle={SUBTITLE}
        rightContent={RIGHT_CONTENT}
        midContent={MID_CONTENT}
        icon={<Send size={16} color="black" />}
        titleIcon={<Preloader size={16} />}
        onClick={clickHandler}
      >
        {CHILDREN}
      </ListItem>,
    ));
  });

  afterEach(function () {
    sinon.restore();
  });

  it('renders the passed props and content slots', function () {
    const item = getByTestId('test-id');
    assert(item.classList.contains(CLASSNAME));
    assert.equal(
      container.querySelector('.list-item__heading h2').textContent,
      TITLE,
    );
    assert.equal(
      container.querySelector('.list-item__heading').getAttribute('title'),
      TITLE,
    );
    assert.equal(
      container.querySelector('.list-item__subheading').textContent,
      'I am a list item',
    );
    assert.equal(
      container.querySelector('.list-item__right-content p').textContent,
      'Content rendered to the right',
    );
    assert.equal(
      container.querySelector('.list-item__mid-content p').textContent,
      'Content rendered in the middle',
    );
    assert.equal(
      container.querySelector('.list-item__actions button').textContent,
      'I am a button',
    );
  });

  it('handles click action and fires onClick', function () {
    fireEvent.click(getByTestId('test-id'));
    assert.equal(clickHandler.callCount, 1);
  });
});
