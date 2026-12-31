import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import Button from '../../../components/ui/button';
import LogoKeystone from '../../../components/ui/logo/logo-keystone';
import LogoLedger from '../../../components/ui/logo/logo-ledger';
import LogoTrezor from '../../../components/ui/logo/logo-trezor';
import { I18nContext } from '../../../contexts/i18n';

export default class SelectHardware extends Component {
  static contextType = I18nContext;

  static propTypes = {
    connectToHardwareWallet: PropTypes.func.isRequired,
    browserSupported: PropTypes.bool.isRequired,
  };

  state = {
    selectedDevice: null,
  };

  connect = () => {
    if (this.state.selectedDevice) {
      this.props.connectToHardwareWallet(this.state.selectedDevice);
    }
    return null;
  };

  renderConnectToTrezorButton() {
    return (
      <button
        className={classnames('hw-connect__btn', {
          selected: this.state.selectedDevice === 'trezor',
        })}
        onClick={(_) => this.setState({ selectedDevice: 'trezor' })}
      >
        <LogoTrezor className="hw-connect__btn__img" ariaLabel="Trezor" />
      </button>
    );
  }

  renderConnectToLedgerButton() {
    return (
      <button
        className={classnames('hw-connect__btn', {
          selected: this.state.selectedDevice === 'ledger',
        })}
        onClick={(_) => this.setState({ selectedDevice: 'ledger' })}
      >
        <LogoLedger className="hw-connect__btn__img" ariaLabel="Ledger" />
      </button>
    );
  }

  renderConnectToKeystoneButton() {
    return (
      <button
        className={classnames('hw-connect__btn', {
          selected: this.state.selectedDevice === 'keystone',
        })}
        onClick={(_) => this.setState({ selectedDevice: 'keystone' })}
      >
        <LogoKeystone className="hw-connect__btn__img" ariaLabel="Keystone" />
      </button>
    );
  }

  renderButtons() {
    return (
      <>
        <div className="hw-connect__btn-wrapper">
          {this.renderConnectToLedgerButton()}
          {this.renderConnectToTrezorButton()}
          {this.renderConnectToKeystoneButton()}
        </div>
        <Button
          type="primary"
          large
          className="hw-connect__connect-btn"
          onClick={this.connect}
          disabled={!this.state.selectedDevice}
        >
          {this.context('connect')}
        </Button>
      </>
    );
  }

  renderUnsupportedBrowser() {
    return (
      <div className="new-external-account-form unsupported-browser">
        <div className="hw-connect">
          <h3 className="hw-connect__title">
            {this.context('browserNotSupported')}
          </h3>
          <p className="hw-connect__msg">
            {this.context('chromeRequiredForHardwareWallets')}
          </p>
        </div>
        <Button
          type="primary"
          large
          onClick={() =>
            global.platform.openTab({
              url: 'https://google.com/chrome',
            })
          }
        >
          {this.context('downloadGoogleChrome')}
        </Button>
      </div>
    );
  }

  renderHeader() {
    return (
      <div className="hw-connect__header">
        <h3 className="hw-connect__header__title">
          {this.context('hardwareWallets')}
        </h3>
        <p className="hw-connect__header__msg">
          {this.context('hardwareWalletsMsg')}
        </p>
      </div>
    );
  }

  getStoreLinks() {
    const storeLink = (name, href) => (
      <a
        key={name}
        className="hw-connect__get-hw__link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
      >
        {name}
      </a>
    );

    return (
      <div className="hw-connect__get-hw__msg">
        {this.context('orderOneHere', [
          storeLink('Trezor', 'https://shop.trezor.io/'),
          storeLink('Ledger', 'https://shop.ledger.com/'),
          storeLink('Keystone', 'https://keyst.one/'),
        ])}
      </div>
    );
  }

  renderTrezorAffiliateLink() {
    return (
      <div className="hw-connect__get-hw">
        <p className="hw-connect__get-hw__msg">
          {this.context('dontHaveAHardwareWallet')}
        </p>
        {this.getStoreLinks()}
      </div>
    );
  }

  renderTutorialSteps() {
    const steps = [
      {
        title: this.context('step1HardwareWallet'),
        message: this.context('step1HardwareWalletMsg'),
      },
      {
        title: this.context('step2HardwareWallet'),
        message: this.context('step2HardwareWalletMsg'),
      },
      {
        title: this.context('step3HardwareWallet'),
        message: this.context('step3HardwareWalletMsg'),
      },
    ];

    return (
      <div className="hw-tutorial">
        {steps.map((step, index) => (
          <div className="hw-connect" key={index}>
            <h3 className="hw-connect__title">{step.title}</h3>
            <p className="hw-connect__msg">{step.message}</p>
          </div>
        ))}
      </div>
    );
  }

  renderFooter() {
    return (
      <div className="hw-connect__footer">
        <h3 className="hw-connect__footer__title">
          {this.context('readyToConnect')}
        </h3>
        {this.renderButtons()}
        <p className="hw-connect__footer__msg">
          {this.context('havingTroubleConnecting')}
          <a
            className="hw-connect__footer__link"
            href="https://github.com/ETHCF/ethereum-wallet/issues/"
            target="_blank"
            rel="noopener noreferrer"
          >
            {this.context('getHelp')}
          </a>
        </p>
      </div>
    );
  }

  renderConnectScreen() {
    return (
      <div className="new-external-account-form">
        {this.renderHeader()}
        {this.renderButtons()}
        {this.renderTrezorAffiliateLink()}
        {this.renderTutorialSteps()}
        {this.renderFooter()}
      </div>
    );
  }

  render() {
    if (this.props.browserSupported) {
      return this.renderConnectScreen();
    }
    return this.renderUnsupportedBrowser();
  }
}
