/* eslint-disable no-bitwise */
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import assert from 'assert';
import fs from 'fs';
import path from 'path';

import {
  APPROVE_EXECUTION_AND_PAYMENT,
  ATOMIC_BATCH_FLAG,
  LEANSPHINCS_PROOF_GAS,
  LEANSPHINCS_VERIFIER,
  MODE,
  assertValidFrameTransaction,
  buildLeanSphincsTransaction,
  bytesToHex,
  computeGas,
  computeSigHash,
  computeTxHash,
  normalizeFrameTransaction,
  parseFrameTransaction,
  serializeFrameTransaction,
  signLeanSphincsFrameTransaction,
  verifyLeanSphincsProofs,
} from '../../../../app/scripts/lib/pq/frame-transaction';
import {
  LeanSphincsKey,
  verify,
} from '../../../../app/scripts/lib/pq/leansphincs';

const FIXTURES = path.join(__dirname, '../../../fixtures/hegota');
const CHAIN_ID = 0x2a0f1895;
const SENDER = '0x3f236e78affe0bb9068472c88bcd04fa0b7220c2';
const RECIPIENT = '0xff6593cc51ce4cca84a5a904c82979eddc489bd9';

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, file), 'utf8'));
}

describe('EIP-8141 frame transactions', function () {
  this.timeout(60000);

  describe('the EIP transaction hash vectors', function () {
    for (const vector of readJson('eip-8141-transaction-hash-vectors.json')) {
      it(vector.name, function () {
        const tx = parseFrameTransaction(vector.rawTransaction);
        assert.equal(bytesToHex(computeSigHash(tx)), vector.sigHash);
        assert.equal(bytesToHex(computeTxHash(tx)), vector.txHash);
        assert.equal(
          bytesToHex(serializeFrameTransaction(tx)),
          vector.rawTransaction,
        );
      });
    }
  });

  describe('a transaction from hegota-devnet-0', function () {
    const sample = readJson('reference/frametx.json');
    const tx = normalizeFrameTransaction(sample);

    it('has the hash the chain gave it', function () {
      assert.equal(bytesToHex(computeTxHash(tx)), sample.hash);
    });

    it('serializes and parses back to the same bytes', function () {
      const raw = serializeFrameTransaction(tx);
      assert.equal(raw[0], 0x06);
      const parsed = parseFrameTransaction(raw);
      assert.deepEqual(parsed, tx);
      assert.equal(
        bytesToHex(serializeFrameTransaction(parsed)),
        bytesToHex(raw),
      );
    });

    it('computes the gas its receipt reports', function () {
      // The calldata floor binds, so gasUsed is the floor exactly.
      assert.equal(computeGas(tx).maxGas, Number(sample.gas));
      assert.equal(computeGas(tx).calldataFloorGas, 0x5dea0);
    });

    it('is statically valid', function () {
      assert.doesNotThrow(() => assertValidFrameTransaction(tx));
    });

    it('elides proofs from the signature hash, but not from the transaction hash', function () {
      const frames = tx.frames.map((frame) => {
        if (frame.mode !== MODE.PROOF) {
          return frame;
        }
        const data = Uint8Array.from(frame.data);
        data[200] ^= 0xff;
        return { ...frame, data };
      });
      const altered = { ...tx, frames };
      assert.equal(
        bytesToHex(computeSigHash(altered)),
        bytesToHex(computeSigHash(tx)),
      );
      assert.notEqual(
        bytesToHex(computeTxHash(altered)),
        bytesToHex(computeTxHash(tx)),
      );
      // A proof of another length is a different signature hash.
      const shorter = {
        ...tx,
        frames: tx.frames.map((frame) =>
          frame.mode === MODE.PROOF
            ? { ...frame, data: frame.data.subarray(0, frame.data.length - 1) }
            : frame,
        ),
      };
      assert.notEqual(
        bytesToHex(computeSigHash(shorter)),
        bytesToHex(computeSigHash(tx)),
      );
    });
  });

  describe('static validity', function () {
    const base = {
      chainId: CHAIN_ID,
      nonce: 1,
      sender: SENDER,
      maxFee: 1,
      maxPriorityFeePerGas: 1,
    };
    const proof = {
      mode: MODE.PROOF,
      target: LEANSPHINCS_VERIFIER,
      gasLimit: LEANSPHINCS_PROOF_GAS,
      data: `0x${'11'.repeat(64)}`,
    };
    const check = (frames) => () =>
      assertValidFrameTransaction(
        normalizeFrameTransaction({ ...base, frames }),
      );

    it('rejects a proof frame after another frame', function () {
      assert.throws(
        check([{ mode: MODE.VERIFY, flags: 3, gasLimit: 1 }, proof]),
        /proof frames must lead/u,
      );
    });

    it('rejects a proof frame with flags, state gas or a zero key', function () {
      assert.throws(check([{ ...proof, flags: 1 }]), /flags and state/u);
      assert.throws(
        check([{ ...proof, stateGasLimit: 1 }]),
        /flags and state/u,
      );
      assert.throws(
        check([{ ...proof, data: `0x${'00'.repeat(32)}${'11'.repeat(32)}` }]),
        /claim/u,
      );
      assert.throws(check([{ ...proof, data: '0x11' }]), /claim/u);
    });

    it('rejects value outside SENDER frames', function () {
      assert.throws(
        check([
          { mode: MODE.DEFAULT, gasLimit: 1, value: 1, target: RECIPIENT },
        ]),
        /only SENDER/u,
      );
    });

    it('rejects approval of execution by another account', function () {
      assert.throws(
        check([
          {
            mode: MODE.VERIFY,
            flags: APPROVE_EXECUTION_AND_PAYMENT,
            target: RECIPIENT,
            gasLimit: 1,
          },
        ]),
        /only the sender/u,
      );
    });

    it('rejects invalid atomic batches and reserved flags', function () {
      assert.throws(
        check([
          {
            mode: MODE.SENDER,
            flags: ATOMIC_BATCH_FLAG,
            gasLimit: 1,
            target: RECIPIENT,
          },
        ]),
        /atomic batch/u,
      );
      assert.throws(
        check([
          { mode: MODE.SENDER, flags: 8, gasLimit: 1, target: RECIPIENT },
        ]),
        /reserved/u,
      );
    });

    it('rejects no frames and gas over the transaction cap', function () {
      assert.throws(check([]), /1 to 64/u);
      assert.throws(
        check([{ mode: MODE.SENDER, gasLimit: 2 ** 24, target: RECIPIENT }]),
        /gas cap/u,
      );
    });

    it('rejects a non-empty nonce key list and malformed encodings', function () {
      assert.throws(
        () =>
          normalizeFrameTransaction({
            ...base,
            nonceKeys: ['0x1'],
            frames: [],
          }),
        /nonce_keys/u,
      );
      assert.throws(() => parseFrameTransaction('0x02c0'), /Not a frame/u);
      assert.throws(() => parseFrameTransaction('0x06c0'), /Invalid/u);
    });
  });

  describe('leanSPHINCS transactions', function () {
    let key;

    before(function () {
      key = new LeanSphincsKey(new Uint8Array(32).fill(7));
    });

    function build(overrides = {}) {
      return buildLeanSphincsTransaction({
        chainId: CHAIN_ID,
        nonce: 5,
        sender: SENDER,
        publicKey: key.publicKey,
        to: RECIPIENT,
        value: 1000,
        data: '0x',
        verifyGas: 25000,
        callGas: 21000,
        callStateGas: 0,
        maxFee: 10n ** 15n,
        maxPriorityFeePerGas: 1,
        ...overrides,
      });
    }

    it('builds a proof, verify and sender frame', function () {
      const tx = build();
      assert.deepEqual(
        tx.frames.map((frame) => frame.mode),
        [MODE.PROOF, MODE.VERIFY, MODE.SENDER],
      );
      const [proof, verifyFrame, call] = tx.frames;
      assert.equal(proof.target, LEANSPHINCS_VERIFIER);
      assert.equal(proof.data.length, 64 + 36 + 5646);
      assert.equal(
        bytesToHex(proof.data.subarray(0, 32)),
        bytesToHex(keccak256(key.publicKey)),
      );
      assert.ok(proof.data.subarray(32, 64).every((byte) => byte === 0));
      assert.equal(verifyFrame.target, null);
      assert.equal(verifyFrame.flags, APPROVE_EXECUTION_AND_PAYMENT);
      assert.equal(call.target, RECIPIENT);
      assert.equal(call.value, 1000n);
    });

    it('signs sighash || 00000000 and verifies', function () {
      const tx = build();
      const signed = signLeanSphincsFrameTransaction(tx, key, verify);
      assert.ok(verifyLeanSphincsProofs(signed, verify));
      assert.equal(
        bytesToHex(computeSigHash(signed)),
        bytesToHex(computeSigHash(tx)),
      );
      const signature = signed.frames[0].data.subarray(100);
      const message = new Uint8Array(36);
      message.set(computeSigHash(tx), 0);
      assert.ok(verify(key.publicKey, message, signature));
      // The raw transaction parses back to the signed one.
      const raw = serializeFrameTransaction(signed);
      assert.ok(verifyLeanSphincsProofs(parseFrameTransaction(raw), verify));
    });

    it('binds the signature to every field', function () {
      const signed = signLeanSphincsFrameTransaction(build(), key, verify);
      const variants = [
        { ...signed, chainId: 1n },
        { ...signed, nonce: 6n },
        { ...signed, maxFee: signed.maxFee + 1n },
        {
          ...signed,
          frames: signed.frames.map((frame) =>
            frame.mode === MODE.SENDER ? { ...frame, value: 1001n } : frame,
          ),
        },
        {
          ...signed,
          frames: signed.frames.map((frame) =>
            frame.mode === MODE.SENDER ? { ...frame, target: SENDER } : frame,
          ),
        },
      ];
      for (const variant of variants) {
        assert.equal(verifyLeanSphincsProofs(variant, verify), false);
      }
    });

    it('refuses to sign for a key the proof frame does not claim', function () {
      const other = new LeanSphincsKey(new Uint8Array(32).fill(8));
      assert.throws(
        () => signLeanSphincsFrameTransaction(build(), other, verify),
        /does not claim this key/u,
      );
    });

    it('refuses contract creation', function () {
      assert.throws(() => build({ to: null }), /cannot deploy/u);
    });

    it('charges the floor for its 5.7 KB proof', function () {
      const { maxGas, calldataFloorGas } = computeGas(build());
      assert.ok(calldataFloorGas > 360000);
      assert.equal(maxGas, Math.max(maxGas, calldataFloorGas));
    });
  });
});
