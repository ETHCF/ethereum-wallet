import { rpcErrors } from '@metamask/rpc-errors';
import log from 'loglevel';

import { normalizeChainId } from './network/chain-utils';
import { POST_QUANTUM_STATUS } from './transactions/post-quantum';

const POST_QUANTUM_MESSAGE_ERROR =
  'Post-quantum accounts cannot produce ECDSA signatures on this network';

/**
 * Finds the wallet's accounts that migrated to post-quantum keys, and keeps
 * them from signing messages with the ECDSA keys they gave up.
 */
export default class PostQuantumAccounts {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {object} options.networkController - Knows the selected chain.
   * @param {object} options.preferencesController - Records migrated accounts.
   * @param {object} options.keyringController - Holds the accounts.
   * @param {object} options.txController - Counts network changes.
   * @param {object} options.postQuantumNetwork - Knows which networks have
   * post-quantum accounts.
   * @param {object} options.postQuantumTransactions - Reads accounts' status.
   * @param {object} options.personalMessageManager - Holds personal_sign requests.
   * @param {object} options.typedMessageManager - Holds eth_signTypedData requests.
   * @param {Function} options.isUnlocked - Whether the wallet is unlocked.
   */
  constructor({
    networkController,
    preferencesController,
    keyringController,
    txController,
    postQuantumNetwork,
    postQuantumTransactions,
    personalMessageManager,
    typedMessageManager,
    isUnlocked,
  }) {
    this.networkController = networkController;
    this.preferencesController = preferencesController;
    this.keyringController = keyringController;
    this.txController = txController;
    this.postQuantumNetwork = postQuantumNetwork;
    this.postQuantumTransactions = postQuantumTransactions;
    this.personalMessageManager = personalMessageManager;
    this.typedMessageManager = typedMessageManager;
    this._isUnlocked = isUnlocked;
  }

  /**
   * Checks the chain for wallet accounts already migrated to their
   * post-quantum key that the wallet has no record of, such as a new or
   * restored account, and records them. Run when the network changes, the
   * wallet unlocks and accounts are added. Signing does not depend on it: each
   * transaction checks the chain itself.
   */
  async syncPostQuantumAccounts() {
    if (
      !this.postQuantumNetwork.isPostQuantumNetwork() ||
      !this._isUnlocked()
    ) {
      return;
    }
    const chainId = normalizeChainId(this.networkController.getChainId());
    const { networkGeneration } = this.txController;
    const { vaultGeneration } = this.keyringController;
    const assertCurrent = () => {
      this.txController.assertNetworkGeneration(networkGeneration);
      this.keyringController.assertVaultGeneration(vaultGeneration);
    };
    const addresses = await this.keyringController.getAccounts();
    for (const address of addresses) {
      // Stop if the network changed under the check.
      if (normalizeChainId(this.networkController.getChainId()) !== chainId) {
        return;
      }
      try {
        if (
          await this.postQuantumTransactions.recordIfMigrated(
            address,
            chainId,
            assertCurrent,
          )
        ) {
          this.rejectMigratedMessages(address, chainId);
        }
      } catch (error) {
        log.warn('Could not check whether an account is post-quantum', error);
      }
    }
  }

  /** Runs syncPostQuantumAccounts without waiting for it. */
  syncInBackground() {
    this.syncPostQuantumAccounts().catch((error) => {
      log.warn('Could not check for post-quantum accounts', error);
    });
  }

  /**
   * Refuses the signature requests still waiting for an account whose ECDSA key
   * was disabled.
   *
   * @param {string} address - The migrated account.
   * @param {string} chainId - The chain it migrated on, 0x-prefixed hex.
   */
  rejectMigratedMessages(address, chainId) {
    for (const manager of [
      this.personalMessageManager,
      this.typedMessageManager,
    ]) {
      for (const msg of Object.values(manager.getUnapprovedMsgs())) {
        if (
          normalizeChainId(msg.chainId) === chainId &&
          msg.msgParams.from?.toLowerCase() === address.toLowerCase()
        ) {
          manager.errorMessage(
            msg.id,
            rpcErrors.invalidRequest(POST_QUANTUM_MESSAGE_ERROR),
          );
        }
      }
    }
  }

  /**
   * Refuses ECDSA message signatures from an account whose ECDSA key is
   * disabled on the selected network: EIP-8151 stops ecrecover accepting
   * them for the account, and its code has no ERC-1271, so a signature
   * would be useless to the site and misleading to the user.
   *
   * @param {string} address - The signing account.
   * @param {string} [queuedChainId] - Network when the wallet queued this request.
   */
  async assertCanSignMessages(address, queuedChainId) {
    if (!address) {
      return;
    }
    const chainId = normalizeChainId(this.networkController.getChainId());
    const queued = normalizeChainId(queuedChainId);
    if (
      queued &&
      queued !== chainId &&
      this.postQuantumNetwork.hasPostQuantumNetwork(queued)
    ) {
      throw rpcErrors.invalidRequest('Network changed before message approval');
    }
    if (!this.postQuantumNetwork.isPostQuantumNetwork()) {
      return;
    }
    const { networkGeneration } = this.txController;
    const { status } = await this.postQuantumTransactions.getStatus(address);
    this.txController.assertNetworkGeneration(networkGeneration);
    if (chainId !== normalizeChainId(this.networkController.getChainId())) {
      throw rpcErrors.invalidRequest('Network changed during message approval');
    }
    // Migration can finish after the node read starts, even after the
    // manager has claimed this approval and removed it from the queue.
    if (
      status !== POST_QUANTUM_STATUS.NONE ||
      this.preferencesController.getPostQuantumAccount(chainId, address)
        ?.migratedAt
    ) {
      this.rejectMigratedMessages(address, chainId);
      throw rpcErrors.invalidRequest(POST_QUANTUM_MESSAGE_ERROR);
    }
  }
}
