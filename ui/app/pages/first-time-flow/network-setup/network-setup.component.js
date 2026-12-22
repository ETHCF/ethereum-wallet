import classnames from 'classnames';
import PropTypes from 'prop-types';
import React, { PureComponent } from 'react';

import { getBuiltInNetworkType } from '../../../../../app/scripts/controllers/network/chain-utils';
import { BUILT_IN_NETWORKS } from '../../../../../app/scripts/controllers/network/enums';
import { isLocalHostname } from '../../../../../app/scripts/lib/remote-image';
import PostQuantumSettings, {
  isPostQuantumFormValid,
} from '../../../components/app/post-quantum-settings';
import Button from '../../../components/ui/button';
import MetaFoxLogo from '../../../components/ui/metafox-logo';
import TextField from '../../../components/ui/text-field';
import { I18nContext } from '../../../contexts/i18n';
import { INITIALIZE_SELECT_ACTION_ROUTE } from '../../../helpers/constants/routes';

const BUILT_IN = 'built-in';
const FORTRESS = 'fortress';

/**
 * Whether requests to an RPC URL cross a network the user may not control
 * without encryption.
 *
 * @param {string} rpcUrl - The URL.
 * @returns {boolean} Whether it is plain http to a host that is neither this
 * computer nor on the local network.
 */
function isUnencryptedRemoteUrl(rpcUrl) {
  try {
    const { protocol, hostname } = new URL(rpcUrl);
    return protocol === 'http:' && !isLocalHostname(hostname);
  } catch (_) {
    return false;
  }
}

export default class NetworkSetup extends PureComponent {
  static propTypes = {
    chooseBuiltInNetworks: PropTypes.func.isRequired,
    chooseFortressNetwork: PropTypes.func.isRequired,
    navigate: PropTypes.func.isRequired,
    probeRpc: PropTypes.func.isRequired,
  };

  static contextType = I18nContext;

  state = {
    mode: BUILT_IN,
    rpcUrl: '',
    connecting: false,
    // What the node at rpcUrl reported.
    node: null,
    networkName: '',
    ticker: '',
    postQuantum: null,
    saving: false,
    error: '',
  };

  // Identifies the latest connection test, so that a late answer for a URL
  // that has been edited since is ignored.
  probeId = 0;

  componentWillUnmount() {
    this.probeId += 1;
  }

  setMode = (event) => this.setState({ mode: event.target.value, error: '' });

  onRpcUrlChange = (event) => {
    this.probeId += 1;
    this.setState({
      rpcUrl: event.target.value,
      connecting: false,
      node: null,
      postQuantum: null,
      error: '',
    });
  };

  connectToNode = async (event) => {
    event.preventDefault();
    const t = this.context;
    const rpcUrl = this.state.rpcUrl.trim();
    if (!rpcUrl || this.state.connecting) {
      return;
    }
    this.probeId += 1;
    const id = this.probeId;
    this.setState({ connecting: true, node: null, error: '' });
    let result;
    try {
      result = await this.props.probeRpc(rpcUrl);
    } catch (error) {
      result = { ok: false, code: '', detail: error.message };
    }
    if (id !== this.probeId) {
      return;
    }
    if (!result.ok) {
      this.setState({ connecting: false, error: this.describeError(result) });
      return;
    }
    const known = BUILT_IN_NETWORKS[getBuiltInNetworkType(result.chainId)];
    this.setState({
      connecting: false,
      node: result,
      networkName: known?.name ?? t('localNetwork'),
      ticker: known?.ticker ?? 'ETH',
      postQuantum: null,
    });
  };

  describeError({ code, detail = '' }) {
    const t = this.context;
    switch (code) {
      case 'invalidUrl':
        return t('rpcProbeInvalidUrl');
      case 'unreachable':
        return t('rpcProbeUnreachable');
      case 'timeout':
        return t('rpcProbeTimeout');
      case 'httpStatus':
        return t('rpcProbeHttpStatus', [detail]);
      case 'notJsonRpc':
        return t('rpcProbeNotJsonRpc');
      case 'chainId':
        return t('rpcProbeChainId', [detail]);
      default:
        return t('rpcProbeError', [detail]);
    }
  }

  canContinue() {
    const { mode, node, postQuantum, saving } = this.state;
    return (
      !saving &&
      (mode === BUILT_IN ||
        (Boolean(node) && isPostQuantumFormValid(postQuantum, node.chainId)))
    );
  }

  handleContinue = async () => {
    const { chooseBuiltInNetworks, chooseFortressNetwork, navigate } =
      this.props;
    const { mode, rpcUrl, node, networkName, ticker, postQuantum } = this.state;
    this.setState({ saving: true, error: '' });
    try {
      if (mode === BUILT_IN) {
        await chooseBuiltInNetworks();
      } else {
        await chooseFortressNetwork({
          rpcUrl: rpcUrl.trim(),
          chainId: node.chainId,
          ticker: ticker.trim() || 'ETH',
          nickname: networkName.trim() || this.context('localNetwork'),
          postQuantum,
        });
      }
    } catch (error) {
      this.setState({ saving: false, error: error.message });
      return;
    }
    navigate(INITIALIZE_SELECT_ACTION_ROUTE);
  };

  renderOption(value, title, description) {
    const { mode, saving } = this.state;
    return (
      <label
        className={classnames('network-setup__option', {
          'network-setup__option--selected': mode === value,
        })}
      >
        <input
          type="radio"
          name="network-setup"
          value={value}
          data-testid={`network-setup-${value}`}
          checked={mode === value}
          disabled={saving}
          onChange={this.setMode}
        />
        <span>
          <span className="network-setup__option-title">{title}</span>
          <span className="network-setup__option-description">
            {description}
          </span>
        </span>
      </label>
    );
  }

  renderNode() {
    const t = this.context;
    const { node, networkName, ticker, postQuantum } = this.state;
    const facts = [
      [t('chainId'), `${BigInt(node.chainId)} (${node.chainId})`],
      [t('networkId'), node.networkId],
      [t('latestBlock'), String(BigInt(node.blockNumber))],
      ...(node.clientVersion ? [[t('rpcClient'), node.clientVersion]] : []),
    ];
    return (
      <div className="network-setup__node" data-testid="network-setup-node">
        <div className="network-setup__connected">{t('rpcConnected')}</div>
        <dl className="network-setup__facts">
          {facts.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
        </dl>
        <TextField
          id="network-setup-name"
          label={t('networkName')}
          type="text"
          fullWidth
          margin="dense"
          value={networkName}
          onChange={(event) =>
            this.setState({ networkName: event.target.value })
          }
        />
        <TextField
          id="network-setup-ticker"
          label={t('symbol')}
          type="text"
          fullWidth
          margin="dense"
          value={ticker}
          onChange={(event) => this.setState({ ticker: event.target.value })}
        />
        <PostQuantumSettings
          chainId={node.chainId}
          value={postQuantum}
          onChange={(value) => this.setState({ postQuantum: value })}
        />
      </div>
    );
  }

  renderFortress() {
    const t = this.context;
    const { rpcUrl, connecting, node, saving } = this.state;
    return (
      <div className="network-setup__fortress">
        <form className="network-setup__connect" onSubmit={this.connectToNode}>
          <TextField
            id="network-setup-rpc-url"
            label={t('rpcEndpoint')}
            type="text"
            dir="ltr"
            fullWidth
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="http://192.168.1.10:8545"
            value={rpcUrl}
            disabled={saving}
            onChange={this.onRpcUrlChange}
          />
          <Button
            type="secondary"
            submit
            className="network-setup__connect-button"
            disabled={!rpcUrl.trim() || connecting || saving}
          >
            {connecting ? t('connecting') : t('connect')}
          </Button>
        </form>
        {isUnencryptedRemoteUrl(rpcUrl.trim()) && (
          <div
            className="network-setup__warning"
            data-testid="network-setup-http-warning"
          >
            {t('rpcHttpWarning')}
          </div>
        )}
        {node && this.renderNode()}
        <div className="network-setup__note">{t('fortressModeNote')}</div>
      </div>
    );
  }

  render() {
    const t = this.context;
    const { mode, error } = this.state;

    return (
      <div className="network-setup">
        <MetaFoxLogo />
        <div className="network-setup__header">{t('networkSetupTitle')}</div>
        {this.renderOption(
          BUILT_IN,
          t('builtInNetworksRecommended'),
          t('builtInNetworksDescription'),
        )}
        {this.renderOption(
          FORTRESS,
          t('fortressMode'),
          t('fortressModeDescription'),
        )}
        {mode === FORTRESS && this.renderFortress()}
        {error && (
          <div
            className="network-setup__error"
            role="alert"
            data-testid="network-setup-error"
          >
            {error}
          </div>
        )}
        <Button
          type="primary"
          className="first-time-flow__button"
          data-testid="network-setup-continue"
          disabled={!this.canContinue()}
          onClick={this.handleContinue}
        >
          {t('continue')}
        </Button>
      </div>
    );
  }
}
