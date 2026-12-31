import classnames from 'classnames';
import Fuse from 'fuse.js';
import { debounce } from 'lodash';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import { ENVIRONMENT_TYPE_POPUP } from '../../../../../app/scripts/lib/enums';
import { getEnvironmentType } from '../../../../../app/scripts/lib/util';
import { I18nContext } from '../../../contexts/i18n';
import {
  SETTINGS_ROUTE,
  ABOUT_US_ROUTE,
  NEW_ACCOUNT_ROUTE,
  IMPORT_ACCOUNT_ROUTE,
  CONNECT_HARDWARE_ROUTE,
  DEFAULT_ROUTE,
} from '../../../helpers/constants/routes';
import Identicon from '../../ui/identicon';
import SearchIcon from '../../ui/search-icon';
import SiteIcon from '../../ui/site-icon';
import TextField from '../../ui/text-field';
import UserPreferencedCurrencyDisplay from '../user-preferenced-currency-display';

export function AccountMenuItem(props) {
  const { icon, children, text, subText, className, onClick } = props;

  const itemClassName = classnames('account-menu__item', className, {
    'account-menu__item--clickable': Boolean(onClick),
  });
  return children ? (
    <div className={itemClassName} onClick={onClick}>
      {children}
    </div>
  ) : (
    <div className={itemClassName} onClick={onClick}>
      {icon ? <div className="account-menu__item__icon">{icon}</div> : null}
      {text ? <div className="account-menu__item__text">{text}</div> : null}
      {subText ? (
        <div className="account-menu__item__subtext">{subText}</div>
      ) : null}
    </div>
  );
}

AccountMenuItem.propTypes = {
  icon: PropTypes.node,
  children: PropTypes.node,
  text: PropTypes.node,
  subText: PropTypes.node,
  onClick: PropTypes.func,
  className: PropTypes.string,
};

export default class AccountMenu extends Component {
  static contextType = I18nContext;

  static propTypes = {
    shouldShowAccountsSearch: PropTypes.bool,
    accounts: PropTypes.array,
    navigate: PropTypes.func,
    isAccountMenuOpen: PropTypes.bool,
    keyrings: PropTypes.array,
    postQuantumAddresses: PropTypes.arrayOf(PropTypes.string),
    lockEcfWallet: PropTypes.func,
    selectedAddress: PropTypes.string,
    showAccountDetail: PropTypes.func,
    toggleAccountMenu: PropTypes.func,
    addressConnectedDomainMap: PropTypes.object,
    originOfCurrentTab: PropTypes.string,
  };

  accountsRef;

  state = {
    shouldShowScrollButton: false,
    searchQuery: '',
  };

  addressFuse = new Fuse([], {
    shouldSort: false,
    threshold: 0.45,
    location: 0,
    distance: 100,
    minMatchCharLength: 1,
    keys: [
      { name: 'name', weight: 0.5 },
      { name: 'address', weight: 0.5 },
    ],
  });

  componentDidUpdate(prevProps, prevState) {
    const { isAccountMenuOpen: prevIsAccountMenuOpen } = prevProps;
    const { searchQuery: prevSearchQuery } = prevState;
    const { isAccountMenuOpen } = this.props;
    const { searchQuery } = this.state;

    if (!prevIsAccountMenuOpen && isAccountMenuOpen) {
      this.setShouldShowScrollButton();
      this.resetSearchQuery();
    }

    // recalculate on each search query change
    // whether we can show scroll down button
    if (isAccountMenuOpen && prevSearchQuery !== searchQuery) {
      this.setShouldShowScrollButton();
    }
  }

  renderAccountsSearch() {
    const inputAdornment = (
      <span style={{ display: 'flex', marginLeft: '8px' }}>
        <SearchIcon />
      </span>
    );

    return [
      <TextField
        key="search-text-field"
        id="search-accounts"
        placeholder={this.context('searchAccounts')}
        type="text"
        value={this.state.searchQuery}
        onChange={(e) => this.setSearchQuery(e.target.value)}
        startAdornment={inputAdornment}
        fullWidth
        theme="material-white-padded"
      />,
      <div className="account-menu__divider" key="search-divider" />,
    ];
  }

  renderAccounts() {
    const {
      accounts,
      selectedAddress,
      keyrings,
      showAccountDetail,
      addressConnectedDomainMap,
      originOfCurrentTab,
    } = this.props;
    const { searchQuery } = this.state;

    let filteredIdentities = accounts;
    if (searchQuery) {
      this.addressFuse.setCollection(accounts);
      filteredIdentities = this.addressFuse
        .search(searchQuery)
        .map(({ item }) => item);
    }

    if (filteredIdentities.length === 0) {
      return (
        <p className="account-menu__no-accounts">
          {this.context('noAccountsFound')}
        </p>
      );
    }

    return filteredIdentities.map((identity) => {
      const isSelected = identity.address === selectedAddress;

      const simpleAddress = identity.address.substring(2).toLowerCase();

      const keyring = keyrings.find((kr) => {
        return (
          kr.accounts.includes(simpleAddress) ||
          kr.accounts.includes(identity.address)
        );
      });
      const addressDomains = addressConnectedDomainMap[identity.address] || {};
      const iconAndNameForOpenDomain = addressDomains[originOfCurrentTab];

      return (
        <div
          className="account-menu__account menu__item--clickable"
          onClick={() => {
            showAccountDetail(identity.address);
          }}
          key={identity.address}
        >
          <div className="account-menu__check-mark">
            {isSelected && (
              <i className="fa fa-check account-menu__check-mark-icon" />
            )}
          </div>
          <Identicon address={identity.address} diameter={24} />
          <div className="account-menu__account-info">
            <div className="account-menu__name">{identity.name || ''}</div>
            <UserPreferencedCurrencyDisplay
              className="account-menu__balance"
              value={identity.balance}
            />
          </div>
          {this.renderKeyringType(keyring)}
          {this.renderPostQuantum(identity.address)}
          {iconAndNameForOpenDomain ? (
            <div className="account-menu__icon-list">
              <SiteIcon
                icon={iconAndNameForOpenDomain.icon}
                name={iconAndNameForOpenDomain.name}
                size={32}
              />
            </div>
          ) : null}
        </div>
      );
    });
  }

  renderKeyringType(keyring) {
    const t = this.context;

    // Sometimes keyrings aren't loaded yet
    if (!keyring) {
      return null;
    }

    const { type } = keyring;
    let label;

    switch (type) {
      case 'Trezor Hardware':
      case 'Ledger Hardware':
      case 'Keystone Hardware':
        label = t('hardware');
        break;
      case 'Simple Key Pair':
        label = t('imported');
        break;
      default:
        return null;
    }

    return <div className="keyring-label allcaps">{label}</div>;
  }

  renderPostQuantum(address) {
    const { postQuantumAddresses = [] } = this.props;
    if (!postQuantumAddresses.includes(address?.toLowerCase())) {
      return null;
    }
    return (
      <div
        className="keyring-label keyring-label--post-quantum allcaps"
        data-testid="account-menu__post-quantum"
      >
        {this.context('postQuantumTag')}
      </div>
    );
  }

  resetSearchQuery() {
    this.setSearchQuery('');
  }

  setSearchQuery(searchQuery) {
    this.setState({ searchQuery });
  }

  setShouldShowScrollButton = () => {
    const { scrollTop, offsetHeight, scrollHeight } = this.accountsRef;

    const canScroll = scrollHeight > offsetHeight;

    const atAccountListBottom = scrollTop + offsetHeight >= scrollHeight;

    const shouldShowScrollButton = canScroll && !atAccountListBottom;

    this.setState({ shouldShowScrollButton });
  };

  onScroll = debounce(this.setShouldShowScrollButton, 25);

  handleScrollDown = (e) => {
    e.stopPropagation();

    const { scrollHeight } = this.accountsRef;
    this.accountsRef.scroll({ left: 0, top: scrollHeight, behavior: 'smooth' });

    this.setShouldShowScrollButton();
  };

  renderScrollButton() {
    const { shouldShowScrollButton } = this.state;

    return (
      shouldShowScrollButton && (
        <div
          className="account-menu__scroll-button"
          onClick={this.handleScrollDown}
        >
          <i className="fa fa-angle-down" title="scroll down" />
        </div>
      )
    );
  }

  render() {
    const t = this.context;
    const {
      shouldShowAccountsSearch,
      isAccountMenuOpen,
      toggleAccountMenu,
      lockEcfWallet,
      navigate,
    } = this.props;

    if (!isAccountMenuOpen) {
      return null;
    }

    return (
      <div className="account-menu">
        <div className="account-menu__close-area" onClick={toggleAccountMenu} />
        <AccountMenuItem className="account-menu__header">
          {t('myAccounts')}
          <button
            className="account-menu__lock-button"
            onClick={() => {
              lockEcfWallet();
              navigate(DEFAULT_ROUTE);
            }}
          >
            {t('lock')}
          </button>
        </AccountMenuItem>
        <div className="account-menu__divider" />
        <div className="account-menu__accounts-container">
          {shouldShowAccountsSearch ? this.renderAccountsSearch() : null}
          <div
            className="account-menu__accounts"
            onScroll={this.onScroll}
            ref={(ref) => {
              this.accountsRef = ref;
            }}
          >
            {this.renderAccounts()}
          </div>
          {this.renderScrollButton()}
        </div>
        <div className="account-menu__divider" />
        <AccountMenuItem
          onClick={() => {
            toggleAccountMenu();
            navigate(NEW_ACCOUNT_ROUTE);
          }}
          icon={<i className="fa fa-plus account-menu__item-icon" />}
          text={t('createAccount')}
        />
        <AccountMenuItem
          onClick={() => {
            toggleAccountMenu();
            navigate(IMPORT_ACCOUNT_ROUTE);
          }}
          icon={<i className="fa fa-arrow-down account-menu__item-icon" />}
          text={t('importAccount')}
        />
        <AccountMenuItem
          onClick={() => {
            toggleAccountMenu();
            if (getEnvironmentType() === ENVIRONMENT_TYPE_POPUP) {
              global.platform.openExtensionInBrowser(CONNECT_HARDWARE_ROUTE);
            } else {
              navigate(CONNECT_HARDWARE_ROUTE);
            }
          }}
          icon={<i className="fa fa-usb account-menu__item-icon" />}
          text={t('connectHardwareWallet')}
        />
        <div className="account-menu__divider" />
        <AccountMenuItem
          onClick={() => {
            toggleAccountMenu();
            navigate(ABOUT_US_ROUTE);
          }}
          icon={<i className="fa fa-info-circle account-menu__item-icon" />}
          text={t('infoHelp')}
        />
        <AccountMenuItem
          onClick={() => {
            toggleAccountMenu();
            navigate(SETTINGS_ROUTE);
          }}
          icon={<i className="fa fa-sliders account-menu__item-icon" />}
          text={t('settings')}
        />
      </div>
    );
  }
}
