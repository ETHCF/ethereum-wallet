import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import SendHeader from '../send-header.component';

describe('SendHeader Component', function () {
  let clearSend;
  let navigate;
  let onClose;
  let result;

  beforeEach(function () {
    clearSend = sinon.spy();
    navigate = sinon.spy();
    onClose = sinon.spy(SendHeader.prototype, 'onClose');
    result = renderWithProvider(
      <SendHeader
        clearSend={clearSend}
        navigate={navigate}
        mostRecentOverviewPage="mostRecentOverviewPage"
        titleKey="mockTitleKey"
      />,
      undefined,
      { t: (str1, str2) => (str2 ? str1 + str2 : str1) },
    );
  });

  afterEach(function () {
    onClose.restore();
  });

  describe('onClose', function () {
    it('should call clearSend', function () {
      assert.equal(clearSend.callCount, 0);
      fireEvent.click(result.getByText('cancel'));
      assert.equal(clearSend.callCount, 1);
    });

    it('should call navigate', function () {
      assert.equal(navigate.callCount, 0);
      fireEvent.click(result.getByText('cancel'));
      assert.equal(navigate.callCount, 1);
      assert.equal(navigate.getCall(0).args[0], 'mostRecentOverviewPage');
    });
  });

  describe('render', function () {
    it('should show the title and close through onClose', function () {
      const { container, getByText } = result;
      assert.equal(
        container.querySelector('.send__header .page-container__title')
          .textContent,
        'mockTitleKey',
      );
      assert.equal(onClose.callCount, 0);
      fireEvent.click(getByText('cancel'));
      assert.equal(onClose.callCount, 1);
    });
  });
});
