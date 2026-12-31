/**
 * Changes which network is selected and which ones the user keeps, which
 * involves both the network and the preferences.
 */
export default class NetworkSettings {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {object} options.networkController - Connects to the selected network.
   * @param {object} options.preferencesController - Holds the custom networks.
   */
  constructor({ networkController, preferencesController }) {
    this.networkController = networkController;
    this.preferencesController = preferencesController;
  }

  /**
   * Selects a built-in network, unless the user has turned them off.
   *
   * @param {string} type - The network's type.
   */
  async setBuiltInNetwork(type) {
    if (
      this.preferencesController.store.getState().useBuiltInNetworks !== true
    ) {
      throw new Error('The built-in networks are turned off');
    }
    await this.networkController.setProviderType(type);
  }

  /**
   * Turns the built-in networks on or off after setup. Turning them off while
   * one is selected switches to the custom network added last.
   *
   * @param {boolean} enabled - Whether they may be used.
   */
  async setUseBuiltInNetworks(enabled) {
    if (!enabled && this.networkController.getProviderConfig().type !== 'rpc') {
      const network = this.preferencesController
        .getFrequentRpcListDetail()
        .at(-1);
      if (!network) {
        throw new Error(
          'Add a network of your own before turning off the built-in networks',
        );
      }
      const { rpcUrl, chainId, ticker, nickname, rpcPrefs } = network;
      this.networkController.setRpcTarget(
        rpcUrl,
        chainId,
        ticker,
        nickname,
        rpcPrefs,
      );
    }
    this.preferencesController.setUseBuiltInNetworks(enabled);
  }

  _assertInSetup() {
    if (
      this.preferencesController.store.getState().completedOnboarding === true
    ) {
      throw new Error('The wallet is already set up');
    }
  }

  /**
   * Starts a new wallet on the built-in networks.
   */
  async chooseBuiltInNetworks() {
    this._assertInSetup();
    this.preferencesController.chooseNetworks(true);
    await this.networkController.useDefaultNetwork();
  }

  /**
   * Starts a new wallet in fortress mode, on the user's own node.
   *
   * @param {object} network - The network.
   * @param {string} network.rpcUrl - The node's RPC URL.
   * @param {string} network.chainId - The chain ID the node reported.
   * @param {string} [network.ticker] - The currency symbol.
   * @param {string} [network.nickname] - The network's name.
   * @param {object} [network.postQuantum] - Its quantum settings, if any.
   */
  async chooseFortressNetwork({
    rpcUrl,
    chainId,
    ticker = 'ETH',
    nickname = '',
    postQuantum,
  }) {
    this._assertInSetup();
    // Validates the network, so it goes before the choice is saved.
    await this.preferencesController.addToFrequentRpcList(
      rpcUrl,
      chainId,
      ticker,
      nickname,
      {},
      postQuantum,
    );
    this.preferencesController.chooseNetworks(false);
    this.networkController.setRpcTarget(rpcUrl, chainId, ticker, nickname, {});
  }

  /**
   * A method for selecting a custom URL for an ethereum RPC provider and updating it
   *
   * @param {string} rpcUrl - A URL for a valid Ethereum RPC API.
   * @param {string} chainId - The chainId of the selected network.
   * @param {string} ticker - The ticker symbol of the selected network.
   * @param {string} nickname - Optional nickname of the selected network.
   * @param {object} [rpcPrefs] - Network preferences, such as a block explorer URL.
   * @param {object | null} [postQuantum] - Its quantum settings, or null for
   * none; undefined leaves saved ones as they are.
   * @returns {Promise<string>} The RPC Target URL confirmed.
   */
  async updateAndSetCustomRpc(
    rpcUrl,
    chainId,
    ticker = 'ETH',
    nickname,
    rpcPrefs,
    postQuantum,
  ) {
    await this.preferencesController.updateRpc({
      rpcUrl,
      chainId,
      ticker,
      nickname,
      rpcPrefs,
      postQuantum,
    });
    this.networkController.setRpcTarget(
      rpcUrl,
      chainId,
      ticker,
      nickname,
      rpcPrefs,
    );
    return rpcUrl;
  }

  /**
   * A method for selecting a custom URL for an ethereum RPC provider.
   *
   * @param {string} rpcTarget - A URL for a valid Ethereum RPC API.
   * @param {string} chainId - The chainId of the selected network.
   * @param {string} ticker - The ticker symbol of the selected network.
   * @param {string} nickname - Optional nickname of the selected network.
   * @param {object} [rpcPrefs] - Network preferences, such as a block explorer URL.
   * @returns {Promise<string>} The RPC Target URL confirmed.
   */
  async setCustomRpc(
    rpcTarget,
    chainId,
    ticker = 'ETH',
    nickname = '',
    rpcPrefs = {},
  ) {
    const frequentRpcListDetail =
      this.preferencesController.getFrequentRpcListDetail();
    const rpcSettings = frequentRpcListDetail.find(
      (rpc) => rpcTarget === rpc.rpcUrl,
    );

    if (rpcSettings) {
      this.networkController.setRpcTarget(
        rpcSettings.rpcUrl,
        rpcSettings.chainId,
        rpcSettings.ticker,
        rpcSettings.nickname,
        rpcPrefs,
      );
    } else {
      this.networkController.setRpcTarget(
        rpcTarget,
        chainId,
        ticker,
        nickname,
        rpcPrefs,
      );
      await this.preferencesController.addToFrequentRpcList(
        rpcTarget,
        chainId,
        ticker,
        nickname,
        rpcPrefs,
      );
    }
    return rpcTarget;
  }

  /**
   * A method for deleting a selected custom URL.
   *
   * @param {string} rpcTarget - A RPC URL to delete.
   */
  async delCustomRpc(rpcTarget) {
    await this.preferencesController.removeFromFrequentRpcList(rpcTarget);
  }
}
