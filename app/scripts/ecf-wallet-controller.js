/**
 * @file      The central ecf-wallet controller. Aggregates other controllers and exports an api.
 * @copyright Copyright (c) 2018 MetaMask
 * @license   MIT
 */

import EthQuery from '@metamask/eth-query';
import { Mutex } from 'await-semaphore';
import eos from 'end-of-stream';
import EventEmitter from 'events';
import { debounce } from 'lodash';
import log from 'loglevel';

import accountImporter from './account-import-strategies';
import AlertController from './controllers/alert';
import AppStateController from './controllers/app-state';
import CachedBalancesController from './controllers/cached-balances';
import DetectTokensController from './controllers/detect-tokens';
import EnsController from './controllers/ens';
import HardwareAccounts from './controllers/hardware-accounts';
import MessageRequests from './controllers/message-requests';
import NetworkController from './controllers/network';
import {
  getBuiltInNetworkType,
  normalizeChainId,
} from './controllers/network/chain-utils';
import probeRpc from './controllers/network/probe-rpc';
import NetworkRequestController from './controllers/network-requests';
import NetworkSettings from './controllers/network-settings';
import NftsController from './controllers/nfts';
import OnboardingController from './controllers/onboarding';
import { PermissionsController } from './controllers/permissions';
import { NOTIFICATION_NAMES } from './controllers/permissions/enums';
import PhishingController from './controllers/phishing';
import PhishingGuard from './controllers/phishing-guard';
import PostQuantumAccounts from './controllers/post-quantum-accounts';
import PostQuantumNetwork from './controllers/post-quantum-network';
import PostQuantumMigrationController from './controllers/pq-migration';
import PreferencesController from './controllers/preferences';
import SiteConnections from './controllers/site-connections';
import TransactionController from './controllers/transactions';
import { PostQuantumTransactions } from './controllers/transactions/post-quantum';
import AccountTracker from './lib/account-tracker';
import ComposableObservableStore from './lib/ComposableObservableStore';
import createMetaRPCHandler from './lib/createMetaRPCHandler';
import DecryptMessageManager from './lib/decrypt-message-manager';
import EncryptionPublicKeyManager from './lib/encryption-public-key-manager';
import { INCORRECT_PASSWORD_MESSAGE } from './lib/enums';
import extension from './lib/extension-api';
import {
  Trezor as TrezorKeyring,
  Ledger as LedgerBridgeKeyring,
  Keystone as KeystoneKeyring,
} from './lib/hardware-keyrings';
import { createAddressBookController } from './lib/modern-controllers-implementation';
import KeyringController from './lib/modern-keyring-controller';
import NftImageStore from './lib/nft-image-store';
import nodeify from './lib/nodeify';
import OriginThrottler from './lib/origin-throttler';
import PersonalMessageManager from './lib/personal-message-manager';
import PhishingWarnings from './lib/phishing-warnings';
import { checksFailedAlert, getTypedDataAlerts } from './lib/security-checks';
import seedPhraseVerifier from './lib/seed-phrase-verifier';
import selectChainId from './lib/select-chain-id';
import { pageOrigin } from './lib/sender-origin';
import { mnemonicToString } from './lib/software-keyrings';
import { isPrematureClose, setupMultiplex } from './lib/stream-utils';
import { createProviderRequest } from './lib/transaction-simulation';
import TypedMessageManager from './lib/typed-message-manager';

// Restoring from a seed phrase adds accounts while they hold a balance, up to
// this many.
export const MAX_RESTORED_ACCOUNTS = 100;

export default class EcfWalletController extends EventEmitter {
  /**
   * Creates the controllers and wires them together.
   *
   * @class
   * @param {object} opts - The platform, persisted state and callbacks for the UI.
   */
  constructor(opts) {
    super();

    this.defaultMaxListeners = 20;

    this.sendUpdate = debounce(this.privateSendUpdate.bind(this), 200);
    this.opts = opts;
    this.platform = opts.platform;
    const initState = opts.initState || {};

    // this keeps track of how many "controllerStream" connections are open
    // the only thing that uses controller connections are open ecf-wallet UI instances
    this.activeControllerConnections = 0;

    this.getOpenEcfWalletTabsIds = opts.getOpenEcfWalletTabsIds;

    // observable state store
    this.store = new ComposableObservableStore(initState);

    // lock to ensure only one vault created at once
    this.createVaultMutex = new Mutex();

    // next, we will initialize the controllers
    // controller initialization order matters

    this.networkController = new NetworkController(initState.NetworkController);

    this.preferencesController = new PreferencesController({
      initState: initState.PreferencesController,
      initLangCode: opts.initLangCode,
      showWatchAssetRequest: opts.showPermissionRequest,
      network: this.networkController,
      // The provider is created below, so it is read when needed.
      getProvider: () => this.provider,
    });

    this.appStateController = new AppStateController({
      addUnlockListener: this.on.bind(this, 'unlock'),
      isUnlocked: this.isUnlocked.bind(this),
      initState: initState.AppStateController,
      onInactiveTimeout: () => this.setLocked(),
      showUnlockRequest: opts.showUnlockRequest,
      preferencesStore: this.preferencesController.store,
    });

    // The list is only downloaded while phishing detection and list updates
    // are both on; otherwise sites are checked against the list already saved.
    const canUpdatePhishingList = () => {
      const { useBuiltInNetworks, usePhishDetect, updatePhishingList } =
        this.preferencesController.store.getState();
      return (
        // Nothing is contacted before the user has chosen during setup.
        useBuiltInNetworks !== null &&
        usePhishDetect !== false &&
        updatePhishingList !== false
      );
    };
    this.phishingController = new PhishingController({
      canUpdate: canUpdatePhishingList,
    });
    // Turning either setting back on checks for a newer list if one is due.
    this.preferencesController.store.subscribe(() => {
      if (canUpdatePhishingList()) {
        this.phishingController.maybeUpdate();
      }
    });
    this.phishingWarnings = new PhishingWarnings(
      opts.phishingWarningStorage ?? extension.storage?.session,
    );

    this.phishingGuard = new PhishingGuard({
      phishingController: this.phishingController,
      phishingWarnings: this.phishingWarnings,
      isEnabled: () =>
        Boolean(this.preferencesController.store.getState().usePhishDetect),
      extension,
    });
    this.networkSettings = new NetworkSettings({
      networkController: this.networkController,
      preferencesController: this.preferencesController,
    });
    this.postQuantumNetwork = new PostQuantumNetwork({
      networkController: this.networkController,
      preferencesController: this.preferencesController,
    });

    // now we can initialize the RPC provider, which other controllers require
    this.initializeProvider();
    ({ provider: this.provider, blockTracker: this.blockTracker } =
      this.networkController.getProviderAndBlockTracker());

    this.ensController = new EnsController({
      provider: this.provider,
      networkStore: this.networkController.networkStore,
    });

    // account tracker watches balances, nonces, and any code at their address
    this.accountTracker = new AccountTracker({
      provider: this.provider,
      blockTracker: this.blockTracker,
      network: this.networkController,
    });

    // start and stop polling for balances and token detection based on
    // whether any ecf-wallet UI is connected
    this.on('controllerConnectionChanged', (activeControllerConnections) => {
      const isClientOpen = activeControllerConnections > 0;
      if (isClientOpen) {
        this.accountTracker.start();
      } else {
        this.accountTracker.stop();
      }
      this.detectTokensController.isOpen = isClientOpen;
    });

    this.cachedBalancesController = new CachedBalancesController({
      accountTracker: this.accountTracker,
      getNetwork: this.networkController.getNetworkState.bind(
        this.networkController,
      ),
      initState: initState.CachedBalancesController,
    });

    this.onboardingController = new OnboardingController({
      initState: initState.OnboardingController,
      preferencesController: this.preferencesController,
    });

    // ensure accountTracker updates balances after network change
    this.networkController.on('networkDidChange', () => {
      this.accountTracker.refresh();
      this.postQuantumAccounts.syncInBackground();
    });

    const additionalKeyrings = [
      TrezorKeyring,
      LedgerBridgeKeyring,
      KeystoneKeyring,
    ];
    this.keyringController = new KeyringController({
      keyringTypes: additionalKeyrings,
      initState: initState.KeyringController,
      getNetwork: this.networkController.getNetworkState.bind(
        this.networkController,
      ),
      encryptor: opts.encryptor || undefined,
    });
    this.hardwareAccounts = new HardwareAccounts({
      keyringController: this.keyringController,
      getNetworkType: () => this.networkController.getProviderConfig().type,
      addAccount: (keyring, options) => this._addAccount(keyring, options),
      trackAccounts: (addresses) => this._syncTrackedAccounts(addresses),
    });
    this.keyringController.memStore.subscribe((s) =>
      this._onKeyringControllerUpdate(s),
    );
    this.keyringController.on('unlock', () => this._onUnlock());
    this.keyringController.on('lock', () => this._onLock());

    this.permissionsController = new PermissionsController(
      {
        getKeyringAccounts: this.keyringController.getAccounts.bind(
          this.keyringController,
        ),
        getUnlockPromise: this.appStateController.getUnlockPromise.bind(
          this.appStateController,
        ),
        notifyDomain: (origin, payload) =>
          this.siteConnections.notifyConnections(origin, payload),
        notifyAllDomains: (payload) =>
          this.siteConnections.notifyAllConnections(payload),
        preferences: this.preferencesController.store,
        showPermissionRequest: opts.showPermissionRequest,
      },
      initState.PermissionController,
      initState.PermissionsMetadata,
    );

    this.detectTokensController = new DetectTokensController({
      preferences: this.preferencesController,
      network: this.networkController,
      keyringMemStore: this.keyringController.memStore,
    });

    this.nftsController = new NftsController({
      preferencesStore: this.preferencesController.store,
      getChainId: () => normalizeChainId(this.networkController.getChainId()),
      getProvider: () => this.provider,
      isPhishing: (url) => {
        try {
          return this.phishingController.test(new URL(url).hostname);
        } catch (_) {
          return false;
        }
      },
      imageStore: new NftImageStore(),
      initState: initState.NftController,
    });

    const addressBook = createAddressBookController(
      initState.AddressBookController,
    );
    this.addressBookController = addressBook.controller;
    this.addressBookStore = addressBook.store;

    this.originThrottler = new OriginThrottler();

    this.networkRequestController = new NetworkRequestController({
      getCurrentChainId: () =>
        normalizeChainId(this.networkController.getChainId()),
      getCustomNetworks: () =>
        this.preferencesController.getFrequentRpcListDetail(),
      addCustomNetwork: async ({
        rpcUrl,
        chainId,
        ticker,
        chainName,
        blockExplorerUrl,
      }) => {
        const rpcPrefs = blockExplorerUrl ? { blockExplorerUrl } : {};
        await this.preferencesController.addToFrequentRpcList(
          rpcUrl,
          chainId,
          ticker,
          chainName,
          rpcPrefs,
        );
        this.networkController.setRpcTarget(
          rpcUrl,
          chainId,
          ticker,
          chainName,
          rpcPrefs,
        );
      },
      setCustomNetwork: ({ rpcUrl, chainId, ticker, nickname, rpcPrefs }) => {
        this.networkController.setRpcTarget(
          rpcUrl,
          chainId,
          ticker,
          nickname,
          rpcPrefs,
        );
      },
      setBuiltInNetwork: (type) => this.networkSettings.setBuiltInNetwork(type),
      getBuiltInNetworkType: (chainId) =>
        this.preferencesController.store.getState().useBuiltInNetworks === false
          ? undefined
          : getBuiltInNetworkType(chainId),
      showApprovalRequest: opts.showPermissionRequest,
    });

    this.alertController = new AlertController({
      initState: initState.AlertController,
      preferencesStore: this.preferencesController.store,
    });

    // Accounts migrated to post-quantum keys on a post-quantum chain sign
    // frame transactions there, whether or not the setting is on: their
    // ECDSA key can no longer send.
    const providerRequest = createProviderRequest(this.provider);
    this.postQuantumTransactions = new PostQuantumTransactions({
      query: providerRequest,
      isEnabled: () => this.postQuantumNetwork.isPostQuantumNetwork(),
      getConfig: () => this.postQuantumNetwork.getPostQuantumConfig(),
      // An imported account already migrated on-chain must remain usable.
      getKey: (address) =>
        this.keyringController.getPostQuantumKey(address, {
          allowImported: true,
        }),
      getRecord: (address, chainId) =>
        this.preferencesController.getPostQuantumAccount(
          normalizeChainId(chainId),
          address,
        ),
      setRecord: (address, chainId, record) =>
        this.preferencesController.setPostQuantumAccount(
          normalizeChainId(chainId),
          address,
          record,
        ),
      getKeyUsage: (keyHash) =>
        this.preferencesController.getPostQuantumKeyUsage(keyHash),
    });

    this.txController = new TransactionController({
      initState: initState.TransactionController,
      getPermittedAccounts: this.permissionsController.getAccounts.bind(
        this.permissionsController,
      ),
      networkStore: this.networkController.networkStore,
      getChainId: () => this.networkController.getChainId(),
      preferencesStore: this.preferencesController.store,
      txHistoryLimit: 40,
      signTransaction: this.keyringController.signTransaction.bind(
        this.keyringController,
      ),
      provider: this.provider,
      blockTracker: this.blockTracker,
      getSecurityContext: () => this.getSecurityContext(),
      postQuantum: this.postQuantumTransactions,
    });
    this.txController.on('newUnapprovedTx', () => opts.showUnapprovedTx());

    // Migrating, unlike signing, needs the experimental setting.
    this.postQuantumMigrationController = new PostQuantumMigrationController({
      query: providerRequest,
      isEnabled: () => this.postQuantumNetwork.isPostQuantumMigrationEnabled(),
      getConfig: () => this.postQuantumNetwork.getPostQuantumConfig(),
      // A network the user set up has not been tested with this wallet, so
      // the key must be proven there first.
      shouldRunCanary: () =>
        this.postQuantumNetwork.getPostQuantumNetworkSettings()?.custom ===
          true ||
        this.preferencesController.store.getState().usePostQuantumCanary ===
          true,
      getChainId: () => normalizeChainId(this.networkController.getChainId()),
      keyringController: this.keyringController,
      preferencesController: this.preferencesController,
      txController: this.txController,
      onMigrated: (address, chainId) =>
        this.postQuantumAccounts.rejectMigratedMessages(address, chainId),
    });

    this.txController.on(`tx:status-update`, async (txId, status) => {
      if (status === 'confirmed' || status === 'failed') {
        const txMeta = this.txController.txStateManager
          .getFullTxList()
          .find((tx) => tx.id === txId);
        if (txMeta) {
          this.platform.showTransactionNotification(txMeta);
        }
      }
    });

    this.networkController.lookupNetwork();
    this.personalMessageManager = new PersonalMessageManager({
      getChainId: () => this.networkController.getChainId(),
    });
    this.decryptMessageManager = new DecryptMessageManager();
    this.encryptionPublicKeyManager = new EncryptionPublicKeyManager();
    this.typedMessageManager = new TypedMessageManager({
      getChainId: () => this.networkController.getChainId(),
    });

    this.postQuantumAccounts = new PostQuantumAccounts({
      networkController: this.networkController,
      preferencesController: this.preferencesController,
      keyringController: this.keyringController,
      txController: this.txController,
      postQuantumNetwork: this.postQuantumNetwork,
      postQuantumTransactions: this.postQuantumTransactions,
      personalMessageManager: this.personalMessageManager,
      typedMessageManager: this.typedMessageManager,
      isUnlocked: () => this.isUnlocked(),
    });

    this.messageRequests = new MessageRequests({
      personalMessageManager: this.personalMessageManager,
      typedMessageManager: this.typedMessageManager,
      decryptMessageManager: this.decryptMessageManager,
      encryptionPublicKeyManager: this.encryptionPublicKeyManager,
      keyringController: this.keyringController,
      isPostQuantumNetwork: () =>
        this.postQuantumNetwork.isPostQuantumNetwork(),
      assertCanSignMessages: (...args) =>
        this.postQuantumAccounts.assertCanSignMessages(...args),
      getTypedDataAlerts: (msgParams) => this.getTypedDataAlerts(msgParams),
      onRequest: () => {
        this.sendUpdate();
        this.opts.showUnconfirmedMessage();
      },
      getState: () => this.getState(),
    });

    this.siteConnections = new SiteConnections({
      getExtensionId: () => extension.runtime.id,
      permissionsController: this.permissionsController,
      networkRequestController: this.networkRequestController,
      onboardingController: this.onboardingController,
      preferencesController: this.preferencesController,
      originThrottler: this.originThrottler,
      getProviderAndBlockTracker: () => ({
        provider: this.provider,
        blockTracker: this.blockTracker,
      }),
      isUnlocked: () => this.isUnlocked(),
      getAccounts: (origin) => this._getExposedAccounts(origin),
      getNetworkState: () => this.getProviderNetworkState(),
      getProviderState: (origin) => this.getProviderState(origin),
      onSiteStateChanged: () => this.emit('siteStateChanged'),
    });

    this.store.updateStructure({
      AppStateController: this.appStateController.store,
      TransactionController: this.txController.store,
      KeyringController: this.keyringController.store,
      PreferencesController: this.preferencesController.store,
      AddressBookController: this.addressBookStore,
      NftController: this.nftsController.store,
      NetworkController: this.networkController.store,
      CachedBalancesController: this.cachedBalancesController.store,
      AlertController: this.alertController.store,
      OnboardingController: this.onboardingController.store,
      PermissionController: this.permissionsController.permissionStore,
      PermissionsMetadata: this.permissionsController.store,
    });

    this.memStore = new ComposableObservableStore(null, {
      AppStateController: this.appStateController.store,
      NetworkController: this.networkController.store,
      AccountTracker: this.accountTracker.store,
      TxController: this.txController.memStore,
      CachedBalancesController: this.cachedBalancesController.store,
      PersonalMessageManager: this.personalMessageManager.memStore,
      DecryptMessageManager: this.decryptMessageManager.memStore,
      EncryptionPublicKeyManager: this.encryptionPublicKeyManager.memStore,
      TypesMessageManager: this.typedMessageManager.memStore,
      KeyringController: this.keyringController.memStore,
      PreferencesController: this.preferencesController.store,
      WatchAssetRequests: this.preferencesController.watchAssetStore,
      AddressBookController: this.addressBookStore,
      NftController: this.nftsController.store,
      NftImages: this.nftsController.imagesStore,
      AlertController: this.alertController.store,
      OnboardingController: this.onboardingController.store,
      PermissionController: this.permissionsController.permissionStore,
      PermissionsMetadata: this.permissionsController.store,
      PermissionsRequests: this.permissionsController.approvals.store,
      NetworkRequestController: this.networkRequestController.memStore,
      PostQuantumMigration: this.postQuantumMigrationController.store,
      // ENS Controller
      EnsController: this.ensController.store,
    });
    this.memStore.subscribe(this.sendUpdate.bind(this));
    // keep external providers' chain in sync
    this.on('update', (memState) => this._onStateUpdate(memState));

    const password = process.env.CONF?.password;
    if (
      password &&
      !this.isUnlocked() &&
      this.onboardingController.completedOnboarding
    ) {
      this.submitPassword(password);
    }
  }

  /**
   * Constructor helper: initializes the network controller's provider.
   */
  initializeProvider() {
    const { useBuiltInNetworks } = this.preferencesController.store.getState();
    const providerParams = {
      version: this.platform.getVersion(),
      // account mgmt
      getAccounts: async ({ origin }) => {
        if (origin === 'ecf-wallet') {
          const selectedAddress =
            this.preferencesController.getSelectedAddress();
          return selectedAddress ? [selectedAddress] : [];
        } else if (this.isUnlocked()) {
          return await this.permissionsController.getAccounts(origin);
        }
        return []; // changing this is a breaking change
      },
      // tx signing
      processTransaction: this.newUnapprovedTransaction.bind(this),
      // msg signing, by a controller created after the provider
      processTypedMessage: (...args) =>
        this.messageRequests.newUnsignedTypedMessage(...args),
      processPersonalMessage: (...args) =>
        this.messageRequests.newUnsignedPersonalMessage(...args),
      processDecryptMessage: (...args) =>
        this.messageRequests.newRequestDecryptMessage(...args),
      processEncryptionPublicKey: (...args) =>
        this.messageRequests.newRequestEncryptionPublicKey(...args),
      getPendingNonce: this.getPendingNonce.bind(this),
      getPendingTransactionByHash: (hash) =>
        this.txController.getFilteredTxList({ hash, status: 'submitted' })[0],
    };
    this.networkController.initializeProvider(providerParams, {
      // A new wallet contacts no network before its user chooses one.
      idle: useBuiltInNetworks === null,
    });
  }

  /**
   * Gets the state an external origin's provider starts from. Accounts are
   * shared only while the wallet is unlocked.
   *
   * @param {string} origin - The origin to get the provider state for.
   * @returns {Promise<object>} isUnlocked, chainId, networkVersion, isConnected and accounts.
   */
  async getProviderState(origin) {
    const networkState = await this.waitForProviderNetworkState();
    return {
      isUnlocked: this.isUnlocked(),
      ...networkState,
      accounts: await this._getExposedAccounts(origin),
    };
  }

  /**
   * Gets the accounts an origin may see: its permitted accounts while the
   * wallet is unlocked, and none while it is locked.
   *
   * @param {string} origin - The origin to get the accounts for.
   * @returns {Promise<string[]>} The accounts.
   */
  async _getExposedAccounts(origin) {
    return this.isUnlocked()
      ? await this.permissionsController.getAccounts(origin)
      : [];
  }

  /**
   * The chain ID is unknown until the network answers eth_chainId, and
   * providers reject state without one, so wait for it.
   *
   * @param {number} [timeout] - Milliseconds to wait before giving up.
   * @returns {Promise<object>} The provider network state.
   */
  async waitForProviderNetworkState(timeout = 15000) {
    const current = this.getProviderNetworkState();
    if (current.chainId) {
      return current;
    }
    return new Promise((resolve, reject) => {
      const wait = {};
      const onUpdate = (memState) => {
        const state = this.getProviderNetworkState(memState);
        if (state.chainId) {
          clearTimeout(wait.timer);
          this.removeListener('update', onUpdate);
          resolve(state);
        }
      };
      wait.timer = setTimeout(() => {
        this.removeListener('update', onUpdate);
        reject(new Error('The network did not report a chain ID.'));
      }, timeout);
      this.on('update', onUpdate);
    });
  }

  /**
   * Gets the network part of an external origin's provider state.
   *
   * @param {object} [memState] - The current memState, if already available.
   * @returns {object} chainId, networkVersion and isConnected for external providers.
   */
  getProviderNetworkState(memState = this.getState()) {
    const { network, provider } = memState;
    const isConnected = network !== 'loading';
    return {
      chainId:
        this.networkController.getChainId() ||
        selectChainId({ network, provider }),
      networkVersion: isConnected ? network : 'loading',
      isConnected,
    };
  }

  //=============================================================================
  // EXPOSED TO THE UI SUBSYSTEM
  //=============================================================================

  /**
   * The state of the various controllers, made available to the UI
   *
   * @returns {object} The flattened memStore state, plus isInitialized.
   */
  getState() {
    const { vault } = this.keyringController.store.getState();
    const isInitialized = Boolean(vault);

    return {
      ...{ isInitialized },
      ...this.memStore.getFlatState(),
    };
  }

  /**
   * Returns an Object containing API Callback Functions.
   * These functions are the interface for the UI.
   * The API object can be transmitted over a stream with dnode.
   *
   * @returns {object} Object containing API functions.
   */
  getApi() {
    const {
      onboardingController,
      alertController,
      hardwareAccounts,
      messageRequests,
      networkSettings,
      permissionsController,
      preferencesController,
      txController,
    } = this;

    return {
      // etc
      getState: (cb) => cb(null, this.getState()),
      setUsePhishDetect: nodeify(
        preferencesController.setUsePhishDetect,
        preferencesController,
      ),
      setUpdatePhishingList: nodeify(
        preferencesController.setUpdatePhishingList,
        preferencesController,
      ),
      setUse4ByteResolution: nodeify(
        preferencesController.setUse4ByteResolution,
        preferencesController,
      ),
      setRejectRequestsOnClose: nodeify(
        preferencesController.setRejectRequestsOnClose,
        preferencesController,
      ),
      setUseNftDetection: nodeify(
        preferencesController.setUseNftDetection,
        preferencesController,
      ),
      setDisplayNftMedia: nodeify(
        preferencesController.setDisplayNftMedia,
        preferencesController,
      ),
      setUseHegotaPostQuantum: nodeify(
        preferencesController.setUseHegotaPostQuantum,
        preferencesController,
      ),
      setUsePostQuantumCanary: nodeify(
        preferencesController.setUsePostQuantumCanary,
        preferencesController,
      ),
      getPostQuantumMigrationInfo: nodeify(
        this.postQuantumMigrationController.getInfo,
        this.postQuantumMigrationController,
      ),
      preparePostQuantumMigration: nodeify(
        this.postQuantumMigrationController.prepare,
        this.postQuantumMigrationController,
      ),
      completePostQuantumMigration: nodeify(
        this.postQuantumMigrationController.complete,
        this.postQuantumMigrationController,
      ),
      detectNfts: nodeify(this.nftsController.detectNfts, this.nftsController),
      getNftImages: nodeify(
        this.nftsController.getNftImages,
        this.nftsController,
      ),
      setFirstTimeFlowType: nodeify(
        preferencesController.setFirstTimeFlowType,
        preferencesController,
      ),
      setCurrentLocale: nodeify(
        preferencesController.setCurrentLocale,
        preferencesController,
      ),
      getOpenEcfWalletTabsIds: (cb) => cb(null, this.getOpenEcfWalletTabsIds()),

      // primary HD keyring management
      addNewAccount: nodeify(this.addNewAccount, this),
      verifySeedPhrase: nodeify(this.verifySeedPhrase, this),
      getSeedPhrase: nodeify(this.getSeedPhrase, this),
      removeAccount: nodeify(this.removeAccount, this),
      importAccountWithStrategy: nodeify(this.importAccountWithStrategy, this),

      // hardware wallets
      connectHardware: nodeify(
        hardwareAccounts.connectHardware,
        hardwareAccounts,
      ),
      forgetDevice: nodeify(hardwareAccounts.forgetDevice, hardwareAccounts),
      checkHardwareStatus: nodeify(
        hardwareAccounts.checkHardwareStatus,
        hardwareAccounts,
      ),
      unlockHardwareWalletAccount: nodeify(
        hardwareAccounts.unlockHardwareWalletAccount,
        hardwareAccounts,
      ),

      // vault management
      submitPassword: nodeify(this.submitPassword, this),
      changePassword: nodeify(this.changePassword, this),
      approveNetworkRequest: nodeify(
        this.networkRequestController.approve,
        this.networkRequestController,
      ),
      rejectNetworkRequest: nodeify(
        this.networkRequestController.reject,
        this.networkRequestController,
      ),
      checkNetworkRequestRpc: nodeify(
        this.networkRequestController.checkRpc,
        this.networkRequestController,
      ),
      markNotificationPopupAsAutomaticallyClosed: (cb) => {
        this.opts.markNotificationPopupAsAutomaticallyClosed?.();
        cb(null);
      },
      scheduleClipboardClear: nodeify(this.scheduleClipboardClear, this),
      clearClipboard: nodeify(this.clearClipboard, this),

      // network management
      setProviderType: nodeify(
        networkSettings.setBuiltInNetwork,
        networkSettings,
      ),
      setUseBuiltInNetworks: nodeify(
        networkSettings.setUseBuiltInNetworks,
        networkSettings,
      ),
      probeRpc: nodeify(async (rpcUrl) => probeRpc(rpcUrl)),
      chooseBuiltInNetworks: nodeify(
        networkSettings.chooseBuiltInNetworks,
        networkSettings,
      ),
      chooseFortressNetwork: nodeify(
        networkSettings.chooseFortressNetwork,
        networkSettings,
      ),
      setCustomRpc: nodeify(networkSettings.setCustomRpc, networkSettings),
      updateAndSetCustomRpc: nodeify(
        networkSettings.updateAndSetCustomRpc,
        networkSettings,
      ),
      delCustomRpc: nodeify(networkSettings.delCustomRpc, networkSettings),

      // PreferencesController
      setSelectedAddress: nodeify(
        preferencesController.setSelectedAddress,
        preferencesController,
      ),
      addToken: nodeify(preferencesController.addToken, preferencesController),
      removeToken: nodeify(
        preferencesController.removeToken,
        preferencesController,
      ),
      acceptWatchAsset: nodeify(
        preferencesController.acceptWatchAsset,
        preferencesController,
      ),
      rejectWatchAsset: nodeify(
        preferencesController.rejectWatchAsset,
        preferencesController,
      ),
      setAccountLabel: nodeify(
        preferencesController.setAccountLabel,
        preferencesController,
      ),
      setFeatureFlag: nodeify(
        preferencesController.setFeatureFlag,
        preferencesController,
      ),
      setPreference: nodeify(
        preferencesController.setPreference,
        preferencesController,
      ),
      completeOnboarding: nodeify(
        preferencesController.completeOnboarding,
        preferencesController,
      ),
      addKnownMethodData: nodeify(
        preferencesController.addKnownMethodData,
        preferencesController,
      ),

      // AddressController
      setAddressBook: nodeify(
        this.addressBookController.set,
        this.addressBookController,
      ),

      // AppStateController
      setLastActiveTime: nodeify(
        this.appStateController.setLastActiveTime,
        this.appStateController,
      ),
      setDefaultHomeActiveTabName: nodeify(
        this.appStateController.setDefaultHomeActiveTabName,
        this.appStateController,
      ),

      // EnsController
      tryReverseResolveAddress: nodeify(
        this.ensController.reverseResolveAddress,
        this.ensController,
      ),
      resolveEnsName: nodeify(
        this.ensController.resolveName,
        this.ensController,
      ),

      // KeyringController
      setLocked: nodeify(this.setLocked, this),
      createNewVaultAndKeychain: nodeify(this.createNewVaultAndKeychain, this),
      createNewVaultAndRestore: nodeify(this.createNewVaultAndRestore, this),
      exportAccount: nodeify(this.exportAccount, this),

      // txController
      cancelTransaction: nodeify(txController.cancelTransaction, txController),
      updateTransaction: nodeify(txController.updateTransaction, txController),
      createSendTransaction: nodeify(
        txController.createSendTransaction,
        txController,
      ),
      setPostQuantumSendMax: nodeify(
        txController.setPostQuantumSendMax,
        txController,
      ),
      updateAndApproveTransaction: nodeify(
        txController.updateAndApproveTransaction,
        txController,
      ),
      createCancelTransaction: nodeify(this.createCancelTransaction, this),
      createSpeedUpTransaction: nodeify(this.createSpeedUpTransaction, this),
      estimateGas: nodeify(this.estimateGas, this),

      // personalMessageManager
      signPersonalMessage: nodeify(
        messageRequests.signPersonalMessage,
        messageRequests,
      ),
      signOwnMessage: nodeify(messageRequests.signOwnMessage, messageRequests),
      cancelPersonalMessage: messageRequests.cancelMessage.bind(
        messageRequests,
        this.personalMessageManager,
      ),

      // typedMessageManager
      signTypedMessage: nodeify(
        messageRequests.signTypedMessage,
        messageRequests,
      ),
      cancelTypedMessage: messageRequests.cancelMessage.bind(
        messageRequests,
        this.typedMessageManager,
      ),

      // decryptMessageManager
      decryptMessage: nodeify(messageRequests.decryptMessage, messageRequests),
      decryptMessageInline: nodeify(
        messageRequests.decryptMessageInline,
        messageRequests,
      ),
      cancelDecryptMessage: messageRequests.cancelMessage.bind(
        messageRequests,
        this.decryptMessageManager,
      ),

      // EncryptionPublicKeyManager
      encryptionPublicKey: nodeify(
        messageRequests.encryptionPublicKey,
        messageRequests,
      ),
      cancelEncryptionPublicKey: messageRequests.cancelMessage.bind(
        messageRequests,
        this.encryptionPublicKeyManager,
      ),

      // onboarding controller
      setSeedPhraseBackedUp: nodeify(
        onboardingController.setSeedPhraseBackedUp,
        onboardingController,
      ),

      // alert controller
      setAlertEnabledness: nodeify(
        alertController.setAlertEnabledness,
        alertController,
      ),
      setUnconnectedAccountAlertShown: nodeify(
        this.alertController.setUnconnectedAccountAlertShown,
        this.alertController,
      ),

      // permissions
      approvePermissionsRequest: nodeify(
        permissionsController.approvePermissionsRequest,
        permissionsController,
      ),
      rejectPermissionsRequest: nodeify(
        permissionsController.rejectPermissionsRequest,
        permissionsController,
      ),
      removePermissionsFor: permissionsController.removePermissionsFor.bind(
        permissionsController,
      ),
      addPermittedAccount: nodeify(
        permissionsController.addPermittedAccount,
        permissionsController,
      ),
      removePermittedAccount: nodeify(
        permissionsController.removePermittedAccount,
        permissionsController,
      ),
      requestAccountsPermissionWithId: nodeify(
        permissionsController.requestAccountsPermissionWithId,
        permissionsController,
      ),
    };
  }

  //=============================================================================
  // VAULT / KEYRING RELATED METHODS
  //=============================================================================

  /**
   * Creates a new Vault and create a new keychain.
   *
   * A vault, or KeyringController, is a controller that contains
   * many different account strategies, currently called Keyrings.
   * Creating it new means wiping all previous keyrings.
   *
   * A keychain, or keyring, controls many accounts with a single backup and signing strategy.
   * For example, a mnemonic phrase can generate many accounts, and is a keyring.
   *
   * @param {string} password - The password to encrypt the vault with.
   *
   * @returns {object} vault
   */
  async createNewVaultAndKeychain(password) {
    const releaseLock = await this.createVaultMutex.acquire();
    try {
      let vault;
      const accounts = await this.keyringController.getAccounts();
      const { vault: existingVault } = this.keyringController.store.getState();
      if (existingVault && !this.isUnlocked()) {
        // A locked wallet reports no accounts, so without this check a new
        // vault would silently replace the user's existing one.
        throw new Error(
          'EcfWalletController - a vault already exists; unlock it or restore it from its seed phrase',
        );
      }
      if (existingVault || accounts.length > 0) {
        vault = await this.keyringController.fullUpdate();
      } else {
        vault =
          await this.keyringController.createNewVaultAndKeychain(password);
        const addresses = await this.keyringController.getAccounts();
        this.preferencesController.setAddresses(addresses);
        this.selectFirstIdentity();
      }
      return vault;
    } finally {
      releaseLock();
    }
  }

  /**
   * Create a new Vault and restore an existent keyring.
   *
   * @param {string} password - The password to encrypt the vault with.
   * @param {string} seed - The seed phrase to restore.
   * @returns {Promise<object>} The keyring controller's memory state.
   */
  async createNewVaultAndRestore(password, seed) {
    const releaseLock = await this.createVaultMutex.acquire();
    try {
      let accounts, lastBalance;

      const { keyringController } = this;

      // Nothing is cleared until the new vault is sure to be created: a
      // mistyped seed phrase must not cost the user their account names and
      // site connections.
      keyringController.assertRestorable(password, seed);

      // clear known identities
      this.preferencesController.setAddresses([]);

      // clear permissions
      this.permissionsController.clearPermissions();

      // clear accounts in accountTracker
      this.accountTracker.clearAccounts();

      // clear cachedBalances
      this.cachedBalancesController.clearCachedBalances();

      // clear unapproved transactions
      this.txController.txStateManager.clearUnapprovedTxs();

      // create new vault
      const vault = await keyringController.createNewVaultAndRestore(
        password,
        seed,
      );

      const ethQuery = new EthQuery(this.provider);
      accounts = await keyringController.getAccounts();
      lastBalance = await this.getBalance(
        accounts[accounts.length - 1],
        ethQuery,
      ).catch(() => '0x0');

      const primaryKeyring = this._getPrimaryKeyring();

      // Add accounts until one has no balance. The vault is already replaced,
      // so if the network fails, or never reports an empty account, keep the
      // accounts found so far rather than fail or loop forever.
      try {
        while (
          lastBalance !== '0x0' &&
          accounts.length < MAX_RESTORED_ACCOUNTS
        ) {
          await keyringController.addNewAccount(primaryKeyring);
          accounts = await keyringController.getAccounts();
          lastBalance = await this.getBalance(
            accounts[accounts.length - 1],
            ethQuery,
          );
        }
      } catch (error) {
        log.warn('ecf-wallet - stopped looking for used accounts', error);
        accounts = await keyringController.getAccounts();
      }

      // set new identities
      this.preferencesController.setAddresses(accounts);
      this.selectFirstIdentity();
      return vault;
    } finally {
      releaseLock();
    }
  }

  /**
   * Get an account balance from the AccountTracker or request it directly from the network.
   *
   * @param {string} address - The account address
   * @param {EthQuery} ethQuery - The EthQuery instance to use when asking the network
   * @returns {Promise<string>} The balance, as a hex string.
   */
  getBalance(address, ethQuery) {
    return new Promise((resolve, reject) => {
      const cached = this.accountTracker.store.getState().accounts[address];

      if (cached && cached.balance) {
        resolve(cached.balance);
      } else {
        ethQuery.getBalance(address, (error, balance) => {
          if (error) {
            reject(error);
            log.error(error);
          } else {
            resolve(balance || '0x0');
          }
        });
      }
    });
  }

  /**
   * Addresses the user already knows, for the on-device transaction checks.
   *
   * @returns {object} Lower-case sets of the user's accounts, contacts and tracked tokens.
   */
  getSecurityContext() {
    const { identities = {}, tokens = [] } =
      this.preferencesController.store.getState();
    const { addressBook = {} } = this.addressBookController.state;
    const contacts = Object.values(addressBook).flatMap((entries) =>
      Object.keys(entries || {}),
    );
    return {
      ownAccounts: new Set(
        Object.keys(identities).map((address) => address.toLowerCase()),
      ),
      contacts: new Set(contacts.map((address) => address.toLowerCase())),
      tokenContracts: new Set(
        tokens.map(({ address }) => address.toLowerCase()),
      ),
    };
  }

  /**
   * Runs the on-device checks for typed data, such as token permits. A failing
   * check must not block the request, so errors yield an alert that the
   * checks failed.
   *
   * @param {object} msgParams - The params passed to eth_signTypedData.
   * @returns {Promise<object[]>} Alerts, most severe first.
   */
  async getTypedDataAlerts(msgParams) {
    try {
      return await getTypedDataAlerts({
        data: msgParams.data,
        getCode: (address) => this.txController.query.getCode(address),
        ownAccounts: this.getSecurityContext().ownAccounts,
      });
    } catch (error) {
      log.warn('Typed data checks failed', error);
      return [checksFailedAlert()];
    }
  }

  getCurrentNetwork = () => {
    return this.networkController.store.getState().network;
  };

  /**
   * Submits the user's password and attempts to unlock the vault.
   * Also synchronizes the preferencesController, to ensure its schema
   * is up to date with known accounts once the vault is decrypted.
   *
   * @param {string} password - The user's password
   * @returns {Promise<object>} The keyringController update.
   */
  async submitPassword(password) {
    await this.keyringController.submitPassword(password);

    // The vault is open from here. Priming the block tracker reaches the
    // network, which can take as long as the RPC takes to time out, and an
    // unreachable network does not mean the password was wrong, so the
    // unlock neither waits for it nor fails with it.
    this.blockTracker.checkForLatestBlock().catch((error) => {
      log.error(
        'ecf-wallet - unlocked, but could not reach the network',
        error,
      );
    });

    return this.keyringController.fullUpdate();
  }

  /**
   * Clears the clipboard after a delay, once a secret has been copied.
   *
   * @returns {Promise<boolean>} Whether the clear was scheduled.
   */
  async scheduleClipboardClear() {
    return this.opts.clipboardCleaner
      ? this.opts.clipboardCleaner.schedule()
      : false;
  }

  /**
   * Clears the clipboard now.
   *
   * @returns {Promise<boolean>} Whether the clipboard was cleared.
   */
  async clearClipboard() {
    return this.opts.clipboardCleaner
      ? this.opts.clipboardCleaner.clear()
      : false;
  }

  /**
   * @typedef {object} Identity
   * @property {string} name - The account nickname.
   * @property {string} address - The account's ethereum address, in lower case.
   */

  /**
   * Sets the first address in the state to the selected address
   */
  selectFirstIdentity() {
    const { identities } = this.preferencesController.store.getState();
    const address = Object.keys(identities)[0];
    this.preferencesController.setSelectedAddress(address);
  }

  //
  // Account Management
  //

  /**
   * Adds a new account to the default (first) HD seed phrase Keyring.
   *
   * @returns {Promise<object>} keyState
   */
  async addNewAccount() {
    return this._addAccount(this._getPrimaryKeyring(), {
      verifySeedPhrase: true,
    });
  }

  /**
   * Adds an account to a keyring, records it in preferences and selects it.
   *
   * @param {object} keyring - The keyring to add the account to.
   * @param {object} [options] - Options.
   * @param {string} [options.label] - A label for the new account.
   * @param {boolean} [options.verifySeedPhrase] - Whether to check the seed
   * phrase before the new account is recorded.
   * @returns {Promise<object>} keyState
   */
  async _addAccount(keyring, { label, verifySeedPhrase = false } = {}) {
    const { keyringController, preferencesController } = this;
    const oldAccounts = await keyringController.getAccounts();
    const keyState = await keyringController.addNewAccount(keyring);
    const newAccounts = await keyringController.getAccounts();

    if (verifySeedPhrase) {
      await this.verifySeedPhrase();
    }

    preferencesController.setAddresses(newAccounts);
    newAccounts.forEach((address) => {
      if (!oldAccounts.includes(address)) {
        if (label) {
          preferencesController.setAccountLabel(address, label);
        }
        preferencesController.setSelectedAddress(address);
      }
    });

    const { identities } = preferencesController.store.getState();
    return { ...keyState, identities };
  }

  /**
   * Returns the first HD seed phrase keyring.
   *
   * @returns {object} The primary keyring.
   */
  _getPrimaryKeyring() {
    const primaryKeyring =
      this.keyringController.getKeyringsByType('HD Key Tree')[0];
    if (!primaryKeyring) {
      throw new Error('EcfWalletController - No HD Key Tree found');
    }
    return primaryKeyring;
  }

  /**
   * Verifies the validity of the current vault's seed phrase.
   *
   * Validity: seed phrase restores the accounts belonging to the current vault.
   *
   * Called when the first account is created and on unlocking the vault. It
   * does not return the seed phrase; getSeedPhrase does, given the password.
   */
  async verifySeedPhrase() {
    await this._getVerifiedSeedPhrase();
  }

  /**
   * Returns the current vault's seed phrase, after checking the password, so
   * that script running in a wallet page cannot read it without the password.
   *
   * @param {string} password - The wallet password.
   * @returns {Promise<string>} The verified seed phrase.
   */
  async getSeedPhrase(password) {
    await this._checkPassword(password);
    return this._getVerifiedSeedPhrase();
  }

  /**
   * Returns an account's private key, after checking the password.
   *
   * @param {string} address - The account to export.
   * @param {string} password - The wallet password.
   * @returns {Promise<string>} The private key.
   */
  async exportAccount(address, password) {
    await this._checkPassword(password);
    return this.keyringController.exportAccount(address);
  }

  /**
   * Re-encrypts the vault under a new password. The keyring controller checks
   * the current password against the vault, failing with
   * INCORRECT_PASSWORD_MESSAGE, and enforces the password rules itself.
   *
   * @param {string} oldPassword - The current wallet password.
   * @param {string} newPassword - The new wallet password.
   */
  async changePassword(oldPassword, newPassword) {
    await this.keyringController.changePassword(oldPassword, newPassword);
  }

  /**
   * Checks the wallet password, failing with INCORRECT_PASSWORD_MESSAGE so
   * that the UI can tell a wrong password from other failures.
   *
   * @param {string} password - The wallet password.
   */
  async _checkPassword(password) {
    try {
      await this.keyringController.verifyPassword(password);
    } catch (_) {
      throw new Error(INCORRECT_PASSWORD_MESSAGE);
    }
  }

  /**
   * Reads the seed phrase and checks that it restores the vault's accounts.
   *
   * @returns {Promise<string>} The verified seed phrase.
   */
  async _getVerifiedSeedPhrase() {
    const primaryKeyring = this._getPrimaryKeyring();

    const serialized = await primaryKeyring.serialize();
    // The keyring serializes its mnemonic as UTF-8 bytes.
    const seedWords = mnemonicToString(serialized.mnemonic);

    const accounts = await primaryKeyring.getAccounts();
    if (accounts.length < 1) {
      throw new Error('EcfWalletController - No accounts found');
    }

    try {
      await seedPhraseVerifier.verifyAccounts(accounts, seedWords);
      return seedWords;
    } catch (err) {
      log.error(err.message);
      throw err;
    }
  }

  /**
   * Removes an account from state / storage.
   *
   * @param {string} address - A hex address
   * @returns {Promise<string>} The removed address.
   */
  async removeAccount(address) {
    // Remove all associated permissions
    await this.permissionsController.removeAllAccountPermissions(address);
    // Remove account from the preferences controller
    this.preferencesController.removeAddress(address);
    // Remove account from the account tracker controller
    this.accountTracker.removeAccount([address]);

    // Remove account from the keyring
    await this.keyringController.removeAccount(address);
    return address;
  }

  /**
   * Imports an account with the specified import strategy.
   * These are defined in app/scripts/account-import-strategies
   * Each strategy represents a different way of serializing an Ethereum key pair.
   *
   * @param {string} strategy - A unique identifier for an account import strategy.
   * @param {any} args - The data required by that strategy to import an account.
   */
  async importAccountWithStrategy(strategy, args) {
    const privateKey = await accountImporter.importAccount(strategy, args);
    const keyring = await this.keyringController.addNewKeyring(
      'Simple Key Pair',
      [privateKey],
    );
    const accounts = await keyring.getAccounts();
    // update accounts in preferences controller
    const allAccounts = await this.keyringController.getAccounts();
    this.preferencesController.setAddresses(allAccounts);
    // set new account as selected
    await this.preferencesController.setSelectedAddress(accounts[0]);
  }

  // ---------------------------------------------------------------------------
  // Identity Management (signature operations)

  /**
   * Called when a Dapp suggests a new tx to be signed.
   * this wrapper needs to exist so we can provide a reference to
   *  "newUnapprovedTransaction" before "txController" is instantiated
   *
   * @param {object} txParams - The params of the transaction.
   * @param {object} req - (optional) the original request, containing the origin
   * @returns {Promise<string>} The hash of the transaction after being submitted to the network.
   */
  async newUnapprovedTransaction(txParams, req) {
    return await this.txController.newUnapprovedTransaction(txParams, req);
  }

  /**
   * Refuses every request still waiting for the user, as upstream does when
   * the user closes the notification window, so that no site is left
   * waiting on a prompt that is gone. A site waiting only for the wallet to
   * unlock keeps waiting, as upstream's does; it is answered on unlock.
   */
  async rejectPendingApprovals() {
    const rejections = [
      ...Object.values(
        this.txController.txStateManager.getUnapprovedTxList(),
      ).map(
        ({ id }) =>
          () =>
            this.txController.cancelTransaction(id),
      ),
      ...[
        this.personalMessageManager,
        this.typedMessageManager,
        this.decryptMessageManager,
        this.encryptionPublicKeyManager,
      ].flatMap((messageManager) =>
        Object.values(messageManager.getUnapprovedMsgs()).map(
          ({ id }) =>
            () =>
              messageManager.rejectMsg(id),
        ),
      ),
      ...this.permissionsController.approvals.store
        .getState()
        .permissionsRequests.map(
          ({ metadata }) =>
            () =>
              this.permissionsController.rejectPermissionsRequest(metadata.id),
        ),
      () => this.networkRequestController.rejectAll(),
      () => this.preferencesController.rejectPendingWatchAssets(),
    ];
    // One failure must not leave the other sites waiting.
    for (const reject of rejections) {
      try {
        await reject();
      } catch (error) {
        log.error(error);
      }
    }
  }

  //=============================================================================
  // END (VAULT / KEYRING RELATED METHODS)
  //=============================================================================

  /**
   * Allows a user to attempt to cancel a previously submitted transaction by creating a new
   * transaction.
   *
   * @param {number} originalTxId - the id of the txMeta that you want to attempt to cancel
   * @param {string} [customGasPrice] - the hex value to use for the cancel transaction
   * @returns {object} ecf-wallet state
   */
  async createCancelTransaction(originalTxId, customGasPrice) {
    await this.txController.createCancelTransaction(
      originalTxId,
      customGasPrice,
    );
    const state = await this.getState();
    return state;
  }

  async createSpeedUpTransaction(originalTxId, customGasPrice, customGasLimit) {
    await this.txController.createSpeedUpTransaction(
      originalTxId,
      customGasPrice,
      customGasLimit,
    );
    const state = await this.getState();
    return state;
  }

  estimateGas(estimateGasParams) {
    // The query is promise-returning (pify), so a callback passed here would be
    // forwarded to the node as an RPC argument and never called, leaving the
    // send screen waiting on a gas estimate that never arrives.
    return this.txController.txGasUtil.query.estimateGas(estimateGasParams);
  }

  //=============================================================================
  // SETUP
  //=============================================================================

  /**
   * A runtime.MessageSender object, as provided by the browser:
   *
   * @see https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/runtime/MessageSender
   * @typedef {object} MessageSender
   * @property {object} [tab] - The tab that opened the connection, if any.
   * @property {string} [id] - The ID of the extension that opened the connection.
   * @property {string} [url] - The URL of the page or frame that opened the connection.
   */

  /**
   * Used to create a multiplexed stream for connecting to an untrusted context
   * like a Dapp or other extension.
   *
   * @param {*} connectionStream - The Duplex stream to connect to.
   * @param {MessageSender} sender - The sender of the messages on this stream
   */
  setupUntrustedCommunication(connectionStream, sender) {
    if (this.phishingGuard.checkForPhishing(sender)) {
      return;
    }

    const isOtherExtension = sender.id && sender.id !== extension.runtime.id;
    if (!isOtherExtension && !pageOrigin(sender)) {
      log.debug('ecf-wallet - no provider for an opaque origin', sender.url);
      return;
    }

    // setup multiplexing
    const mux = setupMultiplex(connectionStream);

    // messages between inpage and background
    this.siteConnections.setupProviderConnection(
      mux.createStream('provider'),
      sender,
    );
  }

  /**
   * Used to create a multiplexed stream for connecting to a trusted context,
   * like our own user interfaces, which have the provider APIs, but also
   * receive the exported API from this controller, which includes trusted
   * functions, like the ability to approve transactions or sign messages.
   *
   * @param {*} connectionStream - The duplex stream to connect to.
   * @param {MessageSender} sender - The sender of the messages on this stream
   */
  setupTrustedCommunication(connectionStream, sender) {
    // setup multiplexing
    const mux = setupMultiplex(connectionStream);
    // connect features
    this.setupControllerConnection(mux.createStream('controller'));
    this.siteConnections.setupProviderConnection(
      mux.createStream('provider'),
      sender,
      true,
    );
  }

  /**
   * Serves our API to a wallet UI over a JSON-RPC stream, and pushes state
   * updates to it.
   *
   * @param {*} outStream - The stream to provide our API over.
   */
  setupControllerConnection(outStream) {
    const api = this.getApi();
    // report new active controller connection
    this.activeControllerConnections += 1;
    this.emit('controllerConnectionChanged', this.activeControllerConnections);
    outStream.on('data', createMetaRPCHandler(api, outStream));
    // push updates to the UI
    const sendUpdate = (update) => {
      if (!outStream.destroyed && !outStream.writableEnded) {
        outStream.write({
          jsonrpc: '2.0',
          method: 'sendUpdate',
          params: [update],
        });
      }
    };
    this.on('update', sendUpdate);
    eos(outStream, (err) => {
      this.removeListener('update', sendUpdate);
      this.activeControllerConnections -= 1;
      this.emit(
        'controllerConnectionChanged',
        this.activeControllerConnections,
      );
      // report any error
      if (err && !isPrematureClose(err)) {
        log.error(err);
      }
    });
  }

  /**
   * Unlocking shares each origin's permitted accounts with its providers again.
   */
  _onUnlock() {
    this.siteConnections.sendProviderStateToAll();
    this.postQuantumAccounts.syncInBackground();
    this.emit('unlock');
    this.emit('siteStateChanged');
  }

  /**
   * Locking hides all accounts from sites. This must reach every connection,
   * unlike notifications sent while unlocked.
   */
  _onLock() {
    this.txController.checkWalletRequests();
    this.siteConnections.notifyAll(NOTIFICATION_NAMES.accountsChanged, []);
    this.emit('siteStateChanged');
  }

  /**
   * Tells providers about network changes. The chain is not secret, so this
   * is sent whether or not the wallet is locked.
   *
   * @param {object} memState - The new memState
   */
  _onStateUpdate(memState) {
    const networkState = this.getProviderNetworkState(memState);
    if (!networkState.chainId) {
      return;
    }
    const { lastProviderNetworkState: last } = this;
    if (
      last &&
      last.chainId === networkState.chainId &&
      last.networkVersion === networkState.networkVersion &&
      last.isConnected === networkState.isConnected
    ) {
      return;
    }
    this.lastProviderNetworkState = networkState;
    this.siteConnections.notifyAll(
      NOTIFICATION_NAMES.chainChanged,
      networkState,
    );
    // Not for the first state after the background starts, which is no change,
    // nor for the network going down and up.
    if (last && last.chainId !== networkState.chainId) {
      this.emit('siteStateChanged');
    }
  }

  // handlers

  /**
   * Handle a KeyringController update
   *
   * @param {object} state - the KC state
   * @returns {Promise<void>}
   * @private
   */
  async _onKeyringControllerUpdate(state) {
    const { keyrings } = state;
    const addresses = keyrings.reduce(
      (acc, { accounts }) => acc.concat(accounts),
      [],
    );

    if (!addresses.length) {
      return;
    }

    // Ensure preferences + identities controller know about all addresses
    this.preferencesController.syncAddresses(addresses);
    this._syncTrackedAccounts(addresses);

    // A new account may already be post-quantum on this network.
    const key = addresses.join();
    if (key !== this._postQuantumSyncedAddresses) {
      this._postQuantumSyncedAddresses = key;
      this.postQuantumAccounts.syncInBackground();
    }
  }

  /**
   * Tracks the balances of the wallet's accounts and of the hardware wallet
   * accounts listed on the connect page, and stops tracking any others.
   *
   * @param {string[]} addresses - The wallet's accounts.
   * @private
   */
  _syncTrackedAccounts(addresses) {
    this.accountTracker.syncWithAddresses([
      ...new Set([...addresses, ...this.hardwareAccounts.previewAddresses]),
    ]);
  }

  // misc

  /**
   * A method for emitting the full ecf-wallet state to all registered listeners.
   *
   * @private
   */
  privateSendUpdate() {
    this.emit('update', this.getState());
  }

  /**
   * Checks whether the vault is unlocked.
   *
   * @returns {boolean} Whether the extension is unlocked.
   */
  isUnlocked() {
    return this.keyringController.memStore.getState().isUnlocked;
  }

  //=============================================================================
  // MISCELLANEOUS
  //=============================================================================

  /**
   * Returns the nonce the account's next transaction will use, counting the
   * ones waiting to be mined.
   *
   * @param {string} address - The hex string address for the transaction
   * @returns {Promise<string>} The pending nonce, as hex.
   */
  async getPendingNonce(address) {
    // Transactions are stored with lowercase addresses; a site may pass a
    // checksummed one.
    const { nextNonce, releaseLock } =
      await this.txController.nonceTracker.getNonceLock(address.toLowerCase());

    releaseLock();
    return `0x${nextNonce.toString(16)}`;
  }

  /**
   * Locks ecf-wallet
   *
   * @returns {Promise<object>} The keyring controller's memory state.
   */
  setLocked() {
    this.hardwareAccounts.previewAddresses.clear();
    return this.keyringController.setLocked();
  }
}
