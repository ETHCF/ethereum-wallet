import {
  DEFAULT_POST_QUANTUM_CONFIG,
  createPostQuantumConfig,
} from '../lib/pq/contracts';
import { getPostQuantumNetwork } from '../lib/pq/network-settings';
import { normalizeChainId } from './network/chain-utils';
import { BUILT_IN_NETWORKS } from './network/enums';

/**
 * Tells whether the selected network has post-quantum accounts, and how they
 * work there.
 */
export default class PostQuantumNetwork {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {object} options.networkController - Knows the selected network.
   * @param {object} options.preferencesController - Holds the custom networks
   * and the experimental setting.
   */
  constructor({ networkController, preferencesController }) {
    this.networkController = networkController;
    this.preferencesController = preferencesController;
  }

  /**
   * Whether the selected network is a post-quantum chain, where migrated
   * accounts sign frame transactions. This does not depend on the setting.
   *
   * @returns {boolean} Whether it is.
   */
  isPostQuantumNetwork() {
    return this.getPostQuantumNetworkSettings() !== undefined;
  }

  // The selected network's post-quantum settings, once the wallet has
  // confirmed that its RPC serves the chain they are for.
  getPostQuantumNetworkSettings() {
    const network = getPostQuantumNetwork(
      this.networkController.getProviderConfig(),
      this.preferencesController.getFrequentRpcListDetail(),
    );
    return network &&
      network.chainId === normalizeChainId(this.networkController.getChainId())
      ? network
      : undefined;
  }

  /**
   * The addresses and gas post-quantum accounts use on the selected network.
   *
   * @returns {object} Its PostQuantumConfig (see lib/pq/contracts.js).
   */
  getPostQuantumConfig() {
    const network = this.getPostQuantumNetworkSettings();
    if (!network) {
      throw new Error('The selected network has no quantum-resistant accounts');
    }
    return network.custom
      ? createPostQuantumConfig(network.settings)
      : DEFAULT_POST_QUANTUM_CONFIG;
  }

  // Whether a chain has post-quantum accounts on any of the wallet's networks.
  hasPostQuantumNetwork(chainId) {
    return [
      ...Object.keys(BUILT_IN_NETWORKS).map((type) => ({ type })),
      ...this.preferencesController
        .getFrequentRpcListDetail()
        .map((network) => ({
          type: 'rpc',
          rpcTarget: network.rpcUrl,
          chainId: network.chainId,
        })),
    ].some(
      (provider) =>
        getPostQuantumNetwork(
          provider,
          this.preferencesController.getFrequentRpcListDetail(),
        )?.chainId === chainId,
    );
  }

  /**
   * Whether accounts can be migrated to post-quantum keys now: the user set
   * the selected network up for them, or it is the Hegota devnet and the
   * experimental setting is on.
   *
   * @returns {boolean} Whether they can.
   */
  isPostQuantumMigrationEnabled() {
    const { useHegotaPostQuantum } =
      this.preferencesController.store.getState();
    const network = this.getPostQuantumNetworkSettings();
    return (
      network !== undefined && (network.custom || useHegotaPostQuantum === true)
    );
  }
}
