import PropTypes from 'prop-types';
import React, { PureComponent } from 'react';

import { I18nContext } from '../../../../contexts/i18n';
import Button from '../../../ui/button';

export default class SignatureRequestFooter extends PureComponent {
  static propTypes = {
    cancelAction: PropTypes.func.isRequired,
    signAction: PropTypes.func.isRequired,
    signDisabled: PropTypes.bool,
  };

  static contextType = I18nContext;

  render() {
    const { cancelAction, signAction, signDisabled } = this.props;
    return (
      <div className="signature-request-footer">
        <Button onClick={cancelAction} type="default" large>
          {this.context('cancel')}
        </Button>
        <Button
          onClick={signAction}
          type="primary"
          large
          disabled={signDisabled}
          data-testid="signature-request-sign"
        >
          {this.context('sign')}
        </Button>
      </div>
    );
  }
}
