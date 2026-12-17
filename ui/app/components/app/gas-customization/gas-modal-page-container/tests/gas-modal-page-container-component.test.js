import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import { GAS_ESTIMATE_TYPES } from '../../../../../helpers/constants/common';
import GasModalPageContainer from '../gas-modal-page-container.component';

const mockGasPriceButtonGroupProps = {
  buttonDataLoading: false,
  className: 'gas-price-button-group',
  gasButtonInfo: [
    {
      gasEstimateType: GAS_ESTIMATE_TYPES.SLOW,
      feeInPrimaryCurrency: '0.0048 ETH',
      priceInHexWei: '0xa1b2c3f',
    },
    {
      gasEstimateType: GAS_ESTIMATE_TYPES.AVERAGE,
      feeInPrimaryCurrency: '0.004 ETH',
      priceInHexWei: '0xa1b2c39',
    },
    {
      gasEstimateType: GAS_ESTIMATE_TYPES.FAST,
      feeInPrimaryCurrency: '0.00354 ETH',
      priceInHexWei: '0xa1b2c30',
    },
  ],
  handleGasPriceSelection: () => undefined,
  noButtonActiveByDefault: true,
  showCheck: true,
  newTotalEth: 'mockNewTotalEth',
};
const mockInfoRowProps = {
  newTotalEth: 'mockNewTotalEth',
  sendAmount: 'mockSendAmount',
  transactionFee: 'mockTransactionFee',
};

const GP = GasModalPageContainer.prototype;
describe('GasModalPageContainer Component', function () {
  let propsMethodSpies;

  beforeEach(function () {
    propsMethodSpies = {
      cancelAndClose: sinon.spy(),
      onSubmit: sinon.spy(),
      fetchBasicGasEstimates: sinon.spy(),
    };
  });

  const render = (props = {}) =>
    renderWithProvider(
      <GasModalPageContainer
        cancelAndClose={propsMethodSpies.cancelAndClose}
        onSubmit={propsMethodSpies.onSubmit}
        fetchBasicGasEstimates={propsMethodSpies.fetchBasicGasEstimates}
        updateCustomGasPrice={() => 'mockupdateCustomGasPrice'}
        updateCustomGasLimit={() => 'mockupdateCustomGasLimit'}
        customModalGasPriceInHex="0x3b9aca00"
        customModalGasLimitInHex="0x5208"
        gasPriceButtonGroupProps={mockGasPriceButtonGroupProps}
        infoRowProps={mockInfoRowProps}
        insufficientBalance={false}
        disableSave={false}
        {...props}
      />,
      configureMockStore([thunk])({}),
      { t: (key) => key },
    );

  describe('componentDidMount', function () {
    it('should call props.fetchBasicGasEstimates', function () {
      render();
      assert.equal(propsMethodSpies.fetchBasicGasEstimates.callCount, 1);
    });

    it('should not fetch estimates for a transaction with EIP-1559 fees', function () {
      render({
        feeMarketParams: {
          maxFeePerGas: '0x1',
          maxPriorityFeePerGas: '0x1',
          gas: '0x5208',
        },
      });
      assert.equal(propsMethodSpies.fetchBasicGasEstimates.callCount, 0);
    });
  });

  describe('render', function () {
    it('should show the title, subtitle and an enabled save button', function () {
      const { container, getByText } = render();
      assert.equal(
        container.querySelector('.page-container__title').textContent,
        'customGas',
      );
      assert.equal(
        container.querySelector('.page-container__subtitle').textContent,
        'customGasSubTitle',
      );
      assert.equal(getByText('save').disabled, false);
    });

    it('should call cancelAndClose when closed', function () {
      const { getByText } = render();
      assert.equal(propsMethodSpies.cancelAndClose.callCount, 0);
      fireEvent.click(getByText('close'));
      assert.equal(propsMethodSpies.cancelAndClose.callCount, 1);
    });

    it('should show the tabs renderTabs builds in the page container', function () {
      const renderTabs = sinon.spy(GP, 'renderTabs');
      try {
        const { container } = render();
        assert.ok(renderTabs.called);
        const tabs = container.querySelectorAll(
          '.page-container__tabs .page-container__tab',
        );
        assert.deepEqual(
          Array.from(tabs, (tab) => tab.textContent),
          ['basic', 'advanced'],
        );
      } finally {
        renderTabs.restore();
      }
    });
  });

  describe('renderTabs', function () {
    beforeEach(function () {
      sinon.spy(GP, 'renderBasicTabContent');
      sinon.spy(GP, 'renderAdvancedTabContent');
      sinon.spy(GP, 'renderInfoRows');
    });

    afterEach(function () {
      GP.renderBasicTabContent.restore();
      GP.renderAdvancedTabContent.restore();
      GP.renderInfoRows.restore();
    });

    it('should render "Basic" and "Advanced" tabs, each with gas modal content', function () {
      const { container, getByText } = render();

      const tabs = container.querySelectorAll('.page-container__tab');
      assert.equal(tabs.length, 2);
      assert.equal(tabs[0].textContent, 'basic');
      assert.equal(tabs[1].textContent, 'advanced');

      const content = () =>
        container.querySelector('.page-container__content').firstElementChild;
      assert.equal(content().className, 'gas-modal-content');
      assert.ok(content().querySelector('.basic-tab-content'));

      fireEvent.click(getByText('advanced'));
      assert.equal(content().className, 'gas-modal-content');
      assert.ok(content().querySelector('.advanced-tab'));
    });

    it('should call renderInfoRows with the expected props', function () {
      assert.equal(GP.renderInfoRows.callCount, 0);

      render();

      assert.equal(GP.renderInfoRows.callCount, 2);

      assert.deepEqual(GP.renderInfoRows.getCall(0).args, [
        'mockNewTotalEth',
        'mockSendAmount',
        'mockTransactionFee',
      ]);
      assert.deepEqual(GP.renderInfoRows.getCall(1).args, [
        'mockNewTotalEth',
        'mockSendAmount',
        'mockTransactionFee',
      ]);
    });

    it('should not render the basic tab if hideBasic is true', function () {
      const { container } = render({ hideBasic: true });
      const tabs = container.querySelectorAll('.page-container__tab');
      assert.equal(tabs.length, 1);
      assert.equal(tabs[0].textContent, 'advanced');
      assert.equal(container.querySelector('.basic-tab-content'), null);
      assert.ok(container.querySelector('.advanced-tab'));
    });
  });

  describe('renderInfoRows', function () {
    it('should render the info rows with the passed data', function () {
      const { container } = render();
      const baseClassName = 'gas-modal-content__info-row';

      const infoRow = container.querySelector(
        `.gas-modal-content__info-row-wrapper > .${baseClassName}`,
      );
      assert.ok(infoRow);

      const renderedInfoRows = infoRow.children;
      assert.equal(renderedInfoRows.length, 3);
      assert(
        renderedInfoRows[0].classList.contains(`${baseClassName}__send-info`),
      );
      assert(
        renderedInfoRows[1].classList.contains(
          `${baseClassName}__transaction-info`,
        ),
      );
      assert(
        renderedInfoRows[2].classList.contains(`${baseClassName}__total-info`),
      );

      const text = (row) =>
        Array.from(row.children, (span) => span.textContent).join(' ');
      assert.equal(text(renderedInfoRows[0]), 'sendAmount mockSendAmount');
      assert.equal(
        text(renderedInfoRows[1]),
        'transactionFee mockTransactionFee',
      );
      assert.equal(text(renderedInfoRows[2]), 'newTotal mockNewTotalEth');
    });
  });
});
