import PropTypes from 'prop-types';
import React, { Component } from 'react';
import { connect } from 'react-redux';
import { compose } from 'redux';

import {
  BUILT_IN_NETWORKS,
  BUILT_IN_NETWORK_TYPES,
} from '../../../../../app/scripts/controllers/network/enums';
import { hasMigratedAccounts } from '../../../../../app/scripts/lib/pq/network-settings';
import { I18nContext } from '../../../contexts/i18n';
import { NETWORKS_ROUTE } from '../../../helpers/constants/routes';
import withRouter from '../../../helpers/higher-order-components/with-router';
import * as actions from '../../../store/actions';
import { Dropdown, DropdownMenuItem } from './components/dropdown';
import NetworkDropdownIcon from './components/network-dropdown-icon';

const MAINNET_TYPES = BUILT_IN_NETWORK_TYPES.filter(
  (type) => !BUILT_IN_NETWORKS[type].testnet,
);
const TESTNET_TYPES = BUILT_IN_NETWORK_TYPES.filter(
  (type) => BUILT_IN_NETWORKS[type].testnet,
);
const DROPDOWN_MENU_ITEM_STYLE = {
  fontSize: '16px',
  lineHeight: '20px',
  padding: '12px 0',
};

// classes from nodes of the toggle element.
const notToggleElementClassnames = [
  'menu-icon',
  'network-name',
  'network-indicator',
  'network-caret',
  'network-component',
];

function mapStateToProps(state) {
  return {
    provider: state.ecfWallet.provider,
    frequentRpcListDetail: state.ecfWallet.frequentRpcListDetail || [],
    networkDropdownOpen: state.appState.networkDropdownOpen,
    postQuantumAccounts: state.ecfWallet.postQuantumAccounts,
    useBuiltInNetworks: state.ecfWallet.useBuiltInNetworks !== false,
  };
}

function mapDispatchToProps(dispatch) {
  return {
    setProviderType: (type) => {
      dispatch(actions.setProviderType(type));
    },
    setRpcTarget: (target, network, ticker, nickname) => {
      dispatch(actions.setRpcTarget(target, network, ticker, nickname));
    },
    delRpcTarget: (target) => {
      dispatch(actions.delRpcTarget(target));
    },
    hideNetworkDropdown: () => dispatch(actions.hideNetworkDropdown()),
    setNetworksTabAddMode: (isInAddMode) =>
      dispatch(actions.setNetworksTabAddMode(isInAddMode)),
  };
}

class NetworkDropdown extends Component {
  static contextType = I18nContext;

  static propTypes = {
    provider: PropTypes.shape({
      nickname: PropTypes.string,
      rpcTarget: PropTypes.string,
      type: PropTypes.string,
      ticker: PropTypes.string,
      chainId: PropTypes.string,
    }).isRequired,
    setProviderType: PropTypes.func.isRequired,
    setRpcTarget: PropTypes.func.isRequired,
    hideNetworkDropdown: PropTypes.func.isRequired,
    setNetworksTabAddMode: PropTypes.func.isRequired,
    frequentRpcListDetail: PropTypes.array.isRequired,
    networkDropdownOpen: PropTypes.bool.isRequired,
    navigate: PropTypes.func.isRequired,
    delRpcTarget: PropTypes.func.isRequired,
    postQuantumAccounts: PropTypes.object,
    useBuiltInNetworks: PropTypes.bool.isRequired,
  };

  handleClick(newProviderType) {
    const { setProviderType } = this.props;

    setProviderType(newProviderType);
  }

  renderItem({ key, onClick, isSelected, icon, name, nameTestId, children }) {
    return (
      <DropdownMenuItem
        key={key}
        closeMenu={() => this.props.hideNetworkDropdown()}
        onClick={onClick}
        style={DROPDOWN_MENU_ITEM_STYLE}
      >
        {isSelected ? (
          <i className="fa fa-check" />
        ) : (
          <div className="network-check__transparent">✓</div>
        )}
        {icon}
        <span
          className="network-name-item"
          data-testid={nameTestId}
          style={{
            color: isSelected
              ? 'var(--color-text-default)'
              : 'var(--color-text-alternative)',
          }}
        >
          {name}
        </span>
        {children}
      </DropdownMenuItem>
    );
  }

  renderCustomOption(provider) {
    const { rpcTarget, type, chainId, ticker, nickname } = provider;

    if (type !== 'rpc') {
      return null;
    }

    return this.renderItem({
      key: rpcTarget,
      onClick: () =>
        this.props.setRpcTarget(rpcTarget, chainId, ticker, nickname),
      isSelected: true,
      icon: <i className="fa fa-question-circle fa-med menu-icon-circle" />,
      name: nickname || rpcTarget,
    });
  }

  renderCommonRpc(rpcListDetail, provider) {
    const reversedRpcListDetail = rpcListDetail.slice().reverse();

    return reversedRpcListDetail.map((entry) => {
      const rpc = entry.rpcUrl;
      const ticker = entry.ticker || 'ETH';
      const nickname = entry.nickname || '';
      const currentRpcTarget =
        provider.type === 'rpc' && rpc === provider.rpcTarget;

      // The current RPC target is rendered by renderCustomOption.
      if (currentRpcTarget) {
        return null;
      }
      const { chainId } = entry;
      return this.renderItem({
        key: `common${rpc}`,
        onClick: () => this.props.setRpcTarget(rpc, chainId, ticker, nickname),
        isSelected: false,
        icon: <i className="fa fa-question-circle fa-med menu-icon-circle" />,
        name: nickname || rpc,
        // A network an account migrated on cannot be removed.
        children: !hasMigratedAccounts(
          entry,
          this.props.postQuantumAccounts,
        ) && (
          <i
            className="fa fa-times delete"
            onClick={(e) => {
              e.stopPropagation();
              this.props.delRpcTarget(rpc);
            }}
          />
        ),
      });
    });
  }

  renderBuiltInNetwork(type) {
    const {
      provider: { type: providerType },
    } = this.props;
    const { name, color } = BUILT_IN_NETWORKS[type];
    const isSelected = providerType === type;
    return this.renderItem({
      key: type,
      onClick: () => this.handleClick(type),
      isSelected,
      icon: (
        <NetworkDropdownIcon backgroundColor={color} isSelected={isSelected} />
      ),
      name,
      nameTestId: `network-dropdown-${type}`,
    });
  }

  render() {
    const {
      provider: { type: providerType },
      setNetworksTabAddMode,
      useBuiltInNetworks,
    } = this.props;
    const rpcListDetail = this.props.frequentRpcListDetail;
    const isOpen = this.props.networkDropdownOpen;

    return (
      <Dropdown
        isOpen={isOpen}
        onClickOutside={(event) => {
          const { classList } = event.target;
          const isInClassList = (className) => classList.contains(className);
          const notToggleElementIndex =
            notToggleElementClassnames.findIndex(isInClassList);

          if (notToggleElementIndex === -1) {
            this.props.hideNetworkDropdown();
          }
        }}
        containerClassName="network-droppo"
        zIndex={55}
        style={{
          position: 'absolute',
          top: '58px',
          width: '309px',
          zIndex: '55px',
        }}
        innerStyle={{
          padding: '18px 8px',
          // The built-in list is longer than a popup window is tall.
          maxHeight: 'calc(100vh - 80px)',
          overflowY: 'auto',
        }}
      >
        <div className="network-dropdown-header">
          <div className="network-dropdown-title">
            {this.context('networks')}
          </div>
          <div className="network-dropdown-divider" />
          {useBuiltInNetworks && (
            <div className="network-dropdown-content">
              {this.context('defaultNetwork')}
            </div>
          )}
        </div>
        {useBuiltInNetworks && (
          <>
            {MAINNET_TYPES.map((type) => this.renderBuiltInNetwork(type))}
            <div className="network-dropdown-content network-dropdown-content--section">
              {this.context('testNetworks')}
            </div>
            {TESTNET_TYPES.map((type) => this.renderBuiltInNetwork(type))}
          </>
        )}
        {/* Localhost 8545 exists only in test builds. */}
        {useBuiltInNetworks &&
          process.env.IN_TEST === 'true' &&
          this.renderItem({
            key: 'default',
            onClick: () => this.handleClick('localhost'),
            isSelected: providerType === 'localhost',
            icon: (
              <NetworkDropdownIcon
                isSelected={providerType === 'localhost'}
                innerBorder="1px solid var(--color-border-muted)"
              />
            ),
            name: this.context('localhost'),
          })}
        {this.renderCustomOption(this.props.provider)}
        {this.renderCommonRpc(rpcListDetail, this.props.provider)}
        {this.renderItem({
          key: 'add-custom-rpc',
          onClick: () => {
            setNetworksTabAddMode(true);
            this.props.navigate(NETWORKS_ROUTE);
          },
          isSelected: false,
          icon: (
            <NetworkDropdownIcon innerBorder="1px solid var(--color-border-muted)" />
          ),
          name: this.context('customRPC'),
        })}
      </Dropdown>
    );
  }
}

export default compose(
  withRouter,
  connect(mapStateToProps, mapDispatchToProps),
)(NetworkDropdown);
