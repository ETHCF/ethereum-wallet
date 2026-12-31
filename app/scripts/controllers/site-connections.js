import {
  createEthFilterMiddleware,
  createSubscriptionMiddleware,
} from '@metamask/eth-json-rpc-filters';
import { providerAsMiddleware } from '@metamask/eth-json-rpc-middleware';
import {
  JsonRpcEngine,
  createAsyncMiddleware,
} from '@metamask/json-rpc-engine';
import { createEngineStream } from '@metamask/json-rpc-middleware-stream';
import log from 'loglevel';
import { nanoid } from 'nanoid';
import pump from 'pump';

import createDupeReqFilterStream from '../lib/createDupeReqFilterStream';
import createFilterIdMiddleware from '../lib/createFilterIdMiddleware';
import createLoggerMiddleware from '../lib/createLoggerMiddleware';
import createMethodBlockMiddleware from '../lib/createMethodBlockMiddleware';
import createOnboardingMiddleware from '../lib/createOnboardingMiddleware';
import createOriginMiddleware from '../lib/createOriginMiddleware';
import createTabIdMiddleware from '../lib/createTabIdMiddleware';
import { externalExtensionOrigin, pageOrigin } from '../lib/sender-origin';
import { isPrematureClose } from '../lib/stream-utils';
import { NOTIFICATION_NAMES } from './permissions/enums';

/**
 * Serves the Ethereum provider to sites, other extensions and the wallet's own
 * pages, and notifies the open connections of changes.
 */
export default class SiteConnections {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {Function} options.getExtensionId - Returns the wallet's own extension ID.
   * @param {object} options.permissionsController - Limits what a site can do.
   * @param {object} options.networkRequestController - Handles requests to add
   * or switch networks.
   * @param {object} options.onboardingController - Handles onboarding requests.
   * @param {object} options.preferencesController - Handles token suggestions.
   * @param {object} options.originThrottler - Limits repeated prompts.
   * @param {Function} options.getProviderAndBlockTracker - Returns the
   * selected network's provider and blockTracker.
   * @param {Function} options.isUnlocked - Whether the wallet is unlocked.
   * @param {Function} options.getAccounts - Resolves to the accounts an origin
   * may see now.
   * @param {Function} options.getNetworkState - Returns the network part of a
   * provider's state.
   * @param {Function} options.getProviderState - Resolves to the state an
   * origin's provider starts from.
   * @param {Function} options.onSiteStateChanged - Called when sites without a
   * connection may have missed a change.
   */
  constructor({
    getExtensionId,
    permissionsController,
    networkRequestController,
    onboardingController,
    preferencesController,
    originThrottler,
    getProviderAndBlockTracker,
    isUnlocked,
    getAccounts,
    getNetworkState,
    getProviderState,
    onSiteStateChanged,
  }) {
    this._getExtensionId = getExtensionId;
    this.permissionsController = permissionsController;
    this.networkRequestController = networkRequestController;
    this.onboardingController = onboardingController;
    this.preferencesController = preferencesController;
    this.originThrottler = originThrottler;
    this._getProviderAndBlockTracker = getProviderAndBlockTracker;
    this._isUnlocked = isUnlocked;
    this._getAccounts = getAccounts;
    this._getNetworkState = getNetworkState;
    this._getProviderState = getProviderState;
    this._onSiteStateChanged = onSiteStateChanged;
    // external connections by origin
    // Do not modify directly. Use the associated methods.
    this.connections = {};
  }

  /**
   * A method for serving our ethereum provider over a given stream.
   *
   * @param {*} outStream - The stream to provide over.
   * @param {object} sender - The sender of the messages on this stream
   * @param {boolean} isInternal - True if this is a connection with an internal process
   */
  setupProviderConnection(outStream, sender, isInternal) {
    let extensionId;
    if (sender.id && sender.id !== this._getExtensionId()) {
      extensionId = sender.id;
    }
    // Another extension is its own site, with its own permissions. Its
    // sender.url is whatever page its script runs on, and using that would
    // hand it the permissions the user gave that page.
    let origin;
    if (isInternal) {
      origin = 'ecf-wallet';
    } else if (extensionId) {
      origin = externalExtensionOrigin(sender);
    } else {
      origin = pageOrigin(sender);
      if (!origin) {
        throw new Error('EcfWalletController - no origin for the connection');
      }
    }
    let tabId;
    if (sender.tab && sender.tab.id) {
      tabId = sender.tab.id;
    }

    const engine = this.setupProviderEngine({
      origin,
      location: sender.url,
      extensionId,
      tabId,
      isInternal,
    });

    // setup connection
    const providerStream = createEngineStream({ engine });

    const connectionId = this.addConnection(origin, { engine });

    pump(
      outStream,
      createDupeReqFilterStream(),
      providerStream,
      outStream,
      (err) => {
        // handle any middleware cleanup
        engine.destroy();
        connectionId && this.removeConnection(origin, connectionId);
        if (err && !isPrematureClose(err)) {
          log.error(err);
        }
      },
    );

    if (!isInternal) {
      // A page reconnecting after the background restarted may have missed
      // changes; the provider ignores notifications that change nothing.
      this._sendProviderState(origin, engine);
    }
  }

  /**
   * Sends the current chain and accounts to one provider connection.
   *
   * @param {string} origin - The connection's origin
   * @param {object} engine - The connection's RPC engine
   */
  async _sendProviderState(origin, engine) {
    try {
      const accounts = await this._getAccounts(origin);
      const networkState = this._getNetworkState();
      // Without a chain ID the provider would reject the update; one follows
      // from the wallet when the network reports it.
      if (networkState.chainId) {
        this._notify(engine, NOTIFICATION_NAMES.chainChanged, networkState);
      }
      this._notify(engine, NOTIFICATION_NAMES.accountsChanged, accounts);
    } catch (error) {
      log.warn('ecf-wallet - could not send provider state', error);
    }
  }

  /**
   * A method for creating a provider that is safely restricted for the requesting domain.
   *
   * @param {object} options - Provider engine options
   * @param {string} options.origin - The origin of the sender
   * @param {string} options.location - The full URL of the sender
   * @param {string} [options.extensionId] - The extension ID of the sender, if the sender is an external extension
   * @param {number} [options.tabId] - The tab ID of the sender - if the sender is within a tab
   * @param {boolean} [options.isInternal] - True if called for a connection to an internal process
   * @returns {JsonRpcEngine} The provider engine.
   */
  setupProviderEngine({
    origin,
    location,
    extensionId,
    tabId,
    isInternal = false,
  }) {
    // setup json rpc engine stack
    const engine = new JsonRpcEngine();
    const { provider, blockTracker } = this._getProviderAndBlockTracker();

    // create filter polyfill middleware
    const filterMiddleware = createEthFilterMiddleware({
      provider,
      blockTracker,
    });

    // create subscription polyfill middleware
    const subscriptionManager = createSubscriptionMiddleware({
      provider,
      blockTracker,
    });
    subscriptionManager.events.on('notification', (message) =>
      engine.emit('notification', message),
    );

    // append origin to each request
    engine.push(createOriginMiddleware({ origin }));
    // refuse unsafe methods before any permission or approval prompt
    engine.push(createMethodBlockMiddleware());
    if (!isInternal) {
      // The provider requests its initial state; later changes are notifications.
      engine.push(
        createAsyncMiddleware(async (req, res, next) => {
          if (req.method !== 'metamask_getProviderState') {
            await next();
            return;
          }
          res.result = await this._getProviderState(origin);
        }),
      );
    }
    if (!isInternal) {
      // refuse prompts from a site whose requests were just rejected repeatedly
      engine.push(this.originThrottler.createMiddleware({ origin }));
    }
    // network add and switch requests, each approved by the user
    engine.push(this.networkRequestController.createMiddleware({ origin }));
    // Set tabId on every request, to undefined when the sender has no tab: the
    // engine copies the caller's fields, so a sender could otherwise supply one.
    engine.push(createTabIdMiddleware({ tabId }));
    // logging
    engine.push(createLoggerMiddleware({ origin }));
    engine.push(
      createOnboardingMiddleware({
        location,
        registerOnboarding: this.onboardingController.registerOnboarding,
      }),
    );
    // filter and subscription polyfills; filters get random IDs, so a page's
    // filter lost to a background restart is "not found", not someone else's
    engine.push(createFilterIdMiddleware());
    engine.push(filterMiddleware);
    engine.push(subscriptionManager.middleware);
    if (!isInternal) {
      // permissions
      engine.push(
        this.permissionsController.createMiddleware({ origin, extensionId }),
      );
    }
    // watch asset
    engine.push(
      this.preferencesController.requestWatchAsset.bind(
        this.preferencesController,
      ),
    );
    // forward to ecf-wallet primary provider
    engine.push(providerAsMiddleware(provider));
    return engine;
  }

  /**
   * Adds a reference to a connection by origin. Ignores the 'ecf-wallet' origin.
   * Caller must ensure that the returned id is stored such that the reference
   * can be deleted later.
   *
   * @param {string} origin - The connection's origin string.
   * @param {object} options - Data associated with the connection
   * @param {object} options.engine - The connection's JSON Rpc Engine
   * @returns {string} The connection's id (so that it can be deleted later)
   */
  addConnection(origin, { engine }) {
    if (origin === 'ecf-wallet') {
      return null;
    }

    if (!this.connections[origin]) {
      this.connections[origin] = {};
    }

    const id = nanoid();
    this.connections[origin][id] = {
      engine,
    };

    return id;
  }

  /**
   * Deletes a reference to a connection, by origin and id.
   * Ignores unknown origins.
   *
   * @param {string} origin - The connection's origin string.
   * @param {string} id - The connection's id, as returned from addConnection.
   */
  removeConnection(origin, id) {
    const connections = this.connections[origin];
    if (!connections) {
      return;
    }

    delete connections[id];

    if (Object.keys(connections).length === 0) {
      delete this.connections[origin];
    }
  }

  /**
   * Causes the RPC engines associated with the connections to the given origin
   * to emit a notification event with the given payload.
   * Does nothing if the extension is locked or the origin is unknown.
   *
   * @param {string} origin - The connection's origin string.
   * @param {any} payload - The event payload.
   */
  notifyConnections(origin, payload) {
    if (!this._isUnlocked()) {
      return;
    }
    // The origin's pages may be open without a connection.
    this._onSiteStateChanged();
    const connections = this.connections[origin];
    if (!connections) {
      return;
    }

    Object.values(connections).forEach(
      ({ engine }) => engine && engine.emit('notification', payload),
    );
  }

  /**
   * Causes the RPC engines associated with all connections to emit a
   * notification event with the given payload.
   * Does nothing if the extension is locked.
   *
   * @param {any} payload - The event payload.
   */
  notifyAllConnections(payload) {
    if (!this._isUnlocked()) {
      return;
    }

    this._forEachEngine((engine) => engine.emit('notification', payload));
    this._onSiteStateChanged();
  }

  /**
   * Calls a function with the RPC engine of each provider connection.
   *
   * @param {Function} callback - Called with each engine and its origin.
   */
  _forEachEngine(callback) {
    Object.entries(this.connections).forEach(([origin, connections]) => {
      Object.values(connections).forEach(
        ({ engine }) => engine && callback(engine, origin),
      );
    });
  }

  /**
   * Sends a provider notification over one connection.
   *
   * @param {object} engine - The connection's RPC engine.
   * @param {string} method - The notification method.
   * @param {any} params - The notification params.
   */
  _notify(engine, method, params) {
    engine.emit('notification', { jsonrpc: '2.0', method, params });
  }

  /** Sends every connection the current chain and its own site's accounts. */
  sendProviderStateToAll() {
    this._forEachEngine((engine, origin) =>
      this._sendProviderState(origin, engine),
    );
  }

  /**
   * Sends a provider notification over every connection, even while locked.
   *
   * @param {string} method - The notification method.
   * @param {any} params - The notification params.
   */
  notifyAll(method, params) {
    this._forEachEngine((engine) => this._notify(engine, method, params));
  }
}
