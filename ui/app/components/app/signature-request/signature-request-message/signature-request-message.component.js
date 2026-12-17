import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { PureComponent } from 'react';

import { I18nContext } from '../../../../contexts/i18n';

export default class SignatureRequestMessage extends PureComponent {
  static propTypes = {
    data: PropTypes.object.isRequired,
  };

  static contextType = I18nContext;

  renderNode(data) {
    return (
      <div className="signature-request-message--node">
        {Object.entries(data).map(([label, value], i) => (
          <div
            className={classnames('signature-request-message--node', {
              'signature-request-message--node-leaf':
                typeof value !== 'object' || value === null,
            })}
            key={i}
          >
            <span className="signature-request-message--node-label">
              {label}:{' '}
            </span>
            {typeof value === 'object' && value !== null ? (
              this.renderNode(value)
            ) : (
              <span className="signature-request-message--node-value">
                {value === null ? 'null' : String(value)}
              </span>
            )}
          </div>
        ))}
      </div>
    );
  }

  render() {
    const { data } = this.props;

    return (
      <div className="signature-request-message">
        <div className="signature-request-message__title">
          {this.context('signatureRequest1')}
        </div>
        <div className="signature-request-message--root">
          <div className="signature-request-message__type-title">
            {this.context('signatureRequest1')}
          </div>
          {this.renderNode(data)}
        </div>
      </div>
    );
  }
}
