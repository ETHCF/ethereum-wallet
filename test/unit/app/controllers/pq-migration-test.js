import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import { strict as assert } from 'assert';

import PostQuantumMigrationController, {
  MIGRATION_GAS,
} from '../../../../app/scripts/controllers/pq-migration';
import { PostQuantumTransactions } from '../../../../app/scripts/controllers/transactions/post-quantum';
import {
  ACCOUNT_RUNTIME_HEX,
  ACCOUNT_TEMPLATE_ADDRESS,
  DEFAULT_POST_QUANTUM_CONFIG,
  MIGRATOR_ADDRESS,
  MIGRATOR_RUNTIME_HEX,
  accountInitcode,
  canarySalt,
  create2Address,
  createPostQuantumConfig,
  ecdsaDisabledDelegation,
  migrateCalldata,
} from '../../../../app/scripts/lib/pq/contracts';
import {
  MODE,
  bytesToHex,
  computeTxHash,
  parseFrameTransaction,
  verifyLeanSphincsProofs,
} from '../../../../app/scripts/lib/pq/frame-transaction';
import {
  LeanSphincsKey,
  SIGNATURE_LIMIT,
  verify,
} from '../../../../app/scripts/lib/pq/leansphincs';

const CHAIN_ID = '0x2a0f1895';
const ACCOUNT = '0x1111111111111111111111111111111111111111';
const ETH = 10n ** 18n;

/**
 * A small model of hegota-devnet-0: CREATE2 deployment through the
 * deterministic deployer, value transfers, the migrator's effect, and frame
 * transactions from accounts running the account code.
 */
class FakeChain {
  constructor(config = DEFAULT_POST_QUANTUM_CONFIG) {
    this.config = config;
    this.migratedCode = ecdsaDisabledDelegation(config.template.address);
    this.code = {};
    this.storage = {};
    this.balance = { [ACCOUNT]: 100n * ETH };
    this.nonce = { [ACCOUNT]: 5 };
    this.receipts = {};
    this.sent = [];
    this.rawFrameTransactions = [];
    this.rejectFrames = false;
    this.applyMigration = true;
    this.hashes = 0;
  }

  getCode(address) {
    return this.code[address.toLowerCase()] ?? '0x';
  }

  getStorage(address) {
    return this.storage[address.toLowerCase()] ?? `0x${'00'.repeat(32)}`;
  }

  nextHash() {
    this.hashes += 1;
    return `0x${this.hashes.toString(16).padStart(64, '0')}`;
  }

  async query(method, params) {
    switch (method) {
      case 'eth_getCode':
        return this.getCode(params[0]);
      case 'eth_getStorageAt':
        return this.getStorage(params[0]);
      case 'eth_getBalance':
        return `0x${(this.balance[params[0].toLowerCase()] ?? 0n).toString(16)}`;
      case 'eth_getTransactionCount':
        return `0x${(this.nonce[params[0].toLowerCase()] ?? 0).toString(16)}`;
      case 'eth_getBlockByNumber':
        return { baseFeePerGas: '0x7' };
      case 'eth_maxPriorityFeePerGas':
        return '0x1';
      case 'eth_getTransactionReceipt':
        return this.receipts[params[0]] ?? null;
      case 'eth_sendRawTransaction':
        return this.sendFrameTransaction(params[0]);
      default:
        throw new Error(`unexpected ${method}`);
    }
  }

  // A frame transaction from an account running the account code: the proof
  // must verify and claim the key hash the account stores.
  sendFrameTransaction(raw) {
    const tx = parseFrameTransaction(raw);
    this.rawFrameTransactions.push(tx);
    const sender = tx.sender.toLowerCase();
    const runsAccountCode =
      this.getCode(sender) === this.config.accountRuntime ||
      this.getCode(sender) === this.migratedCode;
    const proof = tx.frames.find((frame) => frame.mode === MODE.PROOF);
    const ok =
      !this.rejectFrames &&
      runsAccountCode &&
      verifyLeanSphincsProofs(tx, verify, this.config.verifier) &&
      bytesToHex(proof.data.subarray(0, 32)) === this.getStorage(sender);
    const hash = bytesToHex(computeTxHash(tx));
    // As on the chain: once the account approves payment, its whole fee
    // budget is charged up front, and the call frame then fails if what is
    // left cannot cover its value.
    let callOk = false;
    if (ok) {
      const call = tx.frames.find((frame) => frame.mode === MODE.SENDER);
      this.balance[sender] = (this.balance[sender] ?? 0n) - tx.maxFee;
      callOk = this.balance[sender] >= call.value;
      if (callOk) {
        this.balance[sender] -= call.value;
        this.balance[call.target] =
          (this.balance[call.target] ?? 0n) + call.value;
      }
    }
    const frameStatus = (frame) => {
      if (!ok) {
        return '0x0';
      }
      return frame.mode !== MODE.SENDER || callOk ? '0x1' : '0x0';
    };
    this.receipts[hash] = {
      transactionHash: hash,
      status: ok ? '0x1' : '0x0',
      frameReceipts: tx.frames.map((frame) => ({ status: frameStatus(frame) })),
    };
    return hash;
  }

  // An ECDSA (or, after migration, frame) transaction the wallet sent.
  apply(txParams) {
    this.sent.push(txParams);
    const from = txParams.from.toLowerCase();
    const to = txParams.to.toLowerCase();
    const hash = this.nextHash();
    if (to === this.config.deployer) {
      const salt = txParams.data.slice(0, 66);
      const initcode = `0x${txParams.data.slice(66)}`;
      const address = create2Address(initcode, salt, this.config.deployer);
      if (initcode.startsWith('0x7f')) {
        this.storage[address] = `0x${initcode.slice(4, 68)}`;
        this.code[address] = `0x${initcode.slice(2 + 2 * 47)}`;
      } else {
        this.code[address] = `0x${initcode.slice(2 + 2 * 11)}`;
      }
    } else if (txParams.authorizationList) {
      const [authorization] = txParams.authorizationList;
      assert.equal(Number(authorization.nonce), Number(txParams.nonce) + 1);
      assert.equal(authorization.address, this.config.migrator.address);
      assert.equal(Number(authorization.chainId), Number(CHAIN_ID));
      if (this.applyMigration) {
        this.storage[from] = txParams.data.slice(0, 66);
        this.code[from] = `0xef0101${txParams.data.slice(-40)}`;
      }
    }
    const value = BigInt(txParams.value ?? 0);
    this.balance[from] -= value;
    this.balance[to] = (this.balance[to] ?? 0n) + value;
    this.nonce[from] = (this.nonce[from] ?? 0) + 1;
    this.receipts[hash] = { transactionHash: hash, status: '0x1' };
    if (
      !txParams.authorizationList &&
      this.getCode(from) === this.migratedCode
    ) {
      this.receipts[hash].frameReceipts = Array.from({ length: 3 }, () => ({
        status: '0x1',
      }));
    }
    return hash;
  }
}

describe('PostQuantumMigrationController', function () {
  this.timeout(60000);

  let key;
  let keyHash;

  before(function () {
    key = new LeanSphincsKey(new Uint8Array(32).fill(5));
    keyHash = bytesToHex(keccak256(key.publicKey));
  });

  function createHarness({
    enabled = true,
    selected = ACCOUNT,
    pending = [],
    chain = new FakeChain(),
    records = {},
    // Whether the user approves a proposed transaction: (txParams, purpose).
    approve = () => true,
    // The canary setting; on here so most tests cover the full flow.
    runCanary = true,
  } = {}) {
    const settings = { runCanary };
    const proposals = [];
    const preferencesController = {
      getSelectedAddress: () => selected,
      getPostQuantumAccount: (chainId, address) =>
        records[`${chainId}:${address.toLowerCase()}`],
      setPostQuantumAccount: (chainId, address, record) => {
        records[`${chainId}:${address.toLowerCase()}`] = record;
      },
    };
    const authorizations = [];
    const keyringController = {
      getPostQuantumKey: async () => ({
        key,
        keyHash,
        fingerprint: 'aa1ad82d',
        hbkd: { version: 'HBKD/v1', source: 'mnemonic', account: 0 },
      }),
      signEip7702Authorization: async (address, authorization) => {
        authorizations.push({ signer: address, ...authorization });
        return {
          chainId: `0x${authorization.chainId.toString(16)}`,
          address: authorization.address,
          nonce: `0x${authorization.nonce.toString(16)}`,
          yParity: '0x0',
          r: '0x1',
          s: '0x1',
        };
      },
    };
    const txController = {
      postQuantum: new PostQuantumTransactions({
        query: chain.query.bind(chain),
        isEnabled: () => true,
        getConfig: () => chain.config,
        getKey: keyringController.getPostQuantumKey,
        getRecord: (address, chainId) =>
          preferencesController.getPostQuantumAccount(chainId, address),
        setRecord: (address, chainId, record) =>
          preferencesController.setPostQuantumAccount(chainId, address, record),
      }),
      txStateManager: {
        getPendingTransactions: () => pending,
        getApprovedTransactions: () => [],
        getTx: () => undefined,
      },
      // The user approves or rejects each proposed transaction.
      requestWalletTransaction: async (
        txParams,
        { purpose, delegation, assertCurrent } = {},
      ) => {
        const id = proposals.length + 1;
        proposals.push({ id, purpose, txParams });
        const finished = (async () => {
          // As on the confirmation page, after the proposal is shown.
          await new Promise((resolve) => setImmediate(resolve));
          if (!approve(txParams, purpose)) {
            const error = new Error('The transaction was rejected');
            error.code = 4001;
            throw error;
          }
          const migrated = chain.getCode(txParams.from) === chain.migratedCode;
          assertCurrent();
          let approved = txParams;
          if (delegation) {
            const nonce = chain.nonce[txParams.from];
            approved = {
              ...txParams,
              type: '0x4',
              nonce: `0x${nonce.toString(16)}`,
              authorizationList: [await delegation.sign(nonce + 1)],
            };
          }
          const hash = chain.apply(approved);
          return {
            id,
            status: 'submitted',
            hash,
            txParams: approved,
            ...(migrated ? { postQuantum: { keyHash, hash } } : {}),
          };
        })();
        finished.catch(() => undefined);
        return { txMeta: { id, txParams }, finished };
      },
    };
    const controller = new PostQuantumMigrationController({
      query: chain.query.bind(chain),
      isEnabled: () => enabled,
      getConfig: () => chain.config,
      shouldRunCanary: () => settings.runCanary,
      getChainId: () => CHAIN_ID,
      keyringController,
      preferencesController,
      txController,
      sleep: async () => undefined,
    });
    return {
      controller,
      chain,
      records,
      authorizations,
      proposals,
      settings,
    };
  }

  describe('on a network with its own quantum settings', function () {
    const settings = {
      verifier: `0x${'0'.repeat(36)}91b4`,
      proofGas: 30000,
      deployer: `0x${'de'.repeat(20)}`,
    };

    it('proves the key and migrates with them', async function () {
      const config = createPostQuantumConfig(settings);
      const { controller, chain, records, authorizations } = createHarness({
        chain: new FakeChain(config),
      });
      const info = await controller.getInfo(ACCOUNT);
      assert.equal(info.template.address, config.template.address);
      await controller.prepare(ACCOUNT);
      await controller.complete(ACCOUNT);

      assert.equal(
        chain.getCode(config.template.address),
        config.accountRuntime,
      );
      assert.equal(authorizations[0].address, config.migrator.address);
      assert.equal(chain.getCode(ACCOUNT), chain.migratedCode);
      const record = records[`${CHAIN_ID}:${ACCOUNT}`];
      assert.equal(record.template, config.template.address);
      assert.ok(record.migratedAt);
      const proof = chain.rawFrameTransactions[0].frames.find(
        (frame) => frame.mode === MODE.PROOF,
      );
      assert.equal(proof.target, settings.verifier);
      assert.equal(Number(proof.gasLimit), settings.proofGas);
    });

    it('does not count checks passed on another network, or with other settings', async function () {
      const {
        controller,
        chain,
        records,
        settings: options,
      } = createHarness({
        runCanary: false,
      });
      // Checked on the devnet, where the test transaction is optional.
      await controller.prepare(ACCOUNT);
      chain.config = createPostQuantumConfig(settings);
      chain.migratedCode = ecdsaDisabledDelegation(
        chain.config.template.address,
      );
      await assert.rejects(
        controller.complete(ACCOUNT),
        /Run the safety checks first/u,
      );
      assert.equal(chain.getCode(ACCOUNT), '0x');

      // A test transaction is remembered only for the settings it used.
      options.runCanary = true;
      await controller.prepare(ACCOUNT);
      const { canary } = records[`${CHAIN_ID}:${ACCOUNT}`];
      chain.config = createPostQuantumConfig({ ...settings, proofGas: 40000 });
      const sent = chain.rawFrameTransactions.length;
      await controller.prepare(ACCOUNT);
      assert.equal(chain.rawFrameTransactions.length, sent + 1);
      assert.notDeepEqual(records[`${CHAIN_ID}:${ACCOUNT}`].canary, canary);
    });

    it('does not use entered contracts that are missing or have other code', async function () {
      const template = `0x${'77'.repeat(20)}`;
      const chain = new FakeChain(
        createPostQuantumConfig({ ...settings, template }),
      );
      const { controller, proposals } = createHarness({ chain });
      await assert.rejects(
        controller.prepare(ACCOUNT),
        /There is no contract at 0x7777/u,
      );
      chain.code[template] = '0x6001';
      await assert.rejects(controller.prepare(ACCOUNT), /Unexpected code/u);
      assert.equal(proposals.length, 0);
    });
  });

  describe('getInfo', function () {
    it('reports the key, the contracts and the canary', async function () {
      const { controller } = createHarness();
      const info = await controller.getInfo(ACCOUNT);
      assert.equal(info.accountCode, 'eoa');
      assert.equal(info.keyHash, keyHash);
      assert.equal(info.publicKey, bytesToHex(key.publicKey));
      assert.equal(info.fingerprint, 'aa1ad82d');
      assert.deepEqual(info.template, {
        address: ACCOUNT_TEMPLATE_ADDRESS,
        deployed: false,
      });
      assert.equal(info.migrator.deployed, false);
      assert.equal(
        info.canary,
        create2Address(accountInitcode(keyHash), canarySalt(keyHash)),
      );
    });

    it('is unavailable unless the setting is on and the devnet selected', async function () {
      const { controller } = createHarness({ enabled: false });
      await assert.rejects(
        controller.getInfo(ACCOUNT),
        /experimental setting/u,
      );
    });

    it('works only on the selected account', async function () {
      const { controller } = createHarness({
        selected: `0x${'99'.repeat(20)}`,
      });
      await assert.rejects(controller.getInfo(ACCOUNT), /Select the account/u);
    });
  });

  it('refuses imported keys before any safety check or migration proposal', async function () {
    const { controller, proposals } = createHarness();
    controller.keyringController.getPostQuantumKey = async () => ({
      key,
      keyHash,
      hbkd: { source: 'private-key' },
    });
    await assert.rejects(controller.getInfo(ACCOUNT), /recovery phrase/u);
    await assert.rejects(controller.prepare(ACCOUNT), /recovery phrase/u);
    assert.equal(proposals.length, 0);
  });

  it('aborts even a switch away and back during final contract validation', async function () {
    const { controller, authorizations, proposals } = createHarness();
    await controller.prepare(ACCOUNT);
    const { query } = controller;
    controller.query = async (method, params) => {
      if (params[0] === MIGRATOR_ADDRESS) {
        controller.txController.networkGeneration = 2;
      }
      return query(method, params);
    };
    await assert.rejects(
      controller.complete(ACCOUNT),
      /changed during migration/u,
    );
    assert.equal(authorizations.length, 0);
    assert.equal(proposals.length, 4);
  });

  it('stops before broadcasting a canary on a different network', async function () {
    const { controller, chain } = createHarness();
    const { query } = controller;
    controller.query = async (method, params) => {
      if (method === 'eth_getTransactionCount') {
        controller.getChainId = () => '0x1';
      }
      return query(method, params);
    };
    await assert.rejects(
      controller.prepare(ACCOUNT),
      /changed during migration/u,
    );
    assert.equal(chain.rawFrameTransactions.length, 0);
  });

  describe('prepare', function () {
    it('enforces the signature limit before the probe and again before the canary', async function () {
      const records = {
        [`${CHAIN_ID}:${ACCOUNT}`]: { signatures: SIGNATURE_LIMIT, keyHash },
      };
      const { controller, chain, proposals } = createHarness({ records });
      await assert.rejects(controller.prepare(ACCOUNT), /signature limit/u);
      assert.equal(proposals.length, 0);

      const almostSpent = createHarness({
        approve: (_, purpose) => {
          if (purpose === 'postQuantumPurposeFundCanary') {
            almostSpent.records[`${CHAIN_ID}:${ACCOUNT}`].signatures =
              SIGNATURE_LIMIT;
          }
          return true;
        },
      });
      await assert.rejects(
        almostSpent.controller.prepare(ACCOUNT),
        /signature limit/u,
      );
      assert.equal(chain.rawFrameTransactions.length, 0);
      assert.equal(almostSpent.chain.rawFrameTransactions.length, 0);
    });

    it('counts a discarded canary, and counts the deterministic probe only once', async function () {
      const { controller, chain, records } = createHarness();
      chain.rejectFrames = true;
      await assert.rejects(controller.prepare(ACCOUNT), /did not accept/u);
      assert.equal(records[`${CHAIN_ID}:${ACCOUNT}`].signatures, 2);
      chain.rejectFrames = false;
      await controller.prepare(ACCOUNT);
      assert.equal(records[`${CHAIN_ID}:${ACCOUNT}`].signatures, 3);
      await controller.prepare(ACCOUNT);
      assert.equal(records[`${CHAIN_ID}:${ACCOUNT}`].signatures, 3);
    });

    it('deploys the contracts and proves the key with a canary, without migrating', async function () {
      const { controller, chain } = createHarness();
      const info = await controller.prepare(ACCOUNT);

      assert.equal(
        chain.getCode(ACCOUNT_TEMPLATE_ADDRESS),
        ACCOUNT_RUNTIME_HEX,
      );
      assert.equal(chain.getCode(MIGRATOR_ADDRESS), MIGRATOR_RUNTIME_HEX);
      const { canary } = info;
      assert.equal(chain.getCode(canary), ACCOUNT_RUNTIME_HEX);
      assert.equal(chain.getStorage(canary), keyHash);

      // Three deployments and the canary's funding; no authorization.
      assert.equal(chain.sent.length, 4);
      assert.ok(chain.sent.every((tx) => !tx.authorizationList));
      assert.equal(chain.sent[3].to, canary);

      // The canary's frame transaction verified and returned its funds.
      assert.equal(chain.rawFrameTransactions.length, 1);
      const [frameTx] = chain.rawFrameTransactions;
      assert.equal(frameTx.sender, canary);
      assert.equal(frameTx.frames[2].target, ACCOUNT);
      assert.ok(frameTx.frames[2].value > 0n);

      assert.equal(chain.getCode(ACCOUNT), '0x');
      assert.equal(info.progress.ready, true);
      assert.equal(info.progress.step, 'confirm');
      assert.equal(info.progress.keyHash, keyHash);
    });

    it('skips the canary when the setting is off', async function () {
      const { controller, chain } = createHarness({ runCanary: false });
      const info = await controller.prepare(ACCOUNT);

      // Only the two contract deployments; no canary, no frame transaction.
      assert.equal(chain.sent.length, 2);
      assert.equal(chain.getCode(info.canary), '0x');
      assert.equal(chain.rawFrameTransactions.length, 0);
      assert.equal(info.progress.ready, true);
      assert.equal(info.progress.step, 'confirm');
      assert.equal(info.progress.canaryTransaction, undefined);
    });

    it('defaults to skipping the canary', function () {
      const controller = new PostQuantumMigrationController({
        query: async () => undefined,
        isEnabled: () => true,
        getChainId: () => CHAIN_ID,
      });
      assert.equal(controller.shouldRunCanary(), false);
    });

    it('does not deploy contracts that are already there', async function () {
      const { controller, chain } = createHarness();
      chain.code[ACCOUNT_TEMPLATE_ADDRESS] = ACCOUNT_RUNTIME_HEX;
      chain.code[MIGRATOR_ADDRESS] = MIGRATOR_RUNTIME_HEX;
      await controller.prepare(ACCOUNT);
      assert.equal(chain.sent.length, 2);
    });

    it('stops, migrating nothing, when the chain rejects the canary', async function () {
      const { controller, chain } = createHarness();
      chain.rejectFrames = true;
      await assert.rejects(
        controller.prepare(ACCOUNT),
        /did not accept a transaction signed with this post-quantum key/u,
      );
      assert.ok(chain.sent.every((tx) => !tx.authorizationList));
      const info = await controller.getInfo(ACCOUNT);
      assert.equal(info.progress.ready, false);
      assert.match(info.progress.error, /did not accept/u);
      await assert.rejects(
        controller.complete(ACCOUNT),
        /safety checks first/u,
      );
    });

    it('refuses an account that already migrated, or has contract code', async function () {
      for (const [code, error] of [
        [ecdsaDisabledDelegation(), /already migrated/u],
        ['0x6080', /cannot migrate/u],
        [`0xef0101${'12'.repeat(20)}`, /cannot migrate/u],
      ]) {
        const { controller, chain } = createHarness();
        chain.code[ACCOUNT] = code;
        await assert.rejects(controller.prepare(ACCOUNT), error);
        assert.equal(chain.sent.length, 0);
      }
    });

    it('accepts an account with an EIP-7702 delegation', async function () {
      const { controller, chain } = createHarness();
      chain.code[ACCOUNT] = `0xef0100${'12'.repeat(20)}`;
      await controller.prepare(ACCOUNT);
    });

    it('waits for pending transactions', async function () {
      const { controller, chain } = createHarness({
        pending: [{ txParams: { from: ACCOUNT } }],
      });
      await assert.rejects(
        controller.prepare(ACCOUNT),
        /pending transactions/u,
      );
      assert.equal(chain.sent.length, 0);
    });

    it('runs one step at a time per account', async function () {
      const { controller } = createHarness();
      const first = controller.prepare(ACCOUNT);
      await assert.rejects(controller.prepare(ACCOUNT), /already running/u);
      await first;
    });
  });

  describe('complete', function () {
    it('migrates without a canary when the setting is off', async function () {
      const { controller, chain, authorizations } = createHarness({
        runCanary: false,
      });
      await controller.prepare(ACCOUNT);
      await controller.complete(ACCOUNT);
      assert.equal(authorizations.length, 1);
      assert.equal(chain.getCode(ACCOUNT), ecdsaDisabledDelegation());
      assert.equal(chain.rawFrameTransactions.length, 0);
    });

    it('requires the canary if the setting was turned on after the checks', async function () {
      const { controller, chain, proposals, settings } = createHarness({
        runCanary: false,
      });
      await controller.prepare(ACCOUNT);
      const before = proposals.length;
      settings.runCanary = true;
      await assert.rejects(
        controller.complete(ACCOUNT),
        /test transaction is now required/u,
      );
      assert.equal(proposals.length, before);
      assert.equal(chain.getCode(ACCOUNT), '0x');
      assert.equal((await controller.getInfo(ACCOUNT)).progress.ready, false);
    });

    it('invalidates a missing or mismatched canary before proposing migration', async function () {
      const { controller, chain, proposals } = createHarness();
      const { progress } = await controller.prepare(ACCOUNT);
      const before = proposals.length;
      chain.receipts[progress.canaryTransaction].transactionHash =
        chain.nextHash();
      await assert.rejects(
        controller.complete(ACCOUNT),
        /no longer confirmed/u,
      );
      assert.equal(proposals.length, before);
      assert.equal((await controller.getInfo(ACCOUNT)).progress.ready, false);
    });

    it('rechecks the canary after approval before issuing any authorization', async function () {
      const { controller, chain, authorizations } = createHarness({
        approve: (_, purpose) => {
          if (purpose === 'postQuantumPurposeMigrate') {
            const { canaryTransaction } = controller._getProgress(ACCOUNT);
            delete chain.receipts[canaryTransaction];
          }
          return true;
        },
      });
      await controller.prepare(ACCOUNT);
      await assert.rejects(
        controller.complete(ACCOUNT),
        /no longer confirmed/u,
      );
      assert.deepEqual(authorizations, []);
      assert.equal(chain.getCode(ACCOUNT), '0x');
      assert.equal((await controller.getInfo(ACCOUNT)).progress.ready, false);
    });

    it('keeps polling when a request fails after a transaction is sent', async function () {
      const { controller, chain } = createHarness();
      const original = controller.query;
      const failed = new Set();
      controller.query = async (method, params) => {
        if (method === 'eth_getTransactionReceipt' && !failed.has(params[0])) {
          failed.add(params[0]);
          throw new Error("Non-200 status code: '429'");
        }
        return original(method, params);
      };
      await controller.prepare(ACCOUNT);
      assert.ok(failed.size > 0);

      let stateFailures = 0;
      controller.query = async (method, params) => {
        const { detail } = controller._getProgress(ACCOUNT);
        if (detail === 'checkingMigration' && stateFailures < 2) {
          stateFailures += 1;
          throw new Error("Non-200 status code: '429'");
        }
        return original(method, params);
      };
      await controller.complete(ACCOUNT);
      assert.equal(stateFailures, 2);
      assert.equal(chain.getCode(ACCOUNT), chain.migratedCode);
    });

    it('stops polling when the wallet changes', async function () {
      const { controller } = createHarness();
      let polls = 0;
      const context = {
        query: async () => {
          polls += 1;
          throw new Error('offline');
        },
        assertCurrent: () => {
          throw new Error('Network or wallet changed');
        },
      };
      await assert.rejects(
        controller._waitForReceipt('0x1', context),
        /wallet changed/u,
      );
      await assert.rejects(
        controller._waitForState(context, context.query, 'Not there'),
        /wallet changed/u,
      );
      assert.equal(polls, 2);
    });

    it('reports each step, and what it is doing within it, as it goes', async function () {
      const { controller } = createHarness();
      const seen = [];
      controller.store.subscribe(({ postQuantumMigration }) => {
        const { step, detail, running } =
          postQuantumMigration[ACCOUNT.toLowerCase()] ?? {};
        const last = seen.at(-1);
        if (
          running &&
          detail &&
          (last?.step !== step || last?.detail !== detail)
        ) {
          seen.push({ step, detail });
        }
      });
      await controller.prepare(ACCOUNT);
      await controller.complete(ACCOUNT);
      assert.deepEqual(seen, [
        { step: 'preflight', detail: 'checkingKey' },
        { step: 'contracts', detail: 'checkingContracts' },
        { step: 'contracts', detail: 'deployingContract' },
        { step: 'canary', detail: 'checkingCanary' },
        { step: 'canary', detail: 'deployingCanary' },
        { step: 'canary', detail: 'fundingCanary' },
        { step: 'canary', detail: 'signingCanary' },
        { step: 'canary', detail: 'confirmingCanary' },
        { step: 'confirm', detail: 'checkingKey' },
        { step: 'migrate', detail: 'sendingMigration' },
        { step: 'postflight', detail: 'checkingMigration' },
        { step: 'postflight', detail: 'sendingFirstTransaction' },
      ]);
      const done = (await controller.getInfo(ACCOUNT)).progress;
      assert.equal(done.running, false);
      assert.equal(done.detail, undefined);
    });

    it('asks the user to approve every transaction, saying why', async function () {
      const { controller, proposals } = createHarness();
      const awaiting = [];
      controller.store.subscribe(({ postQuantumMigration }) => {
        const pending =
          postQuantumMigration[ACCOUNT.toLowerCase()]?.awaitingApproval;
        if (pending && awaiting.at(-1)?.id !== pending.id) {
          awaiting.push(pending);
        }
      });
      await controller.prepare(ACCOUNT);
      await controller.complete(ACCOUNT);
      const purposes = proposals.map(({ purpose }) => purpose);
      assert.deepEqual(purposes, [
        'postQuantumPurposeDeployContract',
        'postQuantumPurposeDeployContract',
        'postQuantumPurposeDeployCanary',
        'postQuantumPurposeFundCanary',
        'postQuantumPurposeMigrate',
        'postQuantumPurposeFirstTransaction',
      ]);
      // Each was shown as awaiting approval, then cleared.
      assert.deepEqual(
        awaiting.map(({ purpose }) => purpose),
        purposes,
      );
      const { progress } = await controller.getInfo(ACCOUNT);
      assert.equal(progress.awaitingApproval, undefined);
    });

    it('stops the checks, migrating nothing, when the user rejects a transaction', async function () {
      const { controller, chain, proposals } = createHarness({
        approve: (_txParams, purpose) =>
          purpose !== 'postQuantumPurposeFundCanary',
      });
      await assert.rejects(controller.prepare(ACCOUNT), /You rejected/u);
      assert.equal(proposals.at(-1).purpose, 'postQuantumPurposeFundCanary');
      assert.equal(chain.rawFrameTransactions.length, 0);
      assert.equal(chain.getCode(ACCOUNT), '0x');
      const { progress } = await controller.getInfo(ACCOUNT);
      assert.equal(progress.ready, false);
      assert.equal(progress.running, false);
      assert.match(progress.error, /has not been migrated/u);
    });

    it('keeps the checks passed when the user rejects the migration, so it can be started again', async function () {
      let rejectMigration = true;
      const { controller, chain, authorizations, proposals } = createHarness({
        approve: (_txParams, purpose) =>
          !(rejectMigration && purpose === 'postQuantumPurposeMigrate'),
      });
      await controller.prepare(ACCOUNT);
      await assert.rejects(controller.complete(ACCOUNT), /You rejected/u);
      assert.equal(chain.getCode(ACCOUNT), '0x');
      assert.deepEqual(authorizations, []);
      assert.equal(proposals.at(-1).txParams.authorizationList, undefined);
      let { progress } = await controller.getInfo(ACCOUNT);
      assert.equal(progress.ready, true);
      assert.equal(progress.step, 'migrate');

      rejectMigration = false;
      await controller.complete(ACCOUNT);
      assert.equal(chain.getCode(ACCOUNT), ecdsaDisabledDelegation());
      ({ progress } = await controller.getInfo(ACCOUNT));
      assert.equal(progress.step, 'done');
    });

    it('finishes a migration whose optional first transaction the user rejects', async function () {
      const { controller, chain, records } = createHarness({
        approve: (_txParams, purpose) =>
          purpose !== 'postQuantumPurposeFirstTransaction',
      });
      await controller.prepare(ACCOUNT);
      const record = await controller.complete(ACCOUNT);
      assert.equal(chain.getCode(ACCOUNT), ecdsaDisabledDelegation());
      assert.ok(record.migratedAt > 0);
      assert.deepEqual(records[`${CHAIN_ID}:${ACCOUNT}`], record);
      const { progress } = await controller.getInfo(ACCOUNT);
      assert.equal(progress.step, 'done');
      assert.equal(progress.firstTransaction, undefined);
      assert.equal(progress.error, undefined);
    });

    it('remembers a passed test transaction, so the checks need not send it again', async function () {
      const first = createHarness();
      await first.controller.prepare(ACCOUNT);
      const { canaryTransaction } = (await first.controller.getInfo(ACCOUNT))
        .progress;
      const { network, ...canary } =
        first.records[`${CHAIN_ID}:${ACCOUNT}`].canary;
      assert.deepEqual(canary, { keyHash, transaction: canaryTransaction });
      assert.ok(network);

      // As after the background restarted: the same chain and records.
      const again = createHarness({
        chain: first.chain,
        records: first.records,
      });
      // Reopening the migration goes straight to confirming it.
      const { progress } = await again.controller.getInfo(ACCOUNT);
      assert.equal(progress.ready, true);
      assert.equal(progress.step, 'confirm');
      assert.equal(progress.canaryTransaction, canaryTransaction);

      // Running the checks again sends nothing, also with a record from before
      // networks had their own settings.
      delete first.records[`${CHAIN_ID}:${ACCOUNT}`].canary.network;
      const sent = first.chain.sent.length;
      await again.controller.prepare(ACCOUNT);
      assert.equal(first.chain.rawFrameTransactions.length, 1);
      assert.equal(first.chain.sent.length, sent);
      assert.equal(again.proposals.length, 0);
      await again.controller.complete(ACCOUNT);
      assert.equal(first.chain.getCode(ACCOUNT), ecdsaDisabledDelegation());
    });

    it('does not trust a remembered test transaction the chain does not show succeeded', async function () {
      const first = createHarness();
      await first.controller.prepare(ACCOUNT);
      const { canaryTransaction } = (await first.controller.getInfo(ACCOUNT))
        .progress;
      first.chain.receipts[canaryTransaction] = {
        status: '0x1',
        frameReceipts: [{ status: '0x1' }, { status: '0x0' }],
      };
      const again = createHarness({
        chain: first.chain,
        records: first.records,
      });
      assert.equal(
        (await again.controller.getInfo(ACCOUNT)).progress,
        undefined,
      );
      await again.controller.prepare(ACCOUNT);
      assert.equal(first.chain.rawFrameTransactions.length, 2);
    });

    it('does not reuse a test transaction made with another key', async function () {
      const first = createHarness();
      await first.controller.prepare(ACCOUNT);
      first.records[`${CHAIN_ID}:${ACCOUNT}`].canary.keyHash =
        `0x${'99'.repeat(32)}`;
      const again = createHarness({
        chain: first.chain,
        records: first.records,
      });
      assert.equal(
        (await again.controller.getInfo(ACCOUNT)).progress,
        undefined,
      );
    });

    it('migrates with one EIP-7702 transaction, checks the result, then sends post-quantum', async function () {
      const { controller, chain, records, authorizations } = createHarness();
      await controller.prepare(ACCOUNT);
      const sentBefore = chain.sent.length;
      const nonce = chain.nonce[ACCOUNT];
      const record = await controller.complete(ACCOUNT);

      const migration = chain.sent[sentBefore];
      assert.equal(migration.to, ACCOUNT);
      assert.equal(migration.type, '0x4');
      assert.equal(Number(migration.nonce), nonce);
      assert.equal(Number(migration.gas), MIGRATION_GAS);
      assert.equal(migration.data, migrateCalldata(keyHash));
      assert.deepEqual(authorizations, [
        {
          signer: ACCOUNT,
          address: MIGRATOR_ADDRESS,
          chainId: Number(CHAIN_ID),
          // The account is sender and authority: the nonce after its own.
          nonce: nonce + 1,
        },
      ]);

      assert.equal(chain.getCode(ACCOUNT), ecdsaDisabledDelegation());
      assert.equal(chain.getStorage(ACCOUNT), keyHash);

      // The first transaction afterwards went out as a frame transaction.
      assert.equal(chain.sent.length, sentBefore + 2);
      assert.equal(chain.sent[sentBefore + 1].to, ACCOUNT);

      assert.equal(record.keyHash, keyHash);
      assert.equal(record.template, ACCOUNT_TEMPLATE_ADDRESS);
      assert.ok(record.migratedAt > 0);
      assert.equal(
        record.signatures,
        2,
        'the fixed probe and the canary are counted',
      );
      assert.equal(record.accountedNonce, nonce + 2);
      assert.deepEqual(records[`${CHAIN_ID}:${ACCOUNT}`], record);
      const info = await controller.getInfo(ACCOUNT);
      assert.equal(info.progress.step, 'done');
      assert.equal(info.accountCode, 'migrated');
    });

    it('reports a migration that did not take effect, and records nothing', async function () {
      const { controller, chain, records } = createHarness();
      await controller.prepare(ACCOUNT);
      chain.applyMigration = false;
      await assert.rejects(
        controller.complete(ACCOUNT),
        /did not migrate as expected/u,
      );
      assert.equal(records[`${CHAIN_ID}:${ACCOUNT}`]?.migratedAt, undefined);
    });

    it('requires the contracts to still be there', async function () {
      const { controller, chain } = createHarness();
      await controller.prepare(ACCOUNT);
      delete chain.code[MIGRATOR_ADDRESS];
      await assert.rejects(
        controller.complete(ACCOUNT),
        /contracts are missing/u,
      );
      assert.ok(chain.sent.every((tx) => !tx.authorizationList));
    });

    it('cannot run twice', async function () {
      const { controller } = createHarness();
      await controller.prepare(ACCOUNT);
      await controller.complete(ACCOUNT);
      await assert.rejects(
        controller.complete(ACCOUNT),
        /safety checks first/u,
      );
    });
  });
});
