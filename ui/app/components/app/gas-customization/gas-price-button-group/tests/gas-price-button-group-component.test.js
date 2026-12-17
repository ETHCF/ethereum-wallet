import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import GasPriceButtonGroup from '../gas-price-button-group.component';

const t = (str1, str2) => (str2 ? str1 + str2 : str1);

describe('GasPriceButtonGroup Component', function () {
  let mockGasPriceButtonGroupProps;

  beforeEach(function () {
    mockGasPriceButtonGroupProps = {
      buttonDataLoading: false,
      className: 'gas-price-button-group',
      gasButtonInfo: [
        {
          feeInPrimaryCurrency: '0.0048 ETH',
          priceInHexWei: '0xa1b2c3f',
        },
        {
          feeInPrimaryCurrency: '0.004 ETH',
          priceInHexWei: '0xa1b2c39',
        },
        {
          feeInPrimaryCurrency: '0.00354 ETH',
          priceInHexWei: '0xa1b2c30',
        },
      ],
      handleGasPriceSelection: sinon.spy(),
      noButtonActiveByDefault: true,
      defaultActiveButtonIndex: 2,
      showCheck: true,
    };
  });

  afterEach(function () {
    sinon.restore();
  });

  function renderGroup(props = {}) {
    return renderWithProvider(
      <GasPriceButtonGroup {...mockGasPriceButtonGroupProps} {...props} />,
      undefined,
      { t },
    );
  }

  // The content GasPriceButtonGroup renders inside each button.
  function buttonContents(container) {
    return [...container.querySelectorAll('button')].map(
      (button) => button.firstElementChild,
    );
  }

  describe('render', function () {
    it('should render a button for each gas price, with its fee and a check', function () {
      const { container, getAllByRole } = renderGroup();
      assert.ok(container.querySelector('div.gas-price-button-group'));
      const buttons = getAllByRole('button');
      assert.equal(buttons.length, 3);
      buttons.forEach((button, i) => {
        assert.equal(
          button.querySelector('.gas-price-button-group__primary-currency')
            .textContent,
          mockGasPriceButtonGroupProps.gasButtonInfo[i].feeInPrimaryCurrency,
        );
        assert.equal(
          button.querySelector('.gas-price-button-group__label'),
          null,
        );
        assert.equal(button.querySelectorAll('.fa-check').length, 1);
      });
    });

    it('should show loading if buttonDataLoading', function () {
      const { container, queryAllByRole } = renderGroup({
        buttonDataLoading: true,
      });
      const loading = container.firstElementChild;
      assert.equal(loading.tagName, 'DIV');
      assert.ok(
        loading.classList.contains('gas-price-button-group__loading-container'),
      );
      assert.equal(loading.textContent, 'loading');
      assert.equal(queryAllByRole('button').length, 0);
    });
  });

  describe('button', function () {
    it('should call handleGasPriceSelection with its price when clicked', function () {
      const { getAllByRole } = renderGroup();
      assert.equal(
        mockGasPriceButtonGroupProps.handleGasPriceSelection.callCount,
        0,
      );
      fireEvent.click(getAllByRole('button')[0]);
      assert.equal(
        mockGasPriceButtonGroupProps.handleGasPriceSelection.callCount,
        1,
      );
      assert.deepEqual(
        mockGasPriceButtonGroupProps.handleGasPriceSelection.getCall(0).args,
        [mockGasPriceButtonGroupProps.gasButtonInfo[0].priceInHexWei],
      );
    });
  });

  describe('button content', function () {
    it('should render a label if passed a gasEstimateType', function () {
      const { container } = renderGroup({
        className: 'someClass',
        showCheck: false,
        gasButtonInfo: [{ gasEstimateType: 'SLOW' }],
      });
      const [content] = buttonContents(container);
      assert.equal(content.children.length, 1);
      assert.equal(
        content.querySelector('.someClass__label').textContent,
        'slow',
      );
    });

    it('should render a feeInPrimaryCurrency if passed a feeInPrimaryCurrency', function () {
      const { container } = renderGroup({
        className: 'someClass',
        showCheck: false,
        gasButtonInfo: [{ feeInPrimaryCurrency: 'mockFeeInPrimaryCurrency' }],
      });
      const [content] = buttonContents(container);
      assert.equal(content.children.length, 1);
      assert.equal(
        content.querySelector('.someClass__primary-currency').textContent,
        'mockFeeInPrimaryCurrency',
      );
    });

    it('should render a check if showCheck is true', function () {
      const { container } = renderGroup({
        className: 'someClass',
        showCheck: true,
        gasButtonInfo: [{}],
      });
      const [content] = buttonContents(container);
      assert.equal(content.querySelectorAll('.fa-check').length, 1);
    });

    it('should render all elements if all args passed', function () {
      const { container } = renderGroup({
        className: 'someClass',
        showCheck: true,
        gasButtonInfo: [
          {
            gasEstimateType: 'SLOW',
            feeInPrimaryCurrency: 'mockFeeInPrimaryCurrency',
          },
        ],
      });
      const [content] = buttonContents(container);
      assert.equal(content.children.length, 3);
    });

    it('should render no elements if no args passed', function () {
      const { container } = renderGroup({
        className: undefined,
        showCheck: undefined,
        gasButtonInfo: [{}],
      });
      const [content] = buttonContents(container);
      assert.equal(content.children.length, 0);
    });
  });
});
