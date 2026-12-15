import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import assert from 'assert';

import {
  NEW_ACCOUNT_STATE_GAS,
  POST_QUANTUM_STATUS,
  PostQuantumTransactions,
  VERIFY_FRAME_GAS,
  frameReceiptSucceeded,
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

  function create({ code = '0x', stored, enabled = true, record } = {}) {
    const calls = [];
    const signatures = [];
    const pq = new PostQuantumTransactions({
      query: async (method, params) => {
        calls.push([method, params]);
        if (method === 'eth_getCode') {
          return code;
        }
        if (method === 'eth_getStorageAt') {
          return stored ?? keyHash;
        }
        throw new Error(`unexpected ${method}`);
      },
      isEnabled: () => enabled,
      getKey: async () => ({ key, keyHash }),
      getRecord: () => record,
      onSignature: (address, chainId) => signatures.push([address, chainId]),
    });
    return { pq, calls, signatures };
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

  describe('sign', function () {
    it('produces a raw frame transaction whose proof verifies', async function () {
      const { pq, signatures } = create();
      const signed = await pq.sign(params(), CHAIN_ID);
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
      assert.equal((await near.pq.sign(params(), CHAIN_ID)).nearLimit, true);
      const spent = create({ record: { signatures: SIGNATURE_LIMIT } });
      await assert.rejects(
        spent.pq.sign(params(), CHAIN_ID),
        /signature limit/u,
      );
      assert.equal(spent.signatures.length, 0);
    });
  });

  describe('frameReceiptSucceeded', function () {
    it('requires every frame to succeed', function () {
      assert.equal(frameReceiptSucceeded(null), false);
      assert.equal(frameReceiptSucceeded({ status: '0x1' }), true);
      assert.equal(frameReceiptSucceeded({ status: '0x0' }), false);
      assert.equal(
        frameReceiptSucceeded({
          status: '0x1',
          frameReceipts: [{ status: '0x1' }, { status: '0x1' }],
        }),
        true,
      );
      assert.equal(
        frameReceiptSucceeded({
          status: '0x1',
          frameReceipts: [{ status: '0x1' }, { status: '0x0' }],
        }),
        false,
      );
      // Skipped frames of a failed atomic batch report status 2.
      assert.equal(
        frameReceiptSucceeded({ frameReceipts: [{ status: '0x2' }] }),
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
