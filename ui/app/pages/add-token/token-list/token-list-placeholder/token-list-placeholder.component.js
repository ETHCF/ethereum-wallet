import React, { Component } from 'react';

import Button from '../../../../components/ui/button';
import { I18nContext } from '../../../../contexts/i18n';
import { getHelpUrl } from '../../../../helpers/constants/help';

export default class TokenListPlaceholder extends Component {
  static contextType = I18nContext;

  render() {
    return (
      <div className="token-list-placeholder">
        <img src="images/tokensearch.svg" />
        <div className="token-list-placeholder__text">
          {this.context('addAcquiredTokens')}
        </div>
        <Button
          type="link"
          className="token-list-placeholder__link"
          href={getHelpUrl('add-tokens')}
          target="_blank"
          rel="noopener noreferrer"
        >
          {this.context('learnMore')}
        </Button>
      </div>
    );
  }
}
