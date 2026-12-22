import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { PureComponent } from 'react';

import { ENVIRONMENT_TYPE_POPUP } from '../../../../../app/scripts/lib/enums';
import { getEnvironmentType } from '../../../../../app/scripts/lib/util';
import NetworkDropdownIcon from '../../../components/app/dropdowns/components/network-dropdown-icon';
import Button from '../../../components/ui/button';
import LockIcon from '../../../components/ui/lock-icon';
import ToggleButton from '../../../components/ui/toggle-button';
import { I18nContext } from '../../../contexts/i18n';
import { SETTINGS_ROUTE } from '../../../helpers/constants/routes';
import NetworkForm from './network-form';

export default class NetworksTab extends PureComponent {
  static contextType = I18nContext;

  static propTypes = {
    editRpc: PropTypes.func.isRequired,
    navigate: PropTypes.func.isRequired,
    location: PropTypes.object.isRequired,
    networkIsSelected: PropTypes.bool,
    networksTabIsInAddMode: PropTypes.bool,
    networksToRender: PropTypes.arrayOf(PropTypes.object).isRequired,
    selectedNetwork: PropTypes.object,
    setNetworksTabAddMode: PropTypes.func.isRequired,
    setRpcTarget: PropTypes.func.isRequired,
    setSelectedSettingsRpcUrl: PropTypes.func.isRequired,
    showConfirmDeleteNetworkModal: PropTypes.func.isRequired,
    providerUrl: PropTypes.string,
    providerType: PropTypes.string,
    networkDefaultedToProvider: PropTypes.bool,
    hasCustomNetwork: PropTypes.bool,
    setUseBuiltInNetworks: PropTypes.func.isRequired,
    useBuiltInNetworks: PropTypes.bool,
  };

  UNSAFE_componentWillMount() {
    this.props.setSelectedSettingsRpcUrl(null);
  }

  isCurrentPath(pathname) {
    return this.props.location.pathname === pathname;
  }

  renderSubHeader() {
    const {
      networkIsSelected,
      setSelectedSettingsRpcUrl,
      setNetworksTabAddMode,
      networksTabIsInAddMode,
      networkDefaultedToProvider,
    } = this.props;

    return (
      <div className="settings-page__sub-header">
        <div
          className="networks-tab__back-button"
          onClick={
            (networkIsSelected && !networkDefaultedToProvider) ||
            networksTabIsInAddMode
              ? () => {
                  setNetworksTabAddMode(false);
                  setSelectedSettingsRpcUrl(null);
                }
              : () => this.props.navigate(SETTINGS_ROUTE)
          }
        />
        <span className="settings-page__sub-header-text">
          {this.context('networks')}
        </span>
        <div className="networks-tab__add-network-header-button-wrapper">
          <Button
            type="secondary"
            onClick={(event) => {
              event.preventDefault();
              setSelectedSettingsRpcUrl(null);
              setNetworksTabAddMode(true);
            }}
          >
            {this.context('addNetwork')}
          </Button>
        </div>
      </div>
    );
  }

  renderBuiltInNetworksToggle() {
    const t = this.context;
    const { hasCustomNetwork, setUseBuiltInNetworks, useBuiltInNetworks } =
      this.props;
    // Turning them off needs another network to use.
    const canToggle = hasCustomNetwork || !useBuiltInNetworks;

    return (
      <div
        className="networks-tab__built-in"
        data-testid="built-in-networks-toggle"
      >
        <div>
          <span>{t('showBuiltInNetworks')}</span>
          <div className="settings-page__content-description">
            {canToggle
              ? t('showBuiltInNetworksDescription')
              : t('showBuiltInNetworksNeedsNetwork')}
          </div>
        </div>
        {canToggle && (
          <ToggleButton
            value={useBuiltInNetworks}
            onToggle={(value) => setUseBuiltInNetworks(!value)}
            offLabel={t('off')}
            onLabel={t('on')}
          />
        )}
      </div>
    );
  }

  renderNetworkListItem(network, selectRpcUrl) {
    const {
      setSelectedSettingsRpcUrl,
      setNetworksTabAddMode,
      networkIsSelected,
      providerUrl,
      providerType,
      networksTabIsInAddMode,
    } = this.props;
    const {
      border,
      iconColor,
      label,
      labelKey,
      rpcUrl,
      providerType: currentProviderType,
    } = network;

    const listItemNetworkIsSelected = selectRpcUrl && selectRpcUrl === rpcUrl;
    const listItemUrlIsProviderUrl = rpcUrl === providerUrl;
    const listItemTypeIsProviderNonRpcType =
      providerType !== 'rpc' && currentProviderType === providerType;
    const listItemNetworkIsCurrentProvider =
      !networkIsSelected &&
      !networksTabIsInAddMode &&
      (listItemUrlIsProviderUrl || listItemTypeIsProviderNonRpcType);
    const displayNetworkListItemAsSelected =
      listItemNetworkIsSelected || listItemNetworkIsCurrentProvider;

    return (
      <div
        key={`settings-network-list-item:${rpcUrl}`}
        className="networks-tab__networks-list-item"
        onClick={() => {
          setNetworksTabAddMode(false);
          setSelectedSettingsRpcUrl(rpcUrl);
        }}
      >
        <NetworkDropdownIcon
          backgroundColor={iconColor || 'white'}
          innerBorder={border}
        />
        <div
          className={classnames('networks-tab__networks-list-name', {
            'networks-tab__networks-list-name--selected':
              displayNetworkListItemAsSelected,
            'networks-tab__networks-list-name--disabled':
              currentProviderType !== 'rpc' &&
              !displayNetworkListItemAsSelected,
          })}
        >
          {label || this.context(labelKey)}
          {currentProviderType !== 'rpc' && (
            <LockIcon width="14px" height="17px" fill="#cdcdcd" />
          )}
        </div>
        <div className="networks-tab__networks-list-arrow" />
      </div>
    );
  }

  renderNetworksList() {
    const {
      networksToRender,
      selectedNetwork,
      networkIsSelected,
      networksTabIsInAddMode,
      networkDefaultedToProvider,
    } = this.props;

    return (
      <div
        className={classnames('networks-tab__networks-list', {
          'networks-tab__networks-list--selection':
            (networkIsSelected && !networkDefaultedToProvider) ||
            networksTabIsInAddMode,
        })}
      >
        {this.renderBuiltInNetworksToggle()}
        {networksToRender.map((network) =>
          this.renderNetworkListItem(network, selectedNetwork.rpcUrl),
        )}
        {networksTabIsInAddMode && (
          <div className="networks-tab__networks-list-item">
            <NetworkDropdownIcon
              backgroundColor="white"
              innerBorder="1px solid rgb(106, 115, 125)"
            />
            <div className="networks-tab__networks-list-name networks-tab__networks-list-name--selected">
              {this.context('newNetwork')}
            </div>
            <div className="networks-tab__networks-list-arrow" />
          </div>
        )}
      </div>
    );
  }

  renderNetworksTabContent() {
    const t = this.context;
    const {
      setRpcTarget,
      showConfirmDeleteNetworkModal,
      setSelectedSettingsRpcUrl,
      setNetworksTabAddMode,
      selectedNetwork: {
        labelKey,
        label,
        rpcUrl,
        chainId,
        ticker,
        viewOnly,
        rpcPrefs,
        blockExplorerUrl,
        postQuantum,
        postQuantumLocked,
      },
      networksTabIsInAddMode,
      editRpc,
      networkDefaultedToProvider,
      providerUrl,
      networksToRender,
    } = this.props;

    const envIsPopup = getEnvironmentType() === ENVIRONMENT_TYPE_POPUP;
    const shouldRenderNetworkForm =
      networksTabIsInAddMode ||
      !envIsPopup ||
      (envIsPopup && !networkDefaultedToProvider);

    return (
      <div className="networks-tab__content">
        {this.renderNetworksList()}
        {shouldRenderNetworkForm ? (
          <NetworkForm
            rpcUrls={networksToRender.map((network) => network.rpcUrl)}
            setRpcTarget={setRpcTarget}
            editRpc={editRpc}
            networkName={label || (labelKey && t(labelKey)) || ''}
            rpcUrl={rpcUrl}
            chainId={chainId}
            ticker={ticker}
            onClear={() => {
              setNetworksTabAddMode(false);
              setSelectedSettingsRpcUrl(null);
            }}
            showConfirmDeleteNetworkModal={showConfirmDeleteNetworkModal}
            viewOnly={viewOnly}
            isCurrentRpcTarget={providerUrl === rpcUrl}
            networksTabIsInAddMode={networksTabIsInAddMode}
            rpcPrefs={rpcPrefs}
            blockExplorerUrl={blockExplorerUrl}
            postQuantum={postQuantum}
            postQuantumLocked={postQuantumLocked}
            cancelText={t('cancel')}
          />
        ) : null}
      </div>
    );
  }

  render() {
    const {
      setNetworksTabAddMode,
      setSelectedSettingsRpcUrl,
      networkIsSelected,
      networksTabIsInAddMode,
    } = this.props;

    return (
      <div className="networks-tab__body">
        {this.renderSubHeader()}
        {this.renderNetworksTabContent()}
        {!networkIsSelected && !networksTabIsInAddMode ? (
          <div className="networks-tab__add-network-button-wrapper">
            <Button
              type="primary"
              onClick={(event) => {
                event.preventDefault();
                setSelectedSettingsRpcUrl(null);
                setNetworksTabAddMode(true);
              }}
            >
              {this.context('addNetwork')}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }
}
