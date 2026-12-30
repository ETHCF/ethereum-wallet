import React from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { useI18nContext } from '../../../hooks/useI18nContext';
import { hideFailureNotice } from '../../../store/actions';

/**
 * Says why the user's last action failed, over whatever page or modal is
 * open, until it is dismissed or another action starts.
 *
 * @returns {React.ReactElement|null} The notice, or nothing.
 */
export default function FailureNotice() {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const message = useSelector((state) => state.appState.failureNotice);

  if (!message) {
    return null;
  }

  return (
    <div className="failure-notice" role="alert" data-testid="failure-notice">
      <span className="failure-notice__message">{message}</span>
      <button
        type="button"
        className="failure-notice__dismiss"
        onClick={() => dispatch(hideFailureNotice())}
      >
        {t('dismiss')}
      </button>
    </div>
  );
}
