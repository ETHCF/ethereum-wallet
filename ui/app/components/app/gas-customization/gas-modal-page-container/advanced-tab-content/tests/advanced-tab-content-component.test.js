import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../../test/lib/render-helpers';
import AdvancedTabContent from '../advanced-tab-content.component';

const t = (str1, str2) => (str2 ? str1 + str2 : str1);

describe('AdvancedTabContent Component', function () {
  function renderTab(transactionFee) {
    return renderWithProvider(
      <AdvancedTabContent
        updateCustomGasPrice={sinon.spy()}
        updateCustomGasLimit={sinon.spy()}
        customModalGasPriceInHex="11"
        customModalGasLimitInHex="23456"
        transactionFee={transactionFee}
        insufficientBalance={false}
        customPriceIsSafe
        isSpeedUp={false}
      />,
      configureMockStore()({}),
      { t },
    );
  }

  afterEach(function () {
    sinon.restore();
  });

  describe('render()', function () {
    it('should render the fee summary and the gas inputs', function () {
      const { container } = renderTab('$0.25');
      const advancedTabChildren =
        container.querySelector('.advanced-tab').children;
      assert.equal(advancedTabChildren.length, 2);

      assert(
        advancedTabChildren[0].classList.contains(
          'advanced-tab__transaction-data-summary',
        ),
      );
      assert(
        advancedTabChildren[1].classList.contains('advanced-tab__gas-section'),
      );
      assert(
        advancedTabChildren[1].querySelector(
          '.advanced-gas-inputs__gas-edit-rows',
        ),
      );
    });
  });

  describe('data summary', function () {
    it('should render the fee', function () {
      const { container } = renderTab('mockTotalFee');
      const dataSummary = container.querySelector(
        '.advanced-tab__transaction-data-summary',
      );
      assert.equal(dataSummary.textContent, 'newTransactionFeemockTotalFee');
      const dataNode = dataSummary.children[1];
      assert(
        dataNode.classList.contains(
          'advanced-tab__transaction-data-summary__container',
        ),
      );
      assert.equal(dataNode.children[0].textContent, 'mockTotalFee');
    });
  });
});
