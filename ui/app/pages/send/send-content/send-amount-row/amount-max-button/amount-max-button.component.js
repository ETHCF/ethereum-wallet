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

  onMaxClick = () => {
    const { setMaxModeTo, clearMaxAmount, maxModeOn } = this.props;

    if (maxModeOn) {
      setMaxModeTo(false);
      clearMaxAmount();
    } else {
      setMaxModeTo(true);
      this.setMaxAmount();
    }
  };

  render() {
    const { maxModeOn, buttonDataLoading, inError } = this.props;

    return (
      <div
        className="send-v2__amount-max"
        onClick={buttonDataLoading || inError ? null : this.onMaxClick}
      >
        <input type="checkbox" checked={maxModeOn} readOnly />
        <div
          className={classnames('send-v2__amount-max__button', {
            'send-v2__amount-max__button__disabled':
              buttonDataLoading || inError,
          })}
        >
          {this.context('max')}
        </div>
      </div>
    );
  }
}
