import React, { Component } from 'react';

import Dropdown from '../../../components/ui/dropdown';
import { I18nContext } from '../../../contexts/i18n';
import { getHelpUrl } from '../../../helpers/constants/help';
import JsonImportView from './json';
import PrivateKeyImportView from './private-key';

// Subviews

export default class AccountImportSubview extends Component {
  static contextType = I18nContext;

  state = {};

  getMenuItemTexts() {
    return [this.context('privateKey'), this.context('jsonFile')];
  }

  renderImportView() {
    const { type } = this.state;
    const menuItems = this.getMenuItemTexts();
    const current = type || menuItems[0];

    switch (current) {
      case this.context('privateKey'):
        return <PrivateKeyImportView />;
      case this.context('jsonFile'):
        return <JsonImportView />;
      default:
        return <JsonImportView />;
    }
  }

  render() {
    const menuItems = this.getMenuItemTexts();
    const { type } = this.state;

    return (
      <div className="new-account-import-form">
        <div className="new-account-import-disclaimer">
          <span>{this.context('importAccountMsg')}</span>
          <a
            style={{
              color: 'inherit',
              textDecoration: 'underline',
            }}
            href={getHelpUrl('imported-accounts')}
            target="_blank"
            rel="noopener noreferrer"
          >
            {this.context('here')}
          </a>
        </div>
        <div className="new-account-import-form__select-section">
          <div className="new-account-import-form__select-label">
            {this.context('selectType')}
          </div>
          <Dropdown
            className="new-account-import-form__select"
            options={menuItems.map((text) => ({ value: text }))}
            selectedOption={type || menuItems[0]}
            onChange={(value) => {
              this.setState({ type: value });
            }}
          />
        </div>
        {this.renderImportView()}
      </div>
    );
  }
}
