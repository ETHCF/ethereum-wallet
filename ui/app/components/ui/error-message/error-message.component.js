import PropTypes from 'prop-types';
import React from 'react';

import { useI18nContext } from '../../../hooks/useI18nContext';

const ErrorMessage = (props) => {
  const t = useI18nContext();
  const { errorMessage, errorKey } = props;
  const error = errorKey ? t(errorKey) : errorMessage;

  return (
    <div className="error-message">
      <img src="/images/alert-red.svg" className="error-message__icon" />
      <div className="error-message__text">{`ALERT: ${error}`}</div>
    </div>
  );
};

ErrorMessage.propTypes = {
  errorMessage: PropTypes.string,
  errorKey: PropTypes.string,
};

export default ErrorMessage;
