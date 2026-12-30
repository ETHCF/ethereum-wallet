import * as ethUtil from '@ethereumjs/util';
import PropTypes from 'prop-types';
import React, { Component } from 'react';

import PageContainer from '../../components/ui/page-container';
import { Tabs, Tab } from '../../components/ui/tabs';
import TextField from '../../components/ui/text-field';
import { I18nContext } from '../../contexts/i18n';
import { CONFIRM_ADD_TOKEN_ROUTE } from '../../helpers/constants/routes';
import { tokenInfoGetter } from '../../helpers/utils/token-util';
import { checkExistingAddresses } from '../../helpers/utils/util';
import TokenList from './token-list';
import TokenSearch from './token-search';

const emptyAddr = '0x0000000000000000000000000000000000000000';

class AddToken extends Component {
  static contextType = I18nContext;

  static propTypes = {
    navigate: PropTypes.func,
    setPendingTokens: PropTypes.func,
    pendingTokens: PropTypes.object,
    clearPendingTokens: PropTypes.func,
    tokens: PropTypes.array,
    identities: PropTypes.object,
    mostRecentOverviewPage: PropTypes.string.isRequired,
  };

  state = {
    customAddress: '',
    customSymbol: '',
    customDecimals: 0,
    searchResults: [],
    selectedTokens: {},
    tokenSelectorError: null,
    customAddressError: null,
    customSymbolError: null,
    customDecimalsError: null,
    autoFilled: false,
    forceEditSymbol: false,
    lookingUpToken: false,
  };

  // The address whose details are wanted. An answer for any other is stale.
  lookupAddress = null;

  componentDidMount() {
    this.tokenInfoGetter = tokenInfoGetter();
    const { pendingTokens = {} } = this.props;
    const pendingTokenKeys = Object.keys(pendingTokens);

    if (pendingTokenKeys.length > 0) {
      let selectedTokens = {};
      let customToken = {};

      pendingTokenKeys.forEach((tokenAddress) => {
        const token = pendingTokens[tokenAddress];
        const { isCustom } = token;

        if (isCustom) {
          customToken = { ...token };
        } else {
          selectedTokens = { ...selectedTokens, [tokenAddress]: { ...token } };
        }
      });

      const {
        address: customAddress = '',
        symbol: customSymbol = '',
        decimals: customDecimals = 0,
      } = customToken;

      this.setState({
        selectedTokens,
        customAddress,
        customSymbol,
        customDecimals,
      });
    }
  }

  handleToggleToken(token) {
    const { address } = token;
    const { selectedTokens = {} } = this.state;
    const selectedTokensCopy = { ...selectedTokens };

    if (Reflect.has(selectedTokensCopy, address)) {
      delete selectedTokensCopy[address];
    } else {
      selectedTokensCopy[address] = token;
    }

    this.setState({
      selectedTokens: selectedTokensCopy,
      tokenSelectorError: null,
    });
  }

  hasError() {
    const {
      tokenSelectorError,
      customAddressError,
      customSymbolError,
      customDecimalsError,
    } = this.state;

    return (
      tokenSelectorError ||
      customAddressError ||
      customSymbolError ||
      customDecimalsError
    );
  }

  hasSelected() {
    const { customAddress = '', selectedTokens = {} } = this.state;
    return customAddress || Object.keys(selectedTokens).length > 0;
  }

  handleNext() {
    if (this.hasError() || this.state.lookingUpToken) {
      return;
    }

    if (!this.hasSelected()) {
      this.setState({ tokenSelectorError: this.context('mustSelectOne') });
      return;
    }

    const { setPendingTokens, navigate } = this.props;
    const {
      customAddress: address,
      customSymbol: symbol,
      customDecimals: decimals,
      selectedTokens,
    } = this.state;

    const customToken = {
      address,
      symbol,
      decimals,
    };

    setPendingTokens({ customToken, selectedTokens });
    navigate(CONFIRM_ADD_TOKEN_ROUTE);
  }

  async attemptToAutoFillTokenParams(address) {
    this.lookupAddress = address;
    // Until the answer arrives, the fields may hold another token's details.
    this.setState({
      lookingUpToken: true,
      customSymbol: '',
      customDecimals: 0,
      customSymbolError: null,
      customDecimalsError: null,
    });
    const { symbol = '', decimals = 0 } = await this.tokenInfoGetter(address);
    if (this.lookupAddress !== address) {
      return;
    }

    const autoFilled = Boolean(symbol && decimals);
    this.setState({ autoFilled, lookingUpToken: false });
    this.handleCustomSymbolChange(symbol || '');
    // The bundled token list has decimals as numbers.
    this.handleCustomDecimalsChange(String(decimals));
  }

  handleCustomAddressChange(value) {
    const customAddress = value.trim();
    this.lookupAddress = null;
    this.setState({
      customAddress,
      lookingUpToken: false,
      customAddressError: null,
      tokenSelectorError: null,
      autoFilled: false,
    });

    const isValidAddress = ethUtil.isValidAddress(customAddress);
    const standardAddress = ethUtil.addHexPrefix(customAddress).toLowerCase();

    switch (true) {
      case !isValidAddress:
        this.setState({
          customAddressError: this.context('invalidAddress'),
          customSymbol: '',
          customDecimals: 0,
          customSymbolError: null,
          customDecimalsError: null,
        });

        break;
      case Boolean(this.props.identities[standardAddress]):
        this.setState({
          customAddressError: this.context('personalAddressDetected'),
        });

        break;
      case checkExistingAddresses(customAddress, this.props.tokens):
        this.setState({
          customAddressError: this.context('tokenAlreadyAdded'),
        });

        break;
      default:
        if (customAddress !== emptyAddr) {
          this.attemptToAutoFillTokenParams(customAddress);
        }
    }
  }

  handleCustomSymbolChange(value) {
    const customSymbol = value.trim();
    const symbolLength = customSymbol.length;
    let customSymbolError = null;

    if (symbolLength <= 0 || symbolLength >= 12) {
      customSymbolError = this.context('symbolBetweenZeroTwelve');
    }

    this.setState({ customSymbol, customSymbolError });
  }

  handleCustomDecimalsChange(value) {
    const customDecimals = value.trim();
    const validDecimals =
      customDecimals !== null &&
      customDecimals !== '' &&
      customDecimals >= 0 &&
      customDecimals <= 36;
    let customDecimalsError = null;

    if (!validDecimals) {
      customDecimalsError = this.context('decimalsMustZerotoTen');
    }

    this.setState({ customDecimals, customDecimalsError });
  }

  renderCustomTokenForm() {
    const {
      customAddress,
      customSymbol,
      customDecimals,
      customAddressError,
      customSymbolError,
      customDecimalsError,
      autoFilled,
      forceEditSymbol,
    } = this.state;

    return (
      <div className="add-token__custom-token-form">
        <TextField
          id="custom-address"
          label={this.context('tokenContractAddress')}
          type="text"
          value={customAddress}
          onChange={(e) => this.handleCustomAddressChange(e.target.value)}
          error={customAddressError}
          fullWidth
          margin="normal"
        />
        <TextField
          id="custom-symbol"
          label={
            <div className="add-token__custom-symbol__label-wrapper">
              <span className="add-token__custom-symbol__label">
                {this.context('tokenSymbol')}
              </span>
              {autoFilled && !forceEditSymbol && (
                <div
                  className="add-token__custom-symbol__edit"
                  onClick={() => this.setState({ forceEditSymbol: true })}
                >
                  {this.context('edit')}
                </div>
              )}
            </div>
          }
          type="text"
          value={customSymbol}
          onChange={(e) => this.handleCustomSymbolChange(e.target.value)}
          error={customSymbolError}
          fullWidth
          margin="normal"
          disabled={autoFilled && !forceEditSymbol}
        />
        <TextField
          id="custom-decimals"
          label={this.context('decimal')}
          type="number"
          value={customDecimals}
          onChange={(e) => this.handleCustomDecimalsChange(e.target.value)}
          error={customDecimalsError}
          fullWidth
          margin="normal"
          disabled={autoFilled}
        />
      </div>
    );
  }

  renderSearchToken() {
    const { tokenSelectorError, selectedTokens, searchResults } = this.state;

    return (
      <div className="add-token__search-token">
        <TokenSearch
          onSearch={({ results = [] }) =>
            this.setState({ searchResults: results })
          }
          error={tokenSelectorError}
        />
        <div className="add-token__token-list">
          <TokenList
            results={searchResults}
            selectedTokens={selectedTokens}
            onToggleToken={(token) => this.handleToggleToken(token)}
          />
        </div>
      </div>
    );
  }

  renderTabs() {
    return (
      <Tabs>
        <Tab name={this.context('search')}>{this.renderSearchToken()}</Tab>
        <Tab name={this.context('customToken')}>
          {this.renderCustomTokenForm()}
        </Tab>
      </Tabs>
    );
  }

  render() {
    const { navigate, clearPendingTokens, mostRecentOverviewPage } = this.props;

    return (
      <PageContainer
        title={this.context('addTokens')}
        tabsComponent={this.renderTabs()}
        onSubmit={() => this.handleNext()}
        disabled={
          Boolean(this.hasError()) ||
          !this.hasSelected() ||
          this.state.lookingUpToken
        }
        onCancel={() => {
          clearPendingTokens();
          navigate(mostRecentOverviewPage);
        }}
      />
    );
  }
}

export default AddToken;
