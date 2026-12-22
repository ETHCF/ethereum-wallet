import { rpcErrors } from '@metamask/rpc-errors';
import SafeEventEmitter from '@metamask/safe-event-emitter';

const noNetworkError = () =>
  rpcErrors.resourceUnavailable({
    message: 'No network has been chosen in this wallet yet.',
  });

/**
 * Stands in for a block tracker without polling anything. Listeners added to
 * it move to the real one when a network is chosen.
 */
class IdleBlockTracker extends SafeEventEmitter {
  getCurrentBlock() {
    return null;
  }

  async getLatestBlock() {
    throw noNetworkError();
  }

  async checkForLatestBlock() {
    throw noNetworkError();
  }
}

/**
 * Creates a client that contacts no one, for a new wallet whose user has not
 * chosen between the built-in networks and their own node.
 *
 * @returns {{ networkMiddleware: Function, blockTracker: object }} The
 * network middleware, which refuses every request, and its block tracker.
 */
export default function createIdleClient() {
  return {
    networkMiddleware: (_req, _res, _next, end) => end(noNetworkError()),
    blockTracker: new IdleBlockTracker(),
  };
}
