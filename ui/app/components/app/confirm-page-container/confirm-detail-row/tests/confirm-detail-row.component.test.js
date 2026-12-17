import { fireEvent, render } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import ConfirmDetailRow from '../confirm-detail-row.component';

describe('Confirm Detail Row Component', function () {
  describe('render', function () {
    let onHeaderClick;
    let container;

    beforeEach(function () {
      onHeaderClick = sinon.spy();
      ({ container } = render(
        <ConfirmDetailRow
          errorType="mockErrorType"
          label="mockLabel"
          showError={false}
          primaryText="mockPrimaryText"
          primaryValueTextColor="mockColor"
          onHeaderClick={onHeaderClick}
          headerText="mockHeaderText"
          headerTextClassName="mockHeaderClass"
        />,
      ));
    });

    it('should render the label, headerText and primaryText', function () {
      assert.equal(
        container.querySelector(
          '.confirm-detail-row > .confirm-detail-row__label',
        ).textContent,
        'mockLabel',
      );
      assert.equal(
        container.querySelector(
          '.confirm-detail-row__details > .confirm-detail-row__header-text',
        ).textContent,
        'mockHeaderText',
      );
      assert.equal(
        container.querySelector(
          '.confirm-detail-row__details > .confirm-detail-row__primary',
        ).textContent,
        'mockPrimaryText',
      );
    });

    it('should assure the confirm-detail-row__header-text classname is correct', function () {
      assert.equal(
        container.querySelector('.confirm-detail-row__header-text').className,
        'confirm-detail-row__header-text mockHeaderClass',
      );
    });

    it('should call onHeaderClick when headerText div gets clicked', function () {
      fireEvent.click(
        container.querySelector('.confirm-detail-row__header-text'),
      );
      assert.ok(onHeaderClick.calledOnce);
    });
  });
});
