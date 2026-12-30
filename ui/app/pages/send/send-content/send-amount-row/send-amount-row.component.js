import { debounce } from 'lodash';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import CurrencyInput from '../../../../components/ui/currency-input';
import TokenInput from '../../../../components/ui/token-input';
import { I18nContext } from '../../../../contexts/i18n';
import SendRowWrapper from '../send-row-wrapper';
import AmountMaxButton from './amount-max-button';

export default class SendAmountRow extends Component {
  static propTypes = {
    amount: PropTypes.string,
    balance: PropTypes.string,
    gasTotal: PropTypes.string,
    inError: PropTypes.bool,
    primaryCurrency: PropTypes.string,
    sendToken: PropTypes.object,
    setMaxModeTo: PropTypes.func,
    tokenBalance: PropTypes.string,
    updateGasFeeError: PropTypes.func,
    updateSendAmount: PropTypes.func,
    updateSendAmountError: PropTypes.func,
    updateGas: PropTypes.func,
    maxModeOn: PropTypes.bool,
  };

  static contextType = I18nContext;

  componentDidUpdate(prevProps) {
    const { maxModeOn: prevMaxModeOn, gasTotal: prevGasTotal } = prevProps;
    const { maxModeOn, amount, gasTotal, sendToken } = this.props;

    if (maxModeOn && sendToken && !prevMaxModeOn) {
      this.updateGas(amount);
    }

    // With Max on, the send screen fits the amount to the new fee.
    if (prevGasTotal !== gasTotal && !maxModeOn) {
      this.validateAmount(amount);
    }
  }

  updateGas = debounce(this._updateGas.bind(this), 500);

  validateAmount(amount) {
    const {
      balance,
      gasTotal,
      primaryCurrency,
      sendToken,
      tokenBalance,
      updateGasFeeError,
      updateSendAmountError,
    } = this.props;

    updateSendAmountError({
      amount,
      balance,
      gasTotal,
      primaryCurrency,
      sendToken,
      tokenBalance,
    });

    if (sendToken) {
      updateGasFeeError({
        balance,
        gasTotal,
        primaryCurrency,
        sendToken,
        tokenBalance,
      });
    }
  }

  updateAmount(amount) {
    const { updateSendAmount, setMaxModeTo } = this.props;

    setMaxModeTo(false);
    updateSendAmount(amount);
  }

  _updateGas(amount) {
    const { sendToken, updateGas } = this.props;

    if (sendToken) {
      updateGas({ amount });
    }
  }

  handleChange = (newAmount) => {
    this.validateAmount(newAmount);
    this.updateGas(newAmount);
    this.updateAmount(newAmount);
  };

  renderInput() {
    const { amount, inError, sendToken } = this.props;

    return sendToken ? (
      <TokenInput
        error={inError}
        onChange={this.handleChange}
        token={sendToken}
        value={amount}
      />
    ) : (
      <CurrencyInput
        error={inError}
        onChange={this.handleChange}
        value={amount}
      />
    );
  }

  render() {
    const { gasTotal, inError } = this.props;

    return (
      <SendRowWrapper
        label={`${this.context('amount')}:`}
        showError={inError}
        errorType="amount"
      >
        {gasTotal && <AmountMaxButton inError={inError} />}
        {this.renderInput()}
      </SendRowWrapper>
    );
  }
}
