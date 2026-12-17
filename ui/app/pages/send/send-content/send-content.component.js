import PropTypes from 'prop-types';
import React, { Component } from 'react';

import Dialog from '../../../components/ui/dialog';
import PageContainerContent from '../../../components/ui/page-container/page-container-content.component';
import { I18nContext } from '../../../contexts/i18n';
import SendAmountRow from './send-amount-row';
import SendAssetRow from './send-asset-row';
import SendGasRow from './send-gas-row';
import SendHexDataRow from './send-hex-data-row';

export default class SendContent extends Component {
  static contextType = I18nContext;

  static propTypes = {
    updateGas: PropTypes.func,
    showAddToAddressBookModal: PropTypes.func,
    showHexData: PropTypes.bool,
    contact: PropTypes.object,
    isOwnedAccount: PropTypes.bool,
  };

  updateGas = (updateData) => this.props.updateGas(updateData);

  render() {
    return (
      <PageContainerContent>
        <div className="send-v2__form">
          {this.maybeRenderAddContact()}
          <SendAssetRow />
          <SendAmountRow updateGas={this.updateGas} />
          <SendGasRow />
          {this.props.showHexData && (
            <SendHexDataRow updateGas={this.updateGas} />
          )}
        </div>
      </PageContainerContent>
    );
  }

  maybeRenderAddContact() {
    const t = this.context;
    const {
      isOwnedAccount,
      showAddToAddressBookModal,
      contact = {},
    } = this.props;

    if (isOwnedAccount || contact.name) {
      return null;
    }

    return (
      <Dialog
        type="message"
        className="send__dialog"
        onClick={showAddToAddressBookModal}
      >
        {t('newAccountDetectedDialogMessage')}
      </Dialog>
    );
  }
}
