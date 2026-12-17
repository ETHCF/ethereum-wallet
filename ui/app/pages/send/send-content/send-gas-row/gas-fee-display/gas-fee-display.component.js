import PropTypes from 'prop-types';
import React, { Component } from 'react';

import UserPreferencedCurrencyDisplay from '../../../../../components/app/user-preferenced-currency-display';
import { I18nContext } from '../../../../../contexts/i18n';

export default class GasFeeDisplay extends Component {
  static propTypes = {
    gasLoadingError: PropTypes.bool,
    gasTotal: PropTypes.string,
    onReset: PropTypes.func,
  };

  static contextType = I18nContext;

  render() {
    const { gasTotal, gasLoadingError, onReset } = this.props;

    return (
      <div className="send-v2__gas-fee-display">
        {/* eslint-disable-next-line no-nested-ternary */}
        {gasTotal ? (
          <div className="currency-display">
            <UserPreferencedCurrencyDisplay value={gasTotal} />
          </div>
        ) : gasLoadingError ? (
          <div className="currency-display.currency-display--message">
            {this.context('setGasPrice')}
          </div>
        ) : (
          <div className="currency-display">{this.context('loading')}</div>
        )}
        <button className="gas-fee-reset" onClick={onReset}>
          {this.context('reset')}
        </button>
      </div>
    );
  }
}
