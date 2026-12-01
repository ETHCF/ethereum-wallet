import PropTypes from 'prop-types';
import React, { Component, createRef } from 'react';

import getAccountLink from '../../../../lib/account-link';
import Button from '../../../components/ui/button';
import Dropdown from '../../../components/ui/dropdown';

class AccountList extends Component {
  listRef = createRef();

  sentinelRef = createRef();

  componentDidMount() {
    this.observeSentinel();
  }

  componentDidUpdate(prevProps) {
    // Observing again reports the sentinel's current state, so a page that
    // still leaves the end of the list in view loads the next one. Not after a
    // failed load, which would retry in a loop.
    if (
      prevProps.loadingMore &&
      !this.props.loadingMore &&
      this.props.accounts.length > prevProps.accounts.length
    ) {
      this.disconnectObserver();
    }
    this.observeSentinel();
  }

  componentWillUnmount() {
    this.disconnectObserver();
  }

  scrollsToLoad() {
    return this.props.device.toLowerCase() === 'trezor';
  }

  // Loads the next page once the end of the list scrolls into view.
  observeSentinel() {
    const sentinel = this.sentinelRef.current;
    if (sentinel === this.observedSentinel) {
      return;
    }
    this.disconnectObserver();
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      return;
    }
    this.observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          this.props.loadMore();
        }
      },
      { root: this.listRef.current, rootMargin: '0px 0px 40px 0px' },
    );
    this.observer.observe(sentinel);
    this.observedSentinel = sentinel;
  }

  disconnectObserver() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.observedSentinel = null;
  }

  getHdPaths() {
    return [
      {
        name: `Ledger Live`,
        value: `m/44'/60'/0'/0/0`,
      },
      {
        name: `Legacy (MEW / MyCrypto)`,
        value: `m/44'/60'/0'`,
      },
    ];
  }

  goToNextPage = () => {
    // If we have < 5 accounts, it's restricted by BIP-44
    if (this.props.accounts.length === 5) {
      this.props.getPage(this.props.device, 1, this.props.selectedPath);
    } else {
      this.props.onAccountRestriction();
    }
  };

  goToPreviousPage = () => {
    this.props.getPage(this.props.device, -1, this.props.selectedPath);
  };

  renderHdPathSelector() {
    const { onPathChange, selectedPath } = this.props;

    const options = this.getHdPaths();
    return (
      <div>
        <h3 className="hw-connect__hdPath__title">
          {this.context.t('selectHdPath')}
        </h3>
        <p className="hw-connect__msg">{this.context.t('selectPathHelp')}</p>
        <div className="hw-connect__hdPath">
          <Dropdown
            className="hw-connect__hdPath__select"
            selectedOption={selectedPath}
            options={options}
            onChange={(value) => {
              onPathChange(value);
            }}
          />
        </div>
      </div>
    );
  }

  capitalizeDevice(device) {
    return device.slice(0, 1).toUpperCase() + device.slice(1);
  }

  renderHeader() {
    const { device } = this.props;
    return (
      <div className="hw-connect">
        <h3 className="hw-connect__unlock-title">
          {`${this.context.t('unlock')} ${this.capitalizeDevice(device)}`}
        </h3>
        {device.toLowerCase() === 'ledger' ? this.renderHdPathSelector() : null}
        <h3 className="hw-connect__hdPath__title">
          {this.context.t('selectAccounts')}
        </h3>
        <p className="hw-connect__msg">
          {this.context.t('selectAccountsHelp')}
        </p>
      </div>
    );
  }

  renderAccounts() {
    const { accounts, importedAddresses, selectedAccounts, loadingMore } =
      this.props;
    const scrolls = this.scrollsToLoad();
    return (
      <div
        className={`hw-account-list${scrolls ? ' hw-account-list--scroll' : ''}`}
        ref={this.listRef}
      >
        {accounts.map((account, idx) => {
          const imported = importedAddresses.includes(
            account.address.toLowerCase(),
          );
          return (
            <div className="hw-account-list__item" key={account.address}>
              <div className="hw-account-list__item__checkbox">
                <input
                  type="checkbox"
                  id={`address-${idx}`}
                  value={account.index}
                  onChange={() => this.props.onAccountChange(account.index)}
                  checked={imported || selectedAccounts.includes(account.index)}
                  disabled={imported}
                />
                <label
                  className="hw-account-list__item__label"
                  htmlFor={`address-${idx}`}
                >
                  <span className="hw-account-list__item__index">
                    {account.index + 1}
                  </span>
                  <span className="hw-account-list__item__details">
                    <span className="hw-account-list__item__address">
                      {account.address}
                    </span>
                    <span className="hw-account-list__item__balance">{`${account.balance}`}</span>
                  </span>
                </label>
              </div>
              <a
                className="hw-account-list__item__link"
                href={getAccountLink(account.address, this.props.network)}
                target="_blank"
                rel="noopener noreferrer"
                title={this.context.t('etherscanView')}
              >
                <i className="fa fa-external-link-alt" />
              </a>
            </div>
          );
        })}
        {scrolls && loadingMore ? (
          <div className="hw-account-list__loading">
            {this.context.t('loading')}
          </div>
        ) : null}
        {scrolls ? (
          <div className="hw-account-list__sentinel" ref={this.sentinelRef} />
        ) : null}
      </div>
    );
  }

  renderPagination() {
    return (
      <div className="hw-list-pagination">
        <button
          className="hw-list-pagination__button"
          onClick={this.goToPreviousPage}
        >
          {`< ${this.context.t('prev')}`}
        </button>
        <button
          className="hw-list-pagination__button"
          onClick={this.goToNextPage}
        >
          {`${this.context.t('next')} >`}
        </button>
      </div>
    );
  }

  renderButtons() {
    const disabled = this.props.selectedAccounts.length === 0;

    return (
      <div className="new-external-account-form__buttons">
        <Button
          type="default"
          large
          className="new-external-account-form__button"
          onClick={this.props.onCancel.bind(this)}
        >
          {this.context.t('cancel')}
        </Button>
        <Button
          type="primary"
          large
          className="new-external-account-form__button unlock"
          disabled={disabled}
          onClick={() => this.props.onUnlockAccounts(this.props.device)}
        >
          {this.context.t('unlock')}
        </Button>
      </div>
    );
  }

  renderForgetDevice() {
    return (
      <div className="hw-forget-device-container">
        <a onClick={this.props.onForgetDevice.bind(this, this.props.device)}>
          {this.context.t('forgetDevice')}
        </a>
      </div>
    );
  }

  render() {
    return (
      <div className="new-external-account-form account-list">
        {this.renderHeader()}
        {this.renderAccounts()}
        {this.scrollsToLoad() ? null : this.renderPagination()}
        {this.renderButtons()}
        {this.renderForgetDevice()}
      </div>
    );
  }
}

AccountList.propTypes = {
  onPathChange: PropTypes.func.isRequired,
  selectedPath: PropTypes.string.isRequired,
  device: PropTypes.string.isRequired,
  accounts: PropTypes.array.isRequired,
  onAccountChange: PropTypes.func.isRequired,
  onForgetDevice: PropTypes.func.isRequired,
  getPage: PropTypes.func.isRequired,
  loadMore: PropTypes.func,
  loadingMore: PropTypes.bool,
  network: PropTypes.string,
  selectedAccounts: PropTypes.arrayOf(PropTypes.number).isRequired,
  importedAddresses: PropTypes.arrayOf(PropTypes.string).isRequired,
  onUnlockAccounts: PropTypes.func,
  onCancel: PropTypes.func,
  onAccountRestriction: PropTypes.func,
};

AccountList.contextTypes = {
  t: PropTypes.func,
};

export default AccountList;
