import { debounce } from 'lodash';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import { I18nContext } from '../../contexts/i18n';
import SendContent from './send-content';
import AddRecipient from './send-content/add-recipient';
import {
  getToWarningObject,
  getToErrorObject,
} from './send-content/add-recipient/add-recipient';
import EnsInput from './send-content/add-recipient/ens-input';
import { calcMaxAmount } from './send-content/send-amount-row/amount-max-button/amount-max-button.utils';
import SendFooter from './send-footer';
import SendHeader from './send-header';
import {
  getAmountErrorObject,
  getGasFeeErrorObject,
  getToAddressForGasUpdate,
  doesAmountErrorRequireUpdate,
} from './send.utils';

export default class SendTransactionScreen extends Component {
  static propTypes = {
    addressBook: PropTypes.arrayOf(PropTypes.object),
    amount: PropTypes.string,
    blockGasLimit: PropTypes.string,
    editingTransactionId: PropTypes.string,
    fetchBasicGasEstimates: PropTypes.func.isRequired,
    from: PropTypes.object,
    gasLimit: PropTypes.string,
    gasPrice: PropTypes.string,
    gasTotal: PropTypes.string,
    hasHexData: PropTypes.bool,
    hexData: PropTypes.string,
    maxModeOn: PropTypes.bool,
    navigate: PropTypes.func,
    network: PropTypes.string,
    resetSendState: PropTypes.func.isRequired,
    selectedAddress: PropTypes.string,
    sendToken: PropTypes.object,
    showHexData: PropTypes.bool,
    to: PropTypes.string,
    toNickname: PropTypes.string,
    tokens: PropTypes.array,
    tokenBalance: PropTypes.string,
    tokenContract: PropTypes.object,
    updateAndSetGasLimit: PropTypes.func.isRequired,
    updateSendEnsResolution: PropTypes.func.isRequired,
    updateSendEnsResolutionError: PropTypes.func.isRequired,
    updateSendAmount: PropTypes.func,
    updateSendErrors: PropTypes.func.isRequired,
    updateSendTo: PropTypes.func.isRequired,
    updateSendTokenBalance: PropTypes.func.isRequired,
    updateToNicknameIfNecessary: PropTypes.func.isRequired,
  };

  static contextType = I18nContext;

  state = {
    query: '',
    toError: null,
    toWarning: null,
  };

  constructor(props) {
    super(props);
    this.dValidate = debounce(this.validate, 1000);
  }

  componentDidUpdate(prevProps) {
    const {
      from: { address, balance },
      gasTotal,
      maxModeOn,
      network,
      sendToken,
      tokenBalance,
      updateSendAmount,
      updateSendErrors,
      updateSendTokenBalance,
      tokenContract,
      to,
      toNickname,
      addressBook,
      updateToNicknameIfNecessary,
    } = this.props;

    let { amount } = this.props;
    let updateGas = false;
    const {
      from: { balance: prevBalance },
      gasTotal: prevGasTotal,
      tokenBalance: prevTokenBalance,
      network: prevNetwork,
      sendToken: prevSendToken,
    } = prevProps;

    const uninitialized = [prevBalance, prevGasTotal].every((n) => n === null);

    const amountErrorRequiresUpdate = doesAmountErrorRequireUpdate({
      balance,
      gasTotal,
      prevBalance,
      prevGasTotal,
      prevTokenBalance,
      sendToken,
      tokenBalance,
    });

    if (amountErrorRequiresUpdate) {
      // Max follows the fee and the balance.
      if (maxModeOn && gasTotal && balance && (!sendToken || tokenBalance)) {
        amount = calcMaxAmount({ balance, gasTotal, sendToken, tokenBalance });
        updateSendAmount(amount);
      }
      const amountErrorObject = getAmountErrorObject({
        amount,
        balance,
        gasTotal,
        sendToken,
        tokenBalance,
      });
      const gasFeeErrorObject = sendToken
        ? getGasFeeErrorObject({
            balance,
            gasTotal,
            sendToken,
          })
        : { gasFee: null };
      updateSendErrors(Object.assign(amountErrorObject, gasFeeErrorObject));
    }

    if (!uninitialized) {
      if (network !== prevNetwork && network !== 'loading') {
        updateSendTokenBalance({
          sendToken,
          tokenContract,
          address,
        });
        updateToNicknameIfNecessary(to, toNickname, addressBook);
        updateGas = true;
      }
    }

    const prevTokenAddress = prevSendToken && prevSendToken.address;
    const sendTokenAddress = sendToken && sendToken.address;

    if (sendTokenAddress && prevTokenAddress !== sendTokenAddress) {
      this.updateSendToken();
      updateGas = true;
    }

    // All input methods commit a recipient here, including ENS and contacts.
    // A changed recipient also invalidates the limit of an edited transfer.
    if (to && to !== prevProps.to) {
      this.updateGas({ to });
    } else if (updateGas) {
      this.updateGas();
    }
  }

  componentDidMount() {
    // eslint-disable-next-line promise/catch-or-return -- fire-and-forget from componentDidMount; adding a catch would swallow errors
    this.props.fetchBasicGasEstimates().then(() => {
      this.updateGas();
      return undefined;
    });
  }

  UNSAFE_componentWillMount() {
    this.updateSendToken();
  }

  componentWillUnmount() {
    this.props.resetSendState();
  }

  onRecipientInputChange = (query) => {
    if (query) {
      this.dValidate(query);
    } else {
      this.validate(query);
    }

    this.setState({
      query,
    });
  };

  validate(query) {
    const { hasHexData, tokens, sendToken, network } = this.props;

    if (!query) {
      this.setState({ toError: '', toWarning: '' });
      return;
    }

    const toErrorObject = getToErrorObject(query, hasHexData, network);
    const toWarningObject = getToWarningObject(query, tokens, sendToken);

    this.setState({
      toError: toErrorObject.to,
      toWarning: toWarningObject.to,
    });
  }

  updateSendToken() {
    const {
      from: { address },
      sendToken,
      tokenContract,
      updateSendTokenBalance,
    } = this.props;

    updateSendTokenBalance({
      sendToken,
      tokenContract,
      address,
    });
  }

  updateGas({ to: updatedToAddress, amount: value, data } = {}) {
    const {
      amount,
      blockGasLimit,
      editingTransactionId,
      gasLimit,
      gasPrice,
      selectedAddress,
      sendToken,
      to: currentToAddress,
      updateAndSetGasLimit,
    } = this.props;

    updateAndSetGasLimit({
      blockGasLimit,
      editingTransactionId: updatedToAddress ? undefined : editingTransactionId,
      gasLimit,
      gasPrice,
      selectedAddress,
      sendToken,
      to: getToAddressForGasUpdate(updatedToAddress, currentToAddress),
      value: value || amount,
      data: data ?? this.props.hexData,
    });
  }

  render() {
    const { navigate, to } = this.props;
    let content;

    if (to) {
      content = this.renderSendContent();
    } else {
      content = this.renderAddRecipient();
    }

    return (
      <div className="page-container">
        <SendHeader navigate={navigate} />
        {this.renderInput()}
        {content}
      </div>
    );
  }

  renderInput() {
    return (
      <EnsInput
        className="send__to-row"
        onChange={this.onRecipientInputChange}
        onValidAddressTyped={(address) => this.props.updateSendTo(address, '')}
        onPaste={(text) => this.props.updateSendTo(text)}
        onReset={() => this.props.updateSendTo('', '')}
        updateEnsResolution={this.props.updateSendEnsResolution}
        updateEnsResolutionError={this.props.updateSendEnsResolutionError}
      />
    );
  }

  renderAddRecipient() {
    const { toError, toWarning } = this.state;

    return (
      <AddRecipient
        query={this.state.query}
        toError={toError}
        toWarning={toWarning}
      />
    );
  }

  renderSendContent() {
    const { navigate, showHexData } = this.props;

    return [
      <SendContent
        key="send-content"
        updateGas={({ to, amount, data } = {}) =>
          this.updateGas({ to, amount, data })
        }
        showHexData={showHexData}
      />,
      <SendFooter key="send-footer" navigate={navigate} />,
    ];
  }
}
