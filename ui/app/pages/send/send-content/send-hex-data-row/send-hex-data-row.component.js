import PropTypes from 'prop-types';
import React, { Component } from 'react';

import { I18nContext } from '../../../../contexts/i18n';
import SendRowWrapper from '../send-row-wrapper';

export default class SendHexDataRow extends Component {
  static propTypes = {
    inError: PropTypes.bool,
    updateSendHexData: PropTypes.func.isRequired,
    updateGas: PropTypes.func.isRequired,
  };

  static contextType = I18nContext;

  onInput = (event) => {
    const { updateSendHexData, updateGas } = this.props;
    const data = event.target.value.replace(/\n/gu, '') || null;
    updateSendHexData(data);
    updateGas({ data });
  };

  render() {
    const { inError } = this.props;
    const t = this.context;

    return (
      <SendRowWrapper
        label={`${t('hexData')}:`}
        showError={inError}
        errorType="amount"
      >
        <textarea
          onInput={this.onInput}
          placeholder="Optional"
          className="send-v2__hex-data__input"
        />
      </SendRowWrapper>
    );
  }
}
