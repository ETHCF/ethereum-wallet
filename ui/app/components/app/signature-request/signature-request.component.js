import PropTypes from 'prop-types';
import React, { PureComponent } from 'react';

import { ENVIRONMENT_TYPE_NOTIFICATION } from '../../../../../app/scripts/lib/enums';
import { getSignedTypedData } from '../../../../../app/scripts/lib/signed-typed-data';
import { getEnvironmentType } from '../../../../../app/scripts/lib/util';
import { I18nContext } from '../../../contexts/i18n';
import Identicon from '../../ui/identicon';
import SecurityAlerts, { getAlertAcknowledgement } from '../security-alerts';
import Footer from './signature-request-footer';
import Header from './signature-request-header';
import Message from './signature-request-message';

export default class SignatureRequest extends PureComponent {
  static propTypes = {
    txData: PropTypes.object.isRequired,
    fromAccount: PropTypes.shape({
      address: PropTypes.string.isRequired,
      balance: PropTypes.string,
      name: PropTypes.string,
    }).isRequired,

    clearConfirmTransaction: PropTypes.func.isRequired,
    cancel: PropTypes.func.isRequired,
    sign: PropTypes.func.isRequired,
  };

  static contextType = I18nContext;

  state = {
    alertsAcknowledged: false,
  };

  alertAcknowledgement() {
    return getAlertAcknowledgement(
      this.props.txData.securityAlerts,
      this.state.alertsAcknowledged,
      (alertsAcknowledged) => this.setState({ alertsAcknowledged }),
    );
  }

  componentDidMount() {
    if (getEnvironmentType() === ENVIRONMENT_TYPE_NOTIFICATION) {
      window.addEventListener('beforeunload', this.handleBeforeUnload);
    }
  }

  componentWillUnmount() {
    this.removeBeforeUnload();
  }

  removeBeforeUnload = () => {
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
  };

  handleBeforeUnload = (event) => {
    this.props.clearConfirmTransaction();
    this.handleCancel(event);
  };

  handleCancel = (event) => {
    this.removeBeforeUnload();
    return this.props.cancel(event);
  };

  handleSign = (event) => {
    if (this.alertAcknowledgement().needsAcknowledgement) {
      return undefined;
    }
    // Approval can close this popup before the hardware wallet returns a signature.
    this.removeBeforeUnload();
    return this.props.sign(event);
  };

  render() {
    const {
      fromAccount,
      txData: {
        msgParams: { data, origin },
      },
    } = this.props;
    const { address: fromAddress } = fromAccount;
    const typedData = JSON.parse(data);
    const { primaryType, types } = typedData;
    // Show only what the signature covers.
    const { domain, message } = getSignedTypedData(typedData);
    const { needsAcknowledgement, alertsProps } = this.alertAcknowledgement();

    return (
      <div className="signature-request page-container">
        <Header fromAccount={fromAccount} />
        <SecurityAlerts {...alertsProps} />
        <div className="signature-request-content">
          <div className="signature-request-content__title">
            {this.context('sigRequest')}
          </div>
          <div className="signature-request-content__identicon-container">
            <div className="signature-request-content__identicon-initial">
              {domain.name && domain.name[0]}
            </div>
            <div className="signature-request-content__identicon-border" />
            <Identicon address={fromAddress} diameter={70} />
          </div>
          <div className="signature-request-content__info--bolded">
            {domain.name}
          </div>
          <div className="signature-request-content__info">{origin}</div>
          <div className="signature-request-content__info">{fromAddress}</div>
        </div>
        <section
          className="signature-request-message"
          aria-label="Signing domain"
        >
          <h2>Signing domain</h2>
          <Message data={domain} />
          <p>Message type: {primaryType}</p>
        </section>
        <Message data={message} />
        <details className="signature-request-message">
          <summary>Type definitions</summary>
          <pre>{JSON.stringify(types, null, 2)}</pre>
        </details>
        <Footer
          cancelAction={this.handleCancel}
          signAction={this.handleSign}
          signDisabled={needsAcknowledgement}
        />
      </div>
    );
  }
}
