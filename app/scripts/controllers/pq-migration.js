/**
 * Migrates a mnemonic-backed account to a post-quantum (leanSPHINCS) account on
 * hegota-devnet-0, by spamoor's tested route: an EIP-7702 transaction
 * delegates the account to the migrator and calls it, and the migrator stores
 * keccak256(pk) and calls SETSELFDELEGATE (EIP-7851), leaving the account
 * with the code 0xef0101 || template. From then on its ECDSA key cannot send
 * transactions on that chain, and every transaction is a frame transaction
 * proven with the leanSPHINCS key.
 *
 * The migration never proves the new key on chain. With the canary setting
 * on, the wallet proves the key works first: it deploys a throwaway "canary"
 * account holding the same key hash and sends a frame transaction from it.
 * The setting is off by default: enabling post-quantum accounts on a chain
 * means this wallet has been tested there, and the key always verifies its
 * own signature locally. Nothing irreversible happens until prepare() has
 * succeeded and the user confirms complete().
 */
import { ObservableStore } from '@metamask/obs-store';
import log from 'loglevel';

import {
  CONTRACT_SALT,
  DEFAULT_POST_QUANTUM_CONFIG,
  canarySalt,
  classifyAccountCode,
  create2Address,
  deployerCalldata,
  ecdsaDisabledDelegation,
  migrateCalldata,
} from '../lib/pq/contracts';
import {
  bytesToHex,
  computeTxHash,
  serializeFrameTransaction,
  signLeanSphincsFrameTransaction,
  verifyLeanSphincsProofs,
} from '../lib/pq/frame-transaction';
import { verify } from '../lib/pq/leansphincs';
import {
  frameReceiptSucceeded,
  ordinaryReceiptSucceeded,
} from './transactions/post-quantum';

export { MIGRATION_STEPS } from '../lib/pq/migration-steps';

// Gas for the migration: the authorization, one new storage slot and
// SETSELFDELEGATE, with room for their EIP-8037 state gas (spamoor uses the
// same).
export const MIGRATION_GAS = 1000000;
// Gas for the canary's frame transaction call back to the account.
const CANARY_CALL_GAS = 30000;
const RECEIPT_POLL_MS = 3000;
const RECEIPT_TIMEOUT_MS = 5 * 60 * 1000;
// A chain node behind a load balancer may lag the one that confirmed a
// transaction, so reads that must see it are retried for a while.
const STATE_POLL_MS = 2000;
const STATE_ATTEMPTS = 15;

// 36 bytes, the leanSPHINCS message size.
// The confirmation page says why the wallet proposes each transaction.
const PURPOSES = Object.freeze({
  deployingContract: 'postQuantumPurposeDeployContract',
  deployingCanary: 'postQuantumPurposeDeployCanary',
  fundingCanary: 'postQuantumPurposeFundCanary',
  sendingMigration: 'postQuantumPurposeMigrate',
  sendingFirstTransaction: 'postQuantumPurposeFirstTransaction',
});

// An EIP-1193 user rejection.
const USER_REJECTED = 4001;

const PROBE_MESSAGE = 'ecf-wallet post-quantum key selftest';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sameHex(a, b) {
  return String(a).toLowerCase() === String(b).toLowerCase();
}

/**
 * Identifies what a migration's checks were run against. Checks passed on one
 * network, or before its quantum settings changed, say nothing about another.
 *
 * @param {string} chainId - The chain ID.
 * @param {object} config - The network's PostQuantumConfig.
 * @returns {string} The identifier.
 */
function networkKey(chainId, config) {
  return [
    Number(chainId),
    config.verifier,
    config.proofGas,
    config.deployer,
    config.template.address,
    config.migrator.address,
  ].join(':');
}

export default class PostQuantumMigrationController {
  /**
   * Creates the controller; it holds no state of its own beyond progress.
   *
   * @param {object} opts - Options.
   * @param {Function} opts.query - (method, params) => Promise: JSON-RPC on
   * the selected network.
   * @param {Function} opts.isEnabled - Whether migration is available: the
   * selected network has post-quantum accounts and the user opted in.
   * @param {Function} [opts.getConfig] - The selected network's
   * PostQuantumConfig (see lib/pq/contracts.js).
   * @param {Function} [opts.shouldRunCanary] - Whether prepare() sends a test
   * transaction from a canary account before the migration. Default: no.
   * @param {Function} opts.getChainId - The selected chain's ID, as hex.
   * @param {object} opts.keyringController - The keyring controller.
   * @param {object} opts.preferencesController - The preferences controller.
   * @param {object} opts.txController - The transaction controller.
   * @param {Function} [opts.onMigrated] - Called once the chain confirms migration.
   * @param {Function} [opts.sleep] - Waits; replaced in tests.
   */
  constructor({
    query,
    isEnabled,
    getConfig = () => DEFAULT_POST_QUANTUM_CONFIG,
    shouldRunCanary = () => false,
    getChainId,
    keyringController,
    preferencesController,
    txController,
    onMigrated,
    sleep: wait = sleep,
  }) {
    this.query = query;
    this.isEnabled = isEnabled;
    this.getConfig = getConfig;
    this.shouldRunCanary = shouldRunCanary;
    this.getChainId = getChainId;
    this.keyringController = keyringController;
    this.preferencesController = preferencesController;
    this.txController = txController;
    this.onMigrated = onMigrated;
    this.sleep = wait;
    this.store = new ObservableStore({ postQuantumMigration: {} });
    this._running = new Set();
  }

  _setProgress(address, update) {
    const { postQuantumMigration } = this.store.getState();
    const key = address.toLowerCase();
    this.store.updateState({
      postQuantumMigration: {
        ...postQuantumMigration,
        [key]: { ...(postQuantumMigration[key] || {}), ...update },
      },
    });
  }

  _clearProgress(address) {
    const { [address.toLowerCase()]: _cleared, ...others } =
      this.store.getState().postQuantumMigration;
    this.store.updateState({ postQuantumMigration: others });
  }

  _getProgress(address) {
    return this.store.getState().postQuantumMigration[address.toLowerCase()];
  }

  _assertAvailable(address) {
    if (!this.isEnabled()) {
      throw new Error(
        'Post-quantum migration needs a quantum-resistant network selected and, on the Hegota devnet, the experimental setting on',
      );
    }
    if (!sameHex(this.preferencesController.getSelectedAddress(), address)) {
      throw new Error('Select the account to migrate first');
    }
  }

  // RPC requests use a swappable provider. Bind a whole operation, including
  // time spent on the confirmation page, to the account and network it began on.
  _context(address) {
    this._assertAvailable(address);
    const chainId = this.getChainId();
    const config = this.getConfig();
    const network = networkKey(chainId, config);
    const progress = this._getProgress(address);
    if (
      progress &&
      progress.network !== network &&
      !this._running.has(address.toLowerCase())
    ) {
      this._clearProgress(address);
    }
    const { networkGeneration } = this.txController;
    const { vaultGeneration } = this.keyringController;
    const assertCurrent = () => {
      if (
        this.getChainId() !== chainId ||
        this.txController.networkGeneration !== networkGeneration ||
        this.keyringController.vaultGeneration !== vaultGeneration
      ) {
        throw new Error(
          'Network or wallet changed during migration. Start again.',
        );
      }
      this._assertAvailable(address);
    };
    const query = async (...args) => {
      assertCurrent();
      const result = await this.query(...args);
      assertCurrent();
      return result;
    };
    return { chainId, config, network, assertCurrent, query };
  }

  async _migrationKey(address, context) {
    const pq = await this.keyringController.getPostQuantumKey(address);
    context.assertCurrent();
    if (pq.hbkd.source !== 'mnemonic') {
      throw new Error(
        'Migration requires an account backed by a recovery phrase',
      );
    }
    return pq;
  }

  async _run(address, fn) {
    const key = address.toLowerCase();
    if (this._running.has(key)) {
      throw new Error('A migration step is already running for this account');
    }
    this._running.add(key);
    try {
      return await fn();
    } catch (error) {
      this._setProgress(address, { error: error.message });
      throw error;
    } finally {
      this._running.delete(key);
      this._setProgress(address, { running: false });
    }
  }

  /**
   * What the wallet knows about migrating an account: its key, its code, the
   * contracts and the canary.
   *
   * @param {string} address - The account.
   * @returns {Promise<object>} The account's migration info.
   */
  async getInfo(address) {
    const context = this._context(address);
    const { config } = context;
    const pq = await this._migrationKey(address, context);
    const [code, template, migrator] = await Promise.all([
      context.query('eth_getCode', [address, 'latest']),
      context.query('eth_getCode', [config.template.address, 'latest']),
      context.query('eth_getCode', [config.migrator.address, 'latest']),
    ]);
    const canary = this.canaryAddress(pq.keyHash, config);
    const accountCode = classifyAccountCode(code, config.template.address);
    const contractsDeployed =
      sameHex(template, config.template.runtime) &&
      sameHex(migrator, config.migrator.runtime);
    // The checks passed before (the background has restarted since): go
    // straight to confirming, once the chain still shows them passed.
    if (
      !this._getProgress(address) &&
      !this._running.has(address.toLowerCase()) &&
      contractsDeployed &&
      (accountCode === 'eoa' || accountCode === 'delegated')
    ) {
      const canaryTransaction = await this._passedCanary(
        address,
        pq,
        context,
      ).catch(() => undefined);
      context.assertCurrent();
      if (canaryTransaction && !this._getProgress(address)) {
        this._setProgress(address, {
          step: 'confirm',
          ready: true,
          network: context.network,
          keyHash: pq.keyHash,
          canaryTransaction,
        });
      }
    }
    context.assertCurrent();
    return {
      address,
      accountCode,
      keyHash: pq.keyHash,
      publicKey: bytesToHex(pq.key.publicKey),
      fingerprint: pq.fingerprint,
      hbkd: pq.hbkd,
      template: {
        address: config.template.address,
        deployed: sameHex(template, config.template.runtime),
      },
      migrator: {
        address: config.migrator.address,
        deployed: sameHex(migrator, config.migrator.runtime),
      },
      canary,
      progress: this._getProgress(address),
    };
  }

  /**
   * The test transaction this key sent successfully from its canary on the
   * selected chain, if the wallet remembers one and the chain confirms it.
   *
   * @private
   * @param {string} address - The account.
   * @param {object} pq - Its post-quantum key.
   * @param {object} context - Pinned migration context.
   * @returns {Promise<string | undefined>} The transaction's hash.
   */
  async _passedCanary(address, pq, context) {
    const canary = this.preferencesController.getPostQuantumAccount(
      context.chainId,
      address,
    )?.canary;
    if (
      !canary?.transaction ||
      !sameHex(canary.keyHash, pq.keyHash) ||
      // Records from before networks had settings are for the default ones.
      (canary.network ??
        networkKey(context.chainId, DEFAULT_POST_QUANTUM_CONFIG)) !==
        context.network
    ) {
      return undefined;
    }
    const receipt = await context.query('eth_getTransactionReceipt', [
      canary.transaction,
    ]);
    return frameReceiptSucceeded(receipt) &&
      sameHex(receipt.transactionHash, canary.transaction)
      ? canary.transaction
      : undefined;
  }

  async _requireCanary(address, pq, context, expectedHash) {
    const hash = await this._passedCanary(address, pq, context);
    if (!hash || !sameHex(hash, expectedHash)) {
      this._setProgress(address, {
        ready: false,
        canaryTransaction: undefined,
      });
      throw new Error(
        'The canary transaction is no longer confirmed. Run the safety checks again.',
      );
    }
  }

  _rememberCanary(address, keyHash, transaction, context) {
    context.assertCurrent();
    const { chainId } = context;
    const record = this.preferencesController.getPostQuantumAccount(
      chainId,
      address,
    );
    this.preferencesController.setPostQuantumAccount(chainId, address, {
      ...record,
      canary: { keyHash, transaction, network: context.network },
    });
  }

  canaryAddress(keyHash, config = this.getConfig()) {
    return create2Address(
      config.canaryInitcode(keyHash),
      canarySalt(keyHash),
      config.deployer,
    );
  }

  /**
   * Runs every check and step before the irreversible one: the key signs and
   * verifies, the account can migrate, the contracts are deployed, and, with
   * the canary setting on, a canary account with the same key sends a frame
   * transaction the chain accepts.
   *
   * @param {string} address - The account.
   * @returns {Promise<object>} The account's migration info.
   */
  async prepare(address) {
    const context = this._context(address);
    return this._run(address, async () => {
      this._setProgress(address, {
        running: true,
        network: context.network,
        step: 'preflight',
        detail: 'checkingKey',
        error: undefined,
        ready: false,
      });
      const pq = await this._preflight(address, context);

      this._setProgress(address, {
        step: 'contracts',
        detail: 'checkingContracts',
      });
      await this._deployContract(
        context,
        address,
        context.config.template,
        CONTRACT_SALT,
        'deployingContract',
      );
      await this._deployContract(
        context,
        address,
        context.config.migrator,
        CONTRACT_SALT,
        'deployingContract',
      );

      let canaryHash;
      if (this.shouldRunCanary()) {
        this._setProgress(address, {
          step: 'canary',
          detail: 'checkingCanary',
        });
        // A test transaction this key already sent successfully on this chain
        // need not be sent again.
        canaryHash = await this._passedCanary(address, pq, context);
        if (!canaryHash) {
          canaryHash = await this._runCanary(address, pq, context);
          this._rememberCanary(address, pq.keyHash, canaryHash, context);
        }
      }

      context.assertCurrent();
      this._setProgress(address, {
        step: 'confirm',
        detail: undefined,
        ready: true,
        keyHash: pq.keyHash,
        canaryTransaction: canaryHash,
      });
      return this.getInfo(address);
    });
  }

  async _preflight(address, context) {
    const pq = await this._migrationKey(address, context);
    const code = await context.query('eth_getCode', [address, 'latest']);
    const kind = classifyAccountCode(code, context.config.template.address);
    if (kind === 'migrated') {
      throw new Error('This account has already migrated on this network');
    }
    if (kind !== 'eoa' && kind !== 'delegated') {
      throw new Error(
        'This account has code that is not an EIP-7702 delegation, so it cannot migrate',
      );
    }
    if (this._hasPendingTransactions(address)) {
      throw new Error(
        'This account has pending transactions. Wait for them to confirm.',
      );
    }
    // The key must verify its own signature before anything depends on it.
    // Signing is deterministic, so a fixed probe uses up no more of the key's
    // signature budget however often it is signed.
    const probe = new TextEncoder().encode(PROBE_MESSAGE);
    this.txController.postQuantum.reserveSignature(
      address,
      context.chainId,
      pq.keyHash,
      { probe: true },
    );
    if (!verify(pq.key.publicKey, probe, pq.key.sign(probe))) {
      throw new Error('The post-quantum key failed its self-check');
    }
    this.txController.postQuantum.checkSignatureBudget(
      address,
      context.chainId,
      pq.keyHash,
    );
    return pq;
  }

  _hasPendingTransactions(address) {
    const { txStateManager } = this.txController;
    return [
      ...txStateManager.getPendingTransactions(),
      ...txStateManager.getApprovedTransactions(),
    ].some((tx) => sameHex(tx.txParams.from, address));
  }

  /**
   * Deploys a contract through the deterministic deployer unless it is
   * already there, and checks its code.
   *
   * @param {object} context - Pinned migration context.
   * @param {string} from - The account paying for it.
   * @param {object} contract - The contract.
   * @param {string} contract.address - Its address.
   * @param {string} contract.initcode - The initcode.
   * @param {string} contract.runtime - The code it must have.
   * @param {boolean} contract.deployable - Whether deploying the initcode
   * leaves it at that address.
   * @param {string} salt - The CREATE2 salt.
   * @param {string} [detail] - The progress detail to show while deploying.
   * @returns {Promise<string>} The contract's address.
   */
  async _deployContract(
    context,
    from,
    { address, initcode, runtime, deployable },
    salt,
    detail,
  ) {
    const code = await context.query('eth_getCode', [address, 'latest']);
    if (sameHex(code, runtime)) {
      return address;
    }
    if (code && code !== '0x') {
      throw new Error(`Unexpected code at ${address}`);
    }
    if (!deployable) {
      throw new Error(
        `There is no contract at ${address}, the address in this network's quantum settings`,
      );
    }
    if (detail) {
      this._setProgress(from, { detail });
    }
    await this._sendAndConfirm(
      context,
      {
        from,
        to: context.config.deployer,
        value: '0x0',
        data: deployerCalldata(initcode, salt),
      },
      PURPOSES[detail],
    );
    await this._waitForState(
      context,
      async () =>
        sameHex(
          await context.query('eth_getCode', [address, 'latest']),
          runtime,
        ),
      `Contract ${address} was not deployed with the expected code`,
    );
    return address;
  }

  async _runCanary(address, pq, context) {
    // Leave capacity for a transaction after the irreversible migration.
    this.txController.postQuantum.checkSignatureBudget(
      address,
      context.chainId,
      pq.keyHash,
      2,
    );
    const salt = canarySalt(pq.keyHash);
    const canary = await this._deployContract(
      context,
      address,
      {
        address: this.canaryAddress(pq.keyHash, context.config),
        initcode: context.config.canaryInitcode(pq.keyHash),
        runtime: context.config.accountRuntime,
        deployable: true,
      },
      salt,
      'deployingCanary',
    );
    const stored = await context.query('eth_getStorageAt', [
      canary,
      '0x0',
      'latest',
    ]);
    if (BigInt(stored) !== BigInt(pq.keyHash)) {
      throw new Error('The canary account does not hold this key');
    }

    // The canary pays for its own frame transaction, then returns the rest.
    const chainId = Number(context.chainId);
    const block = await context.query('eth_getBlockByNumber', [
      'latest',
      false,
    ]);
    const baseFee = BigInt(block.baseFeePerGas);
    const tip = BigInt(
      await context
        .query('eth_maxPriorityFeePerGas', [])
        .catch(() => '0x3b9aca00'),
    );
    const maxFeePerGas = baseFee * 2n + tip;
    const params = (nonce, value) => ({
      from: canary,
      to: address,
      nonce,
      value: `0x${value.toString(16)}`,
      data: '0x',
      gas: `0x${CANARY_CALL_GAS.toString(16)}`,
      maxFeePerGas: `0x${maxFeePerGas.toString(16)}`,
      maxPriorityFeePerGas: `0x${tip.toString(16)}`,
    });
    const { postQuantum } = this.txController;
    const { maxFee } = postQuantum.buildTransaction(
      params('0x0', 1n),
      chainId,
      pq.key.publicKey,
    );

    let balance = BigInt(
      await context.query('eth_getBalance', [canary, 'latest']),
    );
    if (balance <= maxFee) {
      // Twice the budget, so a base fee rise before inclusion is covered.
      this._setProgress(address, { detail: 'fundingCanary' });
      await this._sendAndConfirm(
        context,
        {
          from: address,
          to: canary,
          value: `0x${(maxFee * 2n).toString(16)}`,
        },
        PURPOSES.fundingCanary,
      );
      await this._waitForState(
        context,
        async () => {
          balance = BigInt(
            await context.query('eth_getBalance', [canary, 'latest']),
          );
          return balance > maxFee;
        },
        'The canary account was not funded',
      );
    }

    const nonce = await context.query('eth_getTransactionCount', [
      canary,
      'latest',
    ]);
    // The canary returns what its fee budget leaves. The budget depends on
    // the transaction's encoded size, value included (the calldata floor), so
    // it is recomputed for the value sent; a smaller value never encodes
    // longer, so this settles within a few rounds.
    let fee = maxFee;
    let tx;
    for (let round = 0; ; round++) {
      if (balance <= fee || round === 4) {
        throw new Error('The canary account cannot cover its own fee');
      }
      ({ tx, maxFee: fee } = postQuantum.buildTransaction(
        params(nonce, balance - fee),
        chainId,
        pq.key.publicKey,
      ));
      if (tx.frames.at(-1).value + fee <= balance) {
        break;
      }
    }
    context.assertCurrent();
    this._setProgress(address, { detail: 'signingCanary' });
    postQuantum.checkSignatureBudget(address, context.chainId, pq.keyHash, 2);
    postQuantum.reserveSignature(address, context.chainId, pq.keyHash);
    const { verifier } = context.config;
    const signed = signLeanSphincsFrameTransaction(
      tx,
      pq.key,
      verify,
      verifier,
    );
    if (!verifyLeanSphincsProofs(signed, verify, verifier)) {
      throw new Error('The canary transaction does not verify');
    }
    const hash = bytesToHex(computeTxHash(signed));
    await context.query('eth_sendRawTransaction', [
      bytesToHex(serializeFrameTransaction(signed)),
    ]);
    this._setProgress(address, { detail: 'confirmingCanary' });
    const receipt = await this._waitForReceipt(hash, context);
    if (
      !frameReceiptSucceeded(receipt) ||
      !sameHex(receipt.transactionHash, hash)
    ) {
      throw new Error(
        `The chain did not accept a transaction signed with this post-quantum key (${hash}). Nothing was migrated.`,
      );
    }
    log.info('Post-quantum canary transaction succeeded', hash);
    return hash;
  }

  /**
   * Migrates the account: irreversible on this chain. prepare() must have
   * succeeded for the same key, and nothing may have changed since.
   *
   * @param {string} address - The account.
   * @returns {Promise<object>} The account's migration record.
   */
  async complete(address) {
    const context = this._context(address);
    const { config } = context;
    return this._run(address, async () => {
      const progress = this._getProgress(address);
      if (!progress?.ready || progress.network !== context.network) {
        throw new Error('Run the safety checks first');
      }
      this._setProgress(address, {
        running: true,
        detail: 'checkingKey',
        error: undefined,
      });
      const pq = await this._preflight(address, context);
      if (!sameHex(progress.keyHash, pq.keyHash)) {
        throw new Error(
          'The key changed since the safety checks. Run them again.',
        );
      }
      const [template, migrator] = await Promise.all([
        context.query('eth_getCode', [config.template.address, 'latest']),
        context.query('eth_getCode', [config.migrator.address, 'latest']),
      ]);
      if (
        !sameHex(template, config.template.runtime) ||
        !sameHex(migrator, config.migrator.runtime)
      ) {
        throw new Error(
          'The migration contracts are missing. Run the safety checks again.',
        );
      }

      // Checks run without the canary do not satisfy a setting turned on since.
      if (!progress.canaryTransaction && this.shouldRunCanary()) {
        this._setProgress(address, { ready: false });
        throw new Error(
          'The test transaction is now required. Run the safety checks again.',
        );
      }
      if (progress.canaryTransaction) {
        await this._requireCanary(
          address,
          pq,
          context,
          progress.canaryTransaction,
        );
      }
      this._setProgress(address, {
        step: 'migrate',
        detail: 'sendingMigration',
      });
      // The proposal carries only the intended delegation. The transaction
      // controller supplies the actual locked nonce after final approval.
      const migration = await this._sendAndConfirm(
        context,
        {
          from: address,
          to: address,
          value: '0x0',
          data: migrateCalldata(pq.keyHash, config.template.address),
          gas: `0x${MIGRATION_GAS.toString(16)}`,
          type: '0x2',
        },
        PURPOSES.sendingMigration,
        {
          onSubmitted: () => this._setProgress(address, { ready: false }),
          delegation: {
            address: config.migrator.address,
            sign: async (nonce) => {
              // A reorg can remove the test transaction while the approval
              // window is open. Check again under the nonce lock.
              if (progress.canaryTransaction) {
                await this._requireCanary(
                  address,
                  pq,
                  context,
                  progress.canaryTransaction,
                );
              }
              context.assertCurrent();
              this.txController.postQuantum.checkSignatureBudget(
                address,
                context.chainId,
                pq.keyHash,
              );
              const authorization =
                await this.keyringController.signEip7702Authorization(
                  address,
                  {
                    chainId: Number(context.chainId),
                    address: config.migrator.address,
                    nonce,
                  },
                  context.assertCurrent,
                );
              context.assertCurrent();
              return authorization;
            },
          },
        },
      );

      this._setProgress(address, {
        step: 'postflight',
        detail: 'checkingMigration',
      });
      await this._waitForState(
        context,
        async () => {
          const [code, stored] = await Promise.all([
            context.query('eth_getCode', [address, 'latest']),
            context.query('eth_getStorageAt', [address, '0x0', 'latest']),
          ]);
          return (
            sameHex(code, ecdsaDisabledDelegation(config.template.address)) &&
            BigInt(stored) === BigInt(pq.keyHash)
          );
        },
        'The account did not migrate as expected. Check it on the explorer before sending anything.',
      );

      context.assertCurrent();
      const prior = this.preferencesController.getPostQuantumAccount(
        context.chainId,
        address,
      );
      const record = {
        ...prior,
        keyHash: pq.keyHash,
        template: config.template.address,
        hbkd: pq.hbkd,
        migratedAt: Date.now(),
        migrationTransaction: migration.hash,
        canaryTransaction: progress.canaryTransaction,
        // This self-authorization consumes both the outer and delegation nonces.
        accountedNonce: Math.max(
          prior?.accountedNonce ?? 0,
          Number(migration.txParams.nonce) + 2,
        ),
      };
      this.preferencesController.setPostQuantumAccount(
        context.chainId,
        address,
        record,
      );
      this.onMigrated?.(address, context.chainId);

      // The first frame transaction from the account itself, through the
      // wallet's normal signing path.
      this._setProgress(address, { detail: 'sendingFirstTransaction' });
      let first;
      try {
        first = await this._sendAndConfirm(
          context,
          { from: address, to: address, value: '0x0' },
          PURPOSES.sendingFirstTransaction,
        );
      } catch (error) {
        // The account has migrated, as checked above; this transaction only
        // shows it can send, so the user may decline it.
        if (error.code !== USER_REJECTED) {
          throw error;
        }
      }
      if (first && !first.postQuantum) {
        throw new Error(
          'The first transaction after migration was not post-quantum',
        );
      }
      this._setProgress(address, {
        step: 'done',
        detail: undefined,
        ready: false,
        firstTransaction: first?.hash,
      });
      return this.preferencesController.getPostQuantumAccount(
        context.chainId,
        address,
      );
    });
  }

  /**
   * Proposes a transaction for the user to approve on the confirmation page,
   * waits for it, then for its receipt.
   *
   * @private
   * @param {object} context - Pinned migration context.
   * @param {object} txParams - The transaction params.
   * @param {string} purpose - Why: a message key the confirmation page shows.
   * @param {object} [options] - Submission options.
   * @param {Function} [options.onSubmitted] - Called once approved and sent.
   * @param {object} [options.delegation] - Deferred migration authorization.
   * @returns {Promise<object>} The txMeta.
   */
  async _sendAndConfirm(
    context,
    txParams,
    purpose,
    { onSubmitted, delegation } = {},
  ) {
    context.assertCurrent();
    const { txMeta: proposed, finished } =
      await this.txController.requestWalletTransaction(
        { ...txParams, chainId: context.chainId },
        { purpose, assertCurrent: context.assertCurrent, delegation },
      );
    this._setProgress(txParams.from, {
      awaitingApproval: { id: proposed.id, purpose },
    });
    let txMeta;
    try {
      txMeta = await finished;
    } catch (error) {
      if (error.code === USER_REJECTED) {
        const rejected = new Error(
          'You rejected the transaction, so the migration stopped. Your account has not been migrated.',
        );
        rejected.code = USER_REJECTED;
        throw rejected;
      }
      throw error;
    } finally {
      this._setProgress(txParams.from, { awaitingApproval: undefined });
    }
    context.assertCurrent();
    onSubmitted?.();
    if (txMeta.status !== 'submitted' || !txMeta.hash) {
      throw new Error(
        txMeta.err?.message ?? 'The transaction was not submitted',
      );
    }
    const receipt = await this._waitForReceipt(txMeta.hash, context);
    const succeeded = txMeta.postQuantum
      ? frameReceiptSucceeded
      : ordinaryReceiptSucceeded;
    if (!succeeded(receipt) || !sameHex(receipt.transactionHash, txMeta.hash)) {
      throw new Error(`Transaction ${txMeta.hash} failed`);
    }
    return this.txController.txStateManager.getTx(txMeta.id) ?? txMeta;
  }

  async _waitForReceipt(hash, context) {
    const deadline = Date.now() + RECEIPT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      try {
        const receipt = await context.query('eth_getTransactionReceipt', [
          hash,
        ]);
        if (receipt) {
          return receipt;
        }
      } catch (error) {
        // The transaction is already sent, so a failed request only means
        // asking again, unless the network or wallet changed.
        context.assertCurrent();
        log.warn(`Unable to get the receipt of ${hash}, retrying`, error);
      }
      await this.sleep(RECEIPT_POLL_MS);
    }
    throw new Error(`Transaction ${hash} was not confirmed in time`);
  }

  async _waitForState(context, check, message) {
    let lastError;
    for (let attempt = 0; attempt < STATE_ATTEMPTS; attempt++) {
      try {
        if (await check()) {
          return;
        }
        lastError = undefined;
      } catch (error) {
        // As for receipts: only a changed network or wallet ends the wait.
        context.assertCurrent();
        log.warn('Unable to check the chain, retrying', error);
        lastError = error;
      }
      await this.sleep(STATE_POLL_MS);
    }
    throw new Error(
      lastError ? `${message} (last error: ${lastError.message})` : message,
    );
  }
}
