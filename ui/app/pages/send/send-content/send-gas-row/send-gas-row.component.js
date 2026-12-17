import PropTypes from 'prop-types';
import React, { Component } from 'react';

import AdvancedGasInputs from '../../../../components/app/gas-customization/advanced-gas-inputs';
import GasPriceButtonGroup from '../../../../components/app/gas-customization/gas-price-button-group';
import { I18nContext } from '../../../../contexts/i18n';
import SendRowWrapper from '../send-row-wrapper';
import GasFeeDisplay from './gas-fee-display/gas-fee-display.component';

export default class SendGasRow extends Component {
  static propTypes = {
    balance: PropTypes.string,
    gasFeeError: PropTypes.bool,
    gasLoadingError: PropTypes.bool,
    gasTotal: PropTypes.string,
    maxModeOn: PropTypes.bool,
    showCustomizeGasModal: PropTypes.func,
    sendToken: PropTypes.object,
    setAmountToMax: PropTypes.func,
    setGasPrice: PropTypes.func,
    setGasLimit: PropTypes.func,
    tokenBalance: PropTypes.string,
    gasPriceButtonGroupProps: PropTypes.object,
    gasButtonGroupShown: PropTypes.bool,
    resetGasButtons: PropTypes.func,
    gasPrice: PropTypes.string,
    gasLimit: PropTypes.string,
    insufficientBalance: PropTypes.bool,
    isMainnet: PropTypes.bool,
  };

  static contextType = I18nContext;

  renderAdvancedOptionsButton() {
    const { showCustomizeGasModal, isMainnet } = this.props;
    // Tests should behave in same way as mainnet, but are using Localhost
    if (!isMainnet && !process.env.IN_TEST) {
      return null;
    }
    return (
      <div
        className="advanced-gas-options-btn"
        onClick={() => {
          showCustomizeGasModal();
        }}
      >
        {this.context('advancedOptions')}
      </div>
    );
  }

  setMaxAmount() {
    const { balance, gasTotal, sendToken, setAmountToMax, tokenBalance } =
      this.props;

    setAmountToMax({
      balance,
      gasTotal,
      sendToken,
      tokenBalance,
    });
  }

  renderContent() {
    const {
      gasLoadingError,
      gasTotal,
      showCustomizeGasModal,
      gasPriceButtonGroupProps,
      gasButtonGroupShown,
      maxModeOn,
      resetGasButtons,
      setGasPrice,
      setGasLimit,
      gasPrice,
      gasLimit,
      insufficientBalance,
      isMainnet,
    } = this.props;

    const gasPriceButtonGroup = (
      <div>
        <GasPriceButtonGroup
          className="gas-price-button-group--small"
          showCheck={false}
          {...gasPriceButtonGroupProps}
          handleGasPriceSelection={async (...args) => {
            await gasPriceButtonGroupProps.handleGasPriceSelection(...args);
            if (maxModeOn) {
              this.setMaxAmount();
            }
          }}
        />
        {this.renderAdvancedOptionsButton()}
      </div>
    );
    const gasFeeDisplay = (
      <GasFeeDisplay
        gasLoadingError={gasLoadingError}
        gasTotal={gasTotal}
        onReset={() => {
          resetGasButtons();
          if (maxModeOn) {
            this.setMaxAmount();
          }
        }}
        onClick={() => showCustomizeGasModal()}
      />
    );
    const advancedGasInputs = (
      <div>
        <AdvancedGasInputs
          updateCustomGasPrice={(newGasPrice) =>
            setGasPrice(newGasPrice, gasLimit)
          }
          updateCustomGasLimit={(newGasLimit) =>
            setGasLimit(newGasLimit, gasPrice)
          }
          customGasPrice={gasPrice}
          customGasLimit={gasLimit}
          insufficientBalance={insufficientBalance}
          customPriceIsSafe
          isSpeedUp={false}
        />
        {this.renderAdvancedOptionsButton()}
      </div>
    );
    // Tests should behave in same way as mainnet, but are using Localhost
    if (!isMainnet && !process.env.IN_TEST) {
      return advancedGasInputs;
    } else if (gasButtonGroupShown) {
      return gasPriceButtonGroup;
    }
    return gasFeeDisplay;
  }

  render() {
    const { gasFeeError, gasLoadingError } = this.props;

    return (
      <SendRowWrapper
        label={`${this.context('transactionFee')}:`}
        showError={gasFeeError || gasLoadingError}
        errorType={gasFeeError ? 'gasFee' : 'gasLoading'}
      >
        {this.renderContent()}
      </SendRowWrapper>
    );
  }
}
