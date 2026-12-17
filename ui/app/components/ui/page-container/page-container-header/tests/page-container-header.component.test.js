import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import PageContainerHeader from '../page-container-header.component';

describe('Page Container Header', function () {
  let container, style, onBackButtonClick, onClose;

  beforeEach(function () {
    style = { color: 'red' };
    onBackButtonClick = sinon.spy();
    onClose = sinon.spy();

    ({ container } = render(
      <PageContainerHeader
        showBackButton
        onBackButtonClick={onBackButtonClick}
        backButtonStyles={style}
        title="Test Title"
        subtitle="Test Subtitle"
        tabs="Test Tab"
        onClose={onClose}
      />,
    ));
  });

  describe('Render Header Row', function () {
    it('renders back button', function () {
      const backButtons = container.querySelectorAll(
        '.page-container__back-button',
      );
      assert.equal(backButtons.length, 1);
      assert.equal(backButtons[0].textContent, 'Back');
      assert.equal(backButtons[0].style.color, 'red');
    });

    it('should call back button when click is simulated', function () {
      fireEvent.click(container.querySelector('.page-container__back-button'));
      assert.equal(onBackButtonClick.callCount, 1);
    });
  });

  describe('Render', function () {
    it('renders title, subtitle and tabs', function () {
      assert.equal(
        container.querySelector('.page-container__title').textContent,
        'Test Title',
      );
      assert.equal(
        container.querySelector('.page-container__subtitle').textContent,
        'Test Subtitle',
      );
      assert.equal(
        container.querySelector('.page-container__tabs').textContent,
        'Test Tab',
      );
    });

    it('should call close when click is simulated', function () {
      fireEvent.click(container.querySelector('.page-container__header-close'));
      assert.equal(onClose.callCount, 1);
    });
  });
});
