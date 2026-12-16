import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import assert from 'assert';

import {
  NEW_ACCOUNT_STATE_GAS,
  POST_QUANTUM_STATUS,
  PostQuantumTransactions,
  VERIFY_FRAME_GAS,
  frameReceiptSucceeded,
  ordinaryReceiptSucceeded,
} from '../../../../../app/scripts/controllers/transactions/post-quantum';
import {
  ACCOUNT_TEMPLATE_ADDRESS,
  ecdsaDisabledDelegation,
} from '../../../../../app/scripts/lib/pq/contracts';
import {
  MODE,
  bytesToHex,
  computeGas,
  computeTxHash,
  parseFrameTransaction,
  verifyLeanSphincsProofs,
} from '../../../../../app/scripts/lib/pq/frame-transaction';
import {
  LeanSphincsKey,
  SIGNATURE_LIMIT,
  verify,
} from '../../../../../app/scripts/lib/pq/leansphincs';

const CHAIN_ID = 0x2a0f1895;
const ACCOUNT = '0x1111111111111111111111111111111111111111';
const RECIPIENT = '0x2222222222222222222222222222222222222222';

describe('PostQuantumTransactions', function () {
  this.timeout(60000);

  let key;
  let keyHash;

  before(function () {
    key = new LeanSphincsKey(new Uint8Array(32).fill(3));
    keyHash = bytesToHex(keccak256(key.publicKey));
  });

  async function quote(pq, tx) {
    return { keyHash, ...(await pq.estimate(tx, CHAIN_ID, key.publicKey)) };
  }

  function create({
    code = '0x',
    stored,
    enabled = true,
    record: initialRecord,
    nonce = '0x0',
  } = {}) {
    let record = initialRecord;
    const calls = [];
    const signatures = [];
    const records = [];
    const pq = new PostQuantumTransactions({
      query: async (method, params) => {
        calls.push([method, params]);
        if (method === 'eth_getCode') {
          return code;
        }
        if (method === 'eth_getStorageAt') {
          return stored ?? keyHash;
        }
        if (method === 'eth_getTransactionCount') {
          return nonce;
        }
        throw new Error(`unexpected ${method}`);
      },
      isEnabled: () => enabled,
      getKey: async () => ({ key, keyHash, hbkd: { source: 'mnemonic' } }),
      getRecord: () => record,
      setRecord: (address, chainId, next) => {
        records.push([address, chainId, next]);
        signatures.push([address, chainId]);
        record = next;
      },
    });
    return { pq, calls, signatures, records };
  }

  const params = (overrides = {}) => ({
    from: ACCOUNT,
    to: RECIPIENT,
    nonce: '0x7',
    value: '0x0',
    data: '0x',
    gas: '0x7530',
    maxFeePerGas: '0x77359400',
    maxPriorityFeePerGas: '0x3b9aca00',
    ...overrides,
  });

  describe('getStatus', function () {
    it('does not touch the chain while the setting or network does not apply', async function () {
      const { pq, calls } = create({
        enabled: false,
        code: ecdsaDisabledDelegation(),
      });
      assert.deepEqual(await pq.getStatus(ACCOUNT), {
        status: POST_QUANTUM_STATUS.NONE,
      });
      assert.equal(calls.length, 0);
    });

    it('treats accounts without code, and EIP-7702 delegations, as ECDSA accounts', async function () {
      for (const code of ['0x', `0xef0100${'33'.repeat(20)}`]) {
        const { pq } = create({ code });
        assert.equal(
          (await pq.getStatus(ACCOUNT)).status,
          POST_QUANTUM_STATUS.NONE,
        );
      }
    });

    it('recognizes an account migrated to this wallet’s template with its key', async function () {
      const { pq } = create({ code: ecdsaDisabledDelegation() });
      assert.deepEqual(await pq.getStatus(ACCOUNT), {
        status: POST_QUANTUM_STATUS.MIGRATED,
        keyHash,
      });
    });

    it('refuses an account holding another key', async function () {
      const { pq } = create({
        code: ecdsaDisabledDelegation(),
        stored: `0x${'99'.repeat(32)}`,
      });
      assert.equal(
        (await pq.getStatus(ACCOUNT)).status,
        POST_QUANTUM_STATUS.FOREIGN,
      );
    });

    it('refuses an ECDSA-disabled delegation to other code', async function () {
      const { pq } = create({ code: `0xef0101${'44'.repeat(20)}` });
      assert.equal(
        (await pq.getStatus(ACCOUNT)).status,
        POST_QUANTUM_STATUS.FOREIGN,
      );
    });
  });

  describe('recordIfMigrated', function () {
    it('marks restored usage uncertain and budgets for the nonce, self-test and canary', async function () {
      const { pq, records } = create({
        code: ecdsaDisabledDelegation(),
        nonce: '0x2a',
      });
      assert.equal(await pq.recordIfMigrated(ACCOUNT, '0x2a0f1895'), true);
      assert.equal(records.length, 1);
      const [address, chainId, record] = records[0];
      assert.equal(address, ACCOUNT);
      assert.equal(chainId, '0x2a0f1895');
      assert.equal(record.keyHash, keyHash);
      assert.equal(record.template, ACCOUNT_TEMPLATE_ADDRESS);
      assert.deepEqual(record.hbkd, { source: 'mnemonic' });
      assert.equal(record.detected, true);
      assert.ok(record.migratedAt > 0);
      assert.equal(record.signatures, 44);
      assert.equal(record.accountedNonce, 42);
      assert.equal(record.signatureHistoryUncertain, true);
    });

    it('keeps a larger signature count already recorded', async function () {
      const { pq, records } = create({
        code: ecdsaDisabledDelegation(),
        nonce: '0x2',
        record: { signatures: 9 },
      });
      assert.equal(await pq.recordIfMigrated(ACCOUNT, '0x2a0f1895'), true);
      assert.equal(records[0][2].signatures, 9);
    });

    it('leaves new, ECDSA and foreign accounts, and recorded ones, alone', async function () {
      const cases = [
        { code: '0x' },
        { code: `0xef0100${'33'.repeat(20)}` },
        { code: `0xef0101${'44'.repeat(20)}` },
        { code: ecdsaDisabledDelegation(), stored: `0x${'99'.repeat(32)}` },
      ];
      for (const options of cases) {
        const { pq, records } = create(options);
        assert.equal(
          await pq.recordIfMigrated(ACCOUNT, '0x2a0f1895'),
          false,
          JSON.stringify(options),
        );
        assert.equal(records.length, 0);
      }
      const recorded = create({
        code: ecdsaDisabledDelegation(),
        record: { migratedAt: 1, keyHash },
      });
      assert.equal(
        await recorded.pq.recordIfMigrated(ACCOUNT, '0x2a0f1895'),
        false,
      );
      assert.equal(recorded.calls.length, 0);
    });

    it('does nothing off a post-quantum chain', async function () {
      const { pq, calls, records } = create({
        enabled: false,
        code: ecdsaDisabledDelegation(),
      });
      assert.equal(await pq.recordIfMigrated(ACCOUNT, '0x1'), false);
      assert.equal(calls.length, 0);
      assert.equal(records.length, 0);
    });

    it('records nothing when the node returns a malformed nonce', async function () {
      const { pq, records } = create({
        code: ecdsaDisabledDelegation(),
        nonce: 42,
      });
      await assert.rejects(
        pq.recordIfMigrated(ACCOUNT, '0x2a0f1895'),
        /malformed nonce/u,
      );
      assert.equal(records.length, 0);
    });
  });

  describe('buildTransaction', function () {
    it('sizes the fee budget from the frames', function () {
      const { pq } = create();
      const { tx, maxGas, maxFee } = pq.buildTransaction(
        params(),
        CHAIN_ID,
        key.publicKey,
      );
      assert.equal(maxGas, computeGas(tx).maxGas);
      assert.equal(maxFee, BigInt(maxGas) * 0x77359400n);
      assert.equal(tx.maxFee, maxFee);
      assert.equal(tx.maxPriorityFeePerGas, 0x3b9aca00n);
      assert.equal(tx.nonce, 7n);
      assert.equal(tx.frames[1].gasLimit, BigInt(VERIFY_FRAME_GAS));
      const call = tx.frames[2];
      assert.equal(call.mode, MODE.SENDER);
      assert.equal(call.gasLimit, 0x7530n);
      assert.equal(call.stateGasLimit, 0x7530n);
    });

    it('reserves the state gas to create the recipient of a value transfer', function () {
      const { pq } = create();
      const { tx } = pq.buildTransaction(
        params({ value: '0x1', gas: '0x5208' }),
        CHAIN_ID,
        key.publicKey,
      );
      assert.equal(tx.frames[2].stateGasLimit, NEW_ACCOUNT_STATE_GAS);
      assert.equal(NEW_ACCOUNT_STATE_GAS, 183600n);
    });

    it('takes a legacy gas price as both fee fields', function () {
      const { pq } = create();
      const { tx } = pq.buildTransaction(
        params({
          maxFeePerGas: undefined,
          maxPriorityFeePerGas: undefined,
          gasPrice: '0x10',
        }),
        CHAIN_ID,
        key.publicKey,
      );
      assert.equal(tx.maxPriorityFeePerGas, 0x10n);
    });

    it('refuses what a frame transaction from the account cannot carry', function () {
      const { pq } = create();
      const cases = [
        [params({ to: undefined }), /deploy contracts/u],
        [params({ type: '0x4' }), /EIP-7702/u],
        [params({ authorizationList: [] }), /EIP-7702/u],
        [params({ accessList: [] }), /access lists/u],
        [params({ blobVersionedHashes: [] }), /blobs/u],
      ];
      const { publicKey } = key;
      for (const [txParams, error] of cases) {
        assert.throws(
          () => pq.buildTransaction(txParams, CHAIN_ID, publicKey),
          error,
        );
      }
    });
  });

  describe('the state gas reserved for a transfer’s recipient', function () {
    const transfer = params({ value: '0x1', gas: '0x5208' });
    const ZERO = '0x0';

    // A signer whose recipient lookups answer with `recipient`: a function
    // (method, params) => answer, a value per method, or an error to throw.
    function withRecipient(recipient, extra = {}) {
      const calls = [];
      let record;
      const pq = new PostQuantumTransactions({
        query: async (method, args) => {
          calls.push([method, args]);
          const answer =
            typeof recipient === 'function'
              ? recipient(method, args)
              : recipient[method];
          if (answer instanceof Error) {
            throw answer;
          }
          return answer;
        },
        isEnabled: () => true,
        getKey: async () => ({ key, keyHash }),
        getRecord: () => record,
        setRecord: (_address, _chainId, next) => {
          record = next;
        },
        ...extra,
      });
      return { pq, calls };
    }

    const stateGasOf = (tx) => tx.frames.at(-1).stateGasLimit;

    it('is not reserved for a recipient that exists at the safe block', async function () {
      for (const answers of [
        {
          eth_getTransactionCount: '0x1',
          eth_getBalance: ZERO,
          eth_getCode: '0x',
        },
        {
          eth_getTransactionCount: ZERO,
          eth_getBalance: '0x1',
          eth_getCode: '0x',
        },
        {
          eth_getTransactionCount: ZERO,
          eth_getBalance: ZERO,
          eth_getCode: '0x6000',
        },
      ]) {
        const { pq, calls } = withRecipient(answers);
        assert.equal(await pq.recipientExists(transfer), true);
        assert.deepEqual(
          calls.map(([method, [address, block]]) => [method, address, block]),
          [
            ['eth_getTransactionCount', RECIPIENT, 'safe'],
            ['eth_getBalance', RECIPIENT, 'safe'],
            ['eth_getCode', RECIPIENT, 'safe'],
          ],
        );
      }
      const { pq } = withRecipient({
        eth_getTransactionCount: '0x5',
        eth_getBalance: '0x10',
        eth_getCode: '0x',
      });
      const reserved = pq.buildTransaction(transfer, CHAIN_ID, key.publicKey);
      const exists = pq.buildTransaction(transfer, CHAIN_ID, key.publicKey, {
        recipientExists: true,
      });
      assert.equal(stateGasOf(reserved.tx), NEW_ACCOUNT_STATE_GAS);
      assert.equal(stateGasOf(exists.tx), 0x5208n);
      // The state gas not reserved, and the byte the smaller limit saves in
      // the encoding (0x5208 against 0x02cd30) at the calldata floor's 64 gas.
      assert.equal(
        reserved.maxGas - exists.maxGas,
        Number(NEW_ACCOUNT_STATE_GAS - 0x5208n) + 64,
      );
      const estimate = await pq.estimate(transfer, CHAIN_ID, key.publicKey);
      assert.equal(
        estimate.maxGas,
        computeGas({
          ...exists.tx,
          nonce: 0xffffffffn,
        }).maxGas,
      );
    });

    it('is reserved for a recipient that does not exist yet', async function () {
      const { pq } = withRecipient({
        eth_getTransactionCount: ZERO,
        eth_getBalance: ZERO,
        eth_getCode: '0x',
      });
      assert.equal(await pq.recipientExists(transfer), false);
    });

    it('falls back to reserving it when the lookup fails, hangs or answers oddly', async function () {
      const cases = {
        'an RPC error': {
          eth_getTransactionCount: '0x1',
          eth_getBalance: new Error('header not found'),
          eth_getCode: '0x',
        },
        'an unsupported block tag': () => new Error('invalid block tag safe'),
        'no answer': {},
        'a malformed nonce': {
          eth_getTransactionCount: 'one',
          eth_getBalance: '0x1',
          eth_getCode: '0x',
        },
        'a number instead of a hex string': {
          eth_getTransactionCount: 1,
          eth_getBalance: '0x1',
          eth_getCode: '0x',
        },
        'malformed code': {
          eth_getTransactionCount: '0x1',
          eth_getBalance: '0x1',
          eth_getCode: '0x600',
        },
      };
      for (const [name, answers] of Object.entries(cases)) {
        const { pq } = withRecipient(answers);
        assert.equal(await pq.recipientExists(transfer), false, name);
        const { maxGas } = await pq.estimate(transfer, CHAIN_ID, key.publicKey);
        assert.equal(
          maxGas,
          pq.buildTransaction(
            { ...transfer, nonce: '0xffffffff' },
            CHAIN_ID,
            key.publicKey,
          ).maxGas,
          name,
        );
      }

      const { pq: slow } = withRecipient(() => new Promise(() => undefined), {
        recipientLookupTimeoutMs: 20,
      });
      const started = Date.now();
      assert.equal(await slow.recipientExists(transfer), false);
      assert.ok(Date.now() - started < 1000);
    });

    it('is not looked up when nothing is transferred', async function () {
      const { pq, calls } = withRecipient({});
      assert.equal(await pq.recipientExists(params()), false);
      assert.equal(await pq.recipientExists(params({ to: undefined })), false);
      assert.equal(calls.length, 0);
    });

    it('keeps the approved state gas even when the RPC goes offline', async function () {
      const { pq } = withRecipient({
        eth_getTransactionCount: '0x1',
        eth_getBalance: ZERO,
        eth_getCode: '0x',
      });
      const approval = await quote(pq, transfer);
      pq.query = async () => {
        throw new Error('offline');
      };
      const signed = await pq.sign(transfer, CHAIN_ID, approval);
      assert.equal(stateGasOf(parseFrameTransaction(signed.rawTx)), 0x5208n);
      assert.ok(BigInt(signed.maxFee) <= BigInt(approval.maxFee));
    });

    it('decides what the signed transaction reserves', async function () {
      const exists = withRecipient({
        eth_getTransactionCount: '0x1',
        eth_getBalance: ZERO,
        eth_getCode: '0x',
      });
      const fresh = withRecipient({
        eth_getTransactionCount: ZERO,
        eth_getBalance: ZERO,
        eth_getCode: '0x',
      });
      const failing = withRecipient(() => new Error('offline'));
      const signedState = async ({ pq }) =>
        stateGasOf(
          parseFrameTransaction(
            (await pq.sign(transfer, CHAIN_ID, await quote(pq, transfer)))
              .rawTx,
          ),
        );
      assert.equal(await signedState(exists), 0x5208n);
      assert.equal(await signedState(fresh), NEW_ACCOUNT_STATE_GAS);
      assert.equal(await signedState(failing), NEW_ACCOUNT_STATE_GAS);
    });
  });

  describe('sign', function () {
    it('reserves the last slot only once across concurrent signing attempts', async function () {
      const { pq, records } = create({
        record: { signatures: SIGNATURE_LIMIT - 1 },
      });
      const approval = await quote(pq, params());
      const results = await Promise.allSettled([
        pq.sign(params(), CHAIN_ID, approval),
        pq.sign(params({ nonce: '0x8' }), CHAIN_ID, approval),
      ]);
      assert.equal(
        results.filter(({ status }) => status === 'fulfilled').length,
        1,
      );
      assert.match(
        results.find(({ status }) => status === 'rejected').reason.message,
        /signature limit/u,
      );
      assert.equal(records.length, 1);
      assert.equal(records[0][2].signatures, SIGNATURE_LIMIT);
    });

    it('reserves before the signer runs, including when it fails', async function () {
      const { pq, records } = create();
      const approval = await quote(pq, params());
      pq.getKey = async () => ({
        keyHash,
        key: {
          publicKey: key.publicKey,
          sign() {
            assert.equal(records.at(-1)[2].signatures, 1);
            throw new Error('signer stopped');
          },
        },
      });
      await assert.rejects(
        pq.sign(params(), CHAIN_ID, approval),
        /signer stopped/u,
      );
      assert.equal(pq.getRecord().signatures, 1);
    });

    it('counts replacements separately and adds unexplained nonce advances only once', async function () {
      const { pq } = create({
        nonce: '0xa',
        record: { keyHash, migratedAt: 1, signatures: 22, accountedNonce: 7 },
      });
      const approval = await quote(pq, params());
      await pq.sign(params(), CHAIN_ID, approval);
      const replacement = params({ maxFeePerGas: '0x88359400' });
      await pq.sign(replacement, CHAIN_ID, await quote(pq, replacement));
      assert.equal(pq.getRecord().signatures, 24);
      assert.equal(pq.getRecord().accountedNonce, 8);
      await pq.syncSignatureUsage(ACCOUNT, CHAIN_ID, keyHash);
      await pq.syncSignatureUsage(ACCOUNT, CHAIN_ID, keyHash);
      assert.equal(pq.getRecord().signatures, 26);
      assert.equal(pq.getRecord().signatureHistoryUncertain, true);
      await assert.rejects(
        pq.sign(params(), CHAIN_ID, approval),
        /Signature history changed/u,
      );
      assert.equal((await quote(pq, params())).signatureHistoryUncertain, true);
    });

    it('will not sign without a matching key and sufficient approved budget', async function () {
      const { pq, signatures } = create();
      await assert.rejects(pq.sign(params(), CHAIN_ID), /approval/u);
      await assert.rejects(
        pq.sign(params(), CHAIN_ID, { keyHash, maxFee: '0x1' }),
        /exceeds/u,
      );
      await assert.rejects(
        pq.sign(params(), CHAIN_ID, { keyHash: '0x00', maxFee: '0x1' }),
        /approval/u,
      );
      assert.deepEqual(signatures, []);
    });

    it('produces a raw frame transaction whose proof verifies', async function () {
      const { pq, signatures } = create();
      const signed = await pq.sign(
        params(),
        CHAIN_ID,
        await quote(pq, params()),
      );
      const tx = parseFrameTransaction(signed.rawTx);
      assert.ok(verifyLeanSphincsProofs(tx, verify));
      assert.equal(bytesToHex(computeTxHash(tx)), signed.hash);
      assert.equal(tx.sender, ACCOUNT);
      assert.equal(tx.chainId, BigInt(CHAIN_ID));
      assert.equal(tx.frames[2].target, RECIPIENT);
      assert.equal(signed.keyHash, keyHash);
      assert.equal(signed.signatures, 1);
      assert.equal(signed.nearLimit, false);
      assert.deepEqual(signatures, [[ACCOUNT, CHAIN_ID]]);
    });

    it('warns near the signature limit, and stops at it', async function () {
      const near = create({ record: { signatures: SIGNATURE_LIMIT * 0.9 } });
      assert.equal(
        (await near.pq.sign(params(), CHAIN_ID, await quote(near.pq, params())))
          .nearLimit,
        true,
      );
      const spent = create({ record: { signatures: SIGNATURE_LIMIT } });
      await assert.rejects(
        spent.pq.sign(params(), CHAIN_ID),
        /signature limit/u,
      );
      assert.equal(spent.signatures.length, 0);
    });
  });

  describe('receipt validation', function () {
    const ok = { status: '0x1' };

    it('checks ordinary receipts separately from three-frame receipts', function () {
      assert.equal(ordinaryReceiptSucceeded(ok), true);
      assert.equal(ordinaryReceiptSucceeded({ status: '0x0' }), false);
      const receipt = { ...ok, frameReceipts: [ok, ok, ok] };
      assert.equal(ordinaryReceiptSucceeded(receipt), false);
      assert.equal(frameReceiptSucceeded(receipt), true);
      assert.equal(frameReceiptSucceeded(ok), false);
    });

    it('rejects failed, empty, partial, malformed or skipped frames', function () {
      assert.equal(frameReceiptSucceeded(null), false);
      for (const frames of [
        null,
        {},
        [],
        [ok, ok],
        [ok, ok, ok, ok],
        Array(3),
        [ok, null, ok],
        [ok, {}, ok],
        [ok, { status: true }, ok],
        [ok, { status: '0x0' }, ok],
        [ok, ok, { status: '0x2' }],
      ]) {
        assert.equal(
          frameReceiptSucceeded({ ...ok, frameReceipts: frames }),
          false,
        );
      }
    });

    // An EIP-8141 receipt has no transaction-level status; the one the node
    // returns over JSON-RPC is not meaningful (hegota-devnet-0 reports 0x0
    // for a transfer whose frames all succeeded, e.g. 0x65c9cd31…a481b3).
    it('derives success from the frames, not the top-level status', function () {
      for (const status of ['0x0', '0x1', undefined]) {
        assert.equal(
          frameReceiptSucceeded({ status, frameReceipts: [ok, ok, ok] }),
          true,
        );
      }
      assert.equal(
        frameReceiptSucceeded({
          status: '0x1',
          frameReceipts: [ok, ok, { status: '0x0' }],
        }),
        false,
      );
    });
  });

  it('uses the template the contracts module deploys', function () {
    assert.equal(
      ecdsaDisabledDelegation(),
      `0xef0101${ACCOUNT_TEMPLATE_ADDRESS.slice(2)}`,
    );
  });
});
