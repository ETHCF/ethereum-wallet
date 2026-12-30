import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import { I18nContext } from '../../../../../contexts/i18n';

export default class AmountMaxButton extends Component {
  static propTypes = {
    balance: PropTypes.string,
    buttonDataLoading: PropTypes.bool,
    clearMaxAmount: PropTypes.func,
    inError: PropTypes.bool,
    gasTotal: PropTypes.string,
    maxModeOn: PropTypes.bool,
    sendToken: PropTypes.object,
    setAmountToMax: PropTypes.func,
    setMaxModeTo: PropTypes.func,
    tokenBalance: PropTypes.string,
  };

  static contextType = I18nContext;

  getAmountData() {
    const { balance, gasTotal, sendToken, tokenBalance } = this.props;
    return { balance, gasTotal, sendToken, tokenBalance };
  }

  setMaxAmount() {
    this.props.setAmountToMax(this.getAmountData());
  }

  onMaxClick = () => {
    const { setMaxModeTo, clearMaxAmount, maxModeOn } = this.props;

    if (maxModeOn) {
      setMaxModeTo(false);
      clearMaxAmount(this.getAmountData());
    } else {
      setMaxModeTo(true);
      this.setMaxAmount();
    }
  };

  render() {
    const { maxModeOn, buttonDataLoading, inError } = this.props;
    // Max can always be turned off, or an error would lock the form: the
    // amount cannot be edited while Max is on.
    const disabled = !maxModeOn && (buttonDataLoading || inError);

    return (
      <div
        className="send-v2__amount-max"
        onClick={disabled ? null : this.onMaxClick}
      >
        <input type="checkbox" checked={maxModeOn} readOnly />
        <div
          className={classnames('send-v2__amount-max__button', {
            'send-v2__amount-max__button__disabled': disabled,
          })}
        >
          {this.context('max')}
        </div>
      </div>
    );
  }
}
