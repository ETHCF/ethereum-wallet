import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import { I18nContext } from '../../../../../contexts/i18n';

export default class SendRowErrorMessage extends Component {
  static propTypes = {
    errors: PropTypes.object,
    errorType: PropTypes.string,
  };

  static contextType = I18nContext;

  render() {
    const { errors, errorType } = this.props;

    const errorMessage = errors[errorType];

    return errorMessage ? (
      <div
        className={classnames('send-v2__error', {
          'send-v2__error-amount': errorType === 'amount',
        })}
      >
        {this.context(errorMessage)}
      </div>
    ) : null;
  }
}
