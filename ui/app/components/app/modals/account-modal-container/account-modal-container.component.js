import classnames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';

import { useI18nContext } from '../../../../hooks/useI18nContext';
import Identicon from '../../../ui/identicon';

export default function AccountModalContainer(props) {
  const t = useI18nContext();
  const {
    className,
    selectedIdentity,
    showBackButton = false,
    backButtonAction,
    hideModal,
    children,
  } = props;

  return (
    <div
      className={classnames(className, 'account-modal')}
      style={{ borderRadius: '4px' }}
    >
      <div className="account-modal__container">
        <div>
          <Identicon address={selectedIdentity.address} diameter={64} />
        </div>
        {showBackButton && (
          <div className="account-modal__back" onClick={backButtonAction}>
            <i className="fa fa-angle-left fa-lg" />
            <span className="account-modal__back-text">{t('back')}</span>
          </div>
        )}
        <button className="account-modal__close" onClick={hideModal} />
        {children}
      </div>
    </div>
  );
}

AccountModalContainer.propTypes = {
  className: PropTypes.string,
  selectedIdentity: PropTypes.object.isRequired,
  showBackButton: PropTypes.bool,
  backButtonAction: PropTypes.func,
  hideModal: PropTypes.func.isRequired,
  children: PropTypes.node,
};
