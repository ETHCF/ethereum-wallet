import copyToClipboard from 'copy-to-clipboard';
import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import Button from '../../components/ui/button';
import PageContainerFooter from '../../components/ui/page-container/page-container-footer';
import { getMostRecentOverviewPage } from '../../ducks/history/history';
import { useCopiedFlag } from '../../hooks/useCopiedFlag';
import { useI18nContext } from '../../hooks/useI18nContext';
import { getSelectedIdentity } from '../../selectors';
import { signOwnMessage } from '../../store/actions';

/**
 * Signs text the user enters with the selected account, as personal_sign.
 *
 * @returns {React.ReactElement} The page.
 */
export default function SignMessage() {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { address, name } = useSelector(getSelectedIdentity);
  const mostRecentOverviewPage = useSelector(getMostRecentOverviewPage);
  const [message, setMessage] = useState('');
  const [signing, setSigning] = useState(false);
  const [result, setResult] = useState(null);
  const [copied, markCopied] = useCopiedFlag(3000);

  // A result is only for the account and message it was requested with.
  const { signature, error } =
    result?.address === address && result.message === message ? result : {};

  const sign = async () => {
    setSigning(true);
    setResult(null);
    const request = { address, message };
    try {
      setResult({
        ...request,
        signature: await dispatch(signOwnMessage(address, message)),
      });
    } catch (failure) {
      setResult({ ...request, error: failure.message });
    } finally {
      setSigning(false);
    }
  };

  return (
    <div className="page-container sign-message">
      <div className="page-container__header">
        <div className="page-container__title">{t('signMessage')}</div>
        <div className="page-container__subtitle">
          {t('signMessageDescription', [name])}
        </div>
      </div>
      <div className="page-container__content">
        <div className="sign-message__content">
          <div className="sign-message__address">{address}</div>
          <label htmlFor="sign-message-input">{t('message')}</label>
          <textarea
            id="sign-message-input"
            className="sign-message__input"
            data-testid="sign-message-input"
            value={message}
            disabled={signing}
            onChange={(event) => setMessage(event.target.value)}
            autoFocus
          />
          <div className="sign-message__warning">{t('signMessageWarning')}</div>
          {error ? (
            <div className="sign-message__error" role="alert">
              {error}
            </div>
          ) : null}
          {signature ? (
            <>
              <div>{t('signMessageSignature')}</div>
              <div
                className="sign-message__signature"
                data-testid="sign-message-signature"
              >
                {signature}
              </div>
              <Button
                type="secondary"
                data-testid="sign-message-copy"
                onClick={() => {
                  copyToClipboard(signature);
                  markCopied();
                }}
              >
                {copied ? t('copiedExclamation') : t('copyToClipboard')}
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <PageContainerFooter
        onCancel={() => navigate(mostRecentOverviewPage)}
        cancelText={t('close')}
        onSubmit={sign}
        submitText={t('sign')}
        submitTestId="sign-message-submit"
        disabled={!message || signing}
      />
    </div>
  );
}
