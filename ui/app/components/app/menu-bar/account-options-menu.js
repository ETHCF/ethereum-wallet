import PropTypes from 'prop-types';
import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import {
  ENVIRONMENT_TYPE_FULLSCREEN,
  ENVIRONMENT_TYPE_POPUP,
} from '../../../../../app/scripts/lib/enums';
import { getEnvironmentType } from '../../../../../app/scripts/lib/util';
import getAccountLink from '../../../../lib/account-link';
import {
  CONNECTED_ROUTE,
  SIGN_MESSAGE_ROUTE,
} from '../../../helpers/constants/routes';
import { useI18nContext } from '../../../hooks/useI18nContext';
import {
  canMigrateSelectedAccountToPostQuantum,
  getCurrentKeyring,
  getCurrentNetwork,
  getRpcPrefsForCurrentProvider,
  getSelectedIdentity,
} from '../../../selectors';
import { showModal } from '../../../store/actions';
import { Menu, MenuItem } from '../../ui/menu';

export default function AccountOptionsMenu({ anchorElement, onClose }) {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const keyring = useSelector(getCurrentKeyring);
  const network = useSelector(getCurrentNetwork);
  const rpcPrefs = useSelector(getRpcPrefsForCurrentProvider);
  const selectedIdentity = useSelector(getSelectedIdentity);
  const canMigrate = useSelector(canMigrateSelectedAccountToPostQuantum);

  const { address } = selectedIdentity;
  const isRemovable = keyring.type !== 'HD Key Tree';

  return (
    <Menu
      anchorElement={anchorElement}
      className="account-options-menu"
      onHide={onClose}
    >
      {getEnvironmentType() === ENVIRONMENT_TYPE_FULLSCREEN ? null : (
        <MenuItem
          onClick={() => {
            global.platform.openExtensionInBrowser();
            onClose();
          }}
          iconClassName="fas fa-expand-alt"
        >
          {t('expandView')}
        </MenuItem>
      )}
      <MenuItem
        data-testid="account-options-menu__account-details"
        onClick={() => {
          dispatch(showModal({ name: 'ACCOUNT_DETAILS' }));
          onClose();
        }}
        iconClassName="fas fa-qrcode"
      >
        {t('accountDetails')}
      </MenuItem>
      <MenuItem
        onClick={() => {
          global.platform.openTab({
            url: getAccountLink(address, network, rpcPrefs),
          });
          onClose();
        }}
        subtitle={
          rpcPrefs.blockExplorerUrl ? (
            <span className="account-options-menu__explorer-origin">
              {rpcPrefs.blockExplorerUrl.match(/^https?:\/\/(.+)/u)[1]}
            </span>
          ) : null
        }
        iconClassName="fas fa-external-link-alt"
      >
        {rpcPrefs.blockExplorerUrl ? t('viewinExplorer') : t('viewOnEtherscan')}
      </MenuItem>
      <MenuItem
        data-testid="account-options-menu__connected-sites"
        onClick={() => {
          navigate(CONNECTED_ROUTE);
          onClose();
        }}
        iconClassName="account-options-menu__connected-sites"
      >
        {t('connectedSites')}
      </MenuItem>
      <MenuItem
        data-testid="account-options-menu__sign-message"
        onClick={() => {
          // Hardware wallets sign in another tab, which closes the popup and
          // would lose the signature.
          if (
            getEnvironmentType() === ENVIRONMENT_TYPE_POPUP &&
            keyring.type.endsWith(' Hardware')
          ) {
            global.platform.openExtensionInBrowser(SIGN_MESSAGE_ROUTE);
          } else {
            navigate(SIGN_MESSAGE_ROUTE);
          }
          onClose();
        }}
        iconClassName="fas fa-pencil-alt"
      >
        {t('signMessage')}
      </MenuItem>
      {canMigrate ? (
        <MenuItem
          data-testid="account-options-menu__post-quantum"
          onClick={() => {
            dispatch(showModal({ name: 'POST_QUANTUM_MIGRATION' }));
            onClose();
          }}
          iconClassName="fas fa-shield-alt"
        >
          {t('postQuantumMigrate')}
        </MenuItem>
      ) : null}
      {isRemovable ? (
        <MenuItem
          data-testid="account-options-menu__remove-account"
          onClick={() => {
            dispatch(
              showModal({
                name: 'CONFIRM_REMOVE_ACCOUNT',
                identity: selectedIdentity,
              }),
            );
            onClose();
          }}
          iconClassName="fas fa-trash-alt"
        >
          {t('removeAccount')}
        </MenuItem>
      ) : null}
    </Menu>
  );
}

AccountOptionsMenu.propTypes = {
  anchorElement: PropTypes.instanceOf(window.Element),
  onClose: PropTypes.func.isRequired,
};
