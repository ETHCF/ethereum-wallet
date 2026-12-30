import PropTypes from 'prop-types';
import React, { Component } from 'react';

import { I18nContext } from '../../contexts/i18n';
import ConfirmTransactionBase from '../confirm-transaction-base';

export default class ConfirmTokenTransactionBase extends Component {
  static contextType = I18nContext;

  static propTypes = {
    tokenAddress: PropTypes.string,
    toAddress: PropTypes.string,
    // A decimal string, so large or precise amounts stay exact
    tokenAmount: PropTypes.string,
    tokenSymbol: PropTypes.string,
    ethTransactionTotal: PropTypes.string,
    nativeCurrencyImage: PropTypes.string,
    // Shows the call as any other contract call, without a token amount
    asContractCall: PropTypes.bool,
  };

  static defaultProps = {
    tokenAmount: '',
  };

  renderPrimaryTotalTextOverride() {
    const {
      tokenAmount,
      tokenSymbol,
      ethTransactionTotal,
      nativeCurrencyImage,
    } = this.props;
    const tokensText = `${tokenAmount} ${tokenSymbol}`;

    return (
      <div>
        <span>{`${tokensText} + `}</span>
        <img src={nativeCurrencyImage || '/images/eth.svg'} height="18" />
        <span>{ethTransactionTotal}</span>
      </div>
    );
  }

  render() {
    const {
      toAddress,
      tokenAddress,
      tokenSymbol,
      tokenAmount,
      asContractCall,
      ...restProps
    } = this.props;

    if (asContractCall) {
      return <ConfirmTransactionBase {...restProps} />;
    }

    const tokensText = `${tokenAmount} ${tokenSymbol}`;

    return (
      <ConfirmTransactionBase
        toAddress={toAddress}
        identiconAddress={tokenAddress}
        title={tokensText}
        primaryTotalTextOverride={this.renderPrimaryTotalTextOverride()}
        {...restProps}
      />
    );
  }
}
