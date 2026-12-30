import log from 'loglevel';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import PageContainerFooter from '../../../components/ui/page-container/page-container-footer';
import { I18nContext } from '../../../contexts/i18n';
import { CONFIRM_TRANSACTION_ROUTE } from '../../../helpers/constants/routes';

export default class SendFooter extends Component {
  static propTypes = {
    addToAddressBookIfNew: PropTypes.func,
    amount: PropTypes.string,
    data: PropTypes.string,
    clearSend: PropTypes.func,
    editingTransactionId: PropTypes.string,
    from: PropTypes.object,
    gasLimit: PropTypes.string,
    gasPrice: PropTypes.string,
    gasPriceIsCustom: PropTypes.bool,
    gasTotal: PropTypes.string,
    navigate: PropTypes.func,
    inError: PropTypes.bool,
    sendToken: PropTypes.object,
    sign: PropTypes.func,
    to: PropTypes.string,
    toNickname: PropTypes.string,
    toAccounts: PropTypes.array,
    tokenBalance: PropTypes.string,
    unapprovedTxs: PropTypes.object,
    update: PropTypes.func,
    gasIsLoading: PropTypes.bool,
    mostRecentOverviewPage: PropTypes.string.isRequired,
  };

  static contextType = I18nContext;

  onCancel() {
    const { clearSend, navigate, mostRecentOverviewPage } = this.props;
    clearSend();
    navigate(mostRecentOverviewPage);
  }

  submitting = false;

  async onSubmit(event) {
    event.preventDefault();
    // A second click must not make a second transaction.
    if (this.submitting) {
      return;
    }
    this.submitting = true;
    const {
      addToAddressBookIfNew,
      amount,
      data,
      editingTransactionId,
      from: { address: from },
      gasLimit: gas,
      gasPrice,
      gasPriceIsCustom,
      sendToken,
      sign,
      to,
      toNickname,
      unapprovedTxs,
      update,
      toAccounts,
      navigate,
    } = this.props;

    try {
      await addToAddressBookIfNew(to, toAccounts, toNickname);
      const id = await (editingTransactionId
        ? update({
            amount,
            data,
            editingTransactionId,
            from,
            gas,
            gasPrice,
            gasPriceIsCustom,
            sendToken,
            to,
            unapprovedTxs,
          })
        : sign({
            data,
            sendToken,
            to,
            amount,
            from,
            gas,
            gasPrice,
            gasPriceIsCustom,
          }));
      navigate(
        id ? `${CONFIRM_TRANSACTION_ROUTE}/${id}` : CONFIRM_TRANSACTION_ROUTE,
      );
    } catch (error) {
      // No transaction was made, so stay on the form instead of showing
      // another one that is waiting for approval.
      log.error(error);
    } finally {
      this.submitting = false;
    }
  }

  formShouldBeDisabled() {
    const {
      data,
      inError,
      sendToken,
      tokenBalance,
      gasTotal,
      to,
      gasLimit,
      gasIsLoading,
    } = this.props;
    const missingTokenBalance = sendToken && !tokenBalance;
    // gasLimit is hex, with or without a prefix
    const gasLimitTooLow = parseInt(gasLimit, 16) < 21000;
    const shouldBeDisabled =
      inError ||
      !gasTotal ||
      missingTokenBalance ||
      !(data || to) ||
      gasLimitTooLow ||
      gasIsLoading;
    return shouldBeDisabled;
  }

  render() {
    return (
      <PageContainerFooter
        onCancel={() => this.onCancel()}
        onSubmit={(e) => this.onSubmit(e)}
        disabled={this.formShouldBeDisabled()}
      />
    );
  }
}
