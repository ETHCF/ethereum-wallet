/* eslint-disable no-bitwise */
import assert from 'assert';
import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';

import {
  bytesToHex,
  normalizeFrameTransaction,
  verifyLeanSphincsProofs,
} from '../../../../app/scripts/lib/pq/frame-transaction';
import {
  LeanSphincsKey,
  MESSAGE_SIZE,
  PUBLIC_KEY_SIZE,
  SEED_SIZE,
  SIGNATURE_SIZE,
  verify,
} from '../../../../app/scripts/lib/pq/leansphincs';

const FIXTURES = path.join(__dirname, '../../../fixtures/hegota');

// The leanVM test vectors (crates/lean_sphincs/tests at bindings-v0.23.0-beta.3,
// via spamoor): seed S[i] = 37i + 11, message m[i] = 7i + 3.
function knownSeed() {
  return Uint8Array.from({ length: SEED_SIZE }, (_, i) => (37 * i + 11) & 0xff);
}

function knownMessage() {
  return Uint8Array.from(
    { length: MESSAGE_SIZE },
    (_, i) => (7 * i + 3) & 0xff,
  );
}

function readVectors(name) {
  return fs
    .readFileSync(path.join(FIXTURES, 'leansphincs', name), 'utf8')
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/u));
}

function fromHex(hex) {
  return new Uint8Array(Buffer.from(hex.trim(), 'hex'));
}

describe('leanSPHINCS', function () {
  // Key generation takes about two seconds.
  this.timeout(120000);

  let knownKey;

  before(function () {
    knownKey = new LeanSphincsKey(knownSeed());
  });

  it('has the devnet sizes', function () {
    assert.equal(SEED_SIZE, 32);
    assert.equal(MESSAGE_SIZE, 36);
    assert.equal(PUBLIC_KEY_SIZE, 36);
    assert.equal(SIGNATURE_SIZE, 5646);
  });

  it('matches the leanVM known-answer public key and signature', function () {
    const [pkHex, sigHex] = fs
      .readFileSync(path.join(FIXTURES, 'leansphincs/known_answer.hex'), 'utf8')
      .trim()
      .split('\n');
    assert.equal(bytesToHex(knownKey.publicKey), `0x${pkHex.trim()}`);
    const signature = knownKey.sign(knownMessage());
    assert.equal(bytesToHex(signature), `0x${sigHex.trim()}`);
    assert.ok(verify(knownKey.publicKey, knownMessage(), signature));
  });

  it('rejects every leanVM negative vector', function () {
    const lines = fs
      .readFileSync(
        path.join(FIXTURES, 'leansphincs/known_answer_rejects.hex'),
        'utf8',
      )
      .trim()
      .split('\n');
    assert.equal(lines.length, 21);
    for (const line of lines) {
      const [name, pk, msg, sig] = line.trim().split(/\s+/u);
      assert.equal(
        verify(fromHex(pk), fromHex(msg), fromHex(sig)),
        false,
        `accepted negative vector ${name}`,
      );
    }
  });

  it('signs deterministically', function () {
    const msg = knownMessage();
    assert.deepEqual(knownKey.sign(msg), knownKey.sign(msg));
  });

  it('rejects a signature after any single bit flip in key, message or signature', function () {
    const msg = knownMessage();
    const signature = knownKey.sign(msg);
    const pk = knownKey.publicKey;
    // A spread of positions through every section of the signature: the
    // randomizer, FORS openings, each layer's counter, chains and path.
    const positions = [0, 17, 18, 300, 3000, 4000, 4100, 4500, 5000, 5645];
    for (const position of positions) {
      const flipped = Uint8Array.from(signature);
      flipped[position] ^= 0x01;
      assert.equal(
        verify(pk, msg, flipped),
        false,
        `signature byte ${position}`,
      );
    }
    for (const position of [0, 17, 18, 35]) {
      const flipped = Uint8Array.from(pk);
      flipped[position] ^= 0x80;
      assert.equal(
        verify(flipped, msg, signature),
        false,
        `key byte ${position}`,
      );
    }
    for (const position of [0, 31, 35]) {
      const flipped = Uint8Array.from(msg);
      flipped[position] ^= 0x01;
      assert.equal(
        verify(pk, flipped, signature),
        false,
        `message byte ${position}`,
      );
    }
  });

  it('rejects inputs of the wrong size', function () {
    const msg = knownMessage();
    const signature = knownKey.sign(msg);
    const pk = knownKey.publicKey;
    assert.equal(verify(pk.subarray(1), msg, signature), false);
    assert.equal(verify(pk, msg.subarray(1), signature), false);
    assert.equal(verify(pk, msg, signature.subarray(1)), false);
    assert.equal(verify(pk, msg, new Uint8Array(SIGNATURE_SIZE + 1)), false);
    assert.equal(verify('0x00', msg, signature), false);
    assert.throws(() => new LeanSphincsKey(new Uint8Array(31)), /32 bytes/u);
    assert.throws(() => knownKey.sign(new Uint8Array(32)), /36 bytes/u);
  });

  it('verifies a leanSPHINCS frame transaction taken from hegota-devnet-0', function () {
    const sample = JSON.parse(
      fs.readFileSync(path.join(FIXTURES, 'reference/frametx.json'), 'utf8'),
    );
    const tx = normalizeFrameTransaction(sample);
    assert.ok(verifyLeanSphincsProofs(tx, verify));
    const tampered = {
      ...tx,
      nonce: tx.nonce + 1n,
    };
    assert.equal(verifyLeanSphincsProofs(tampered, verify), false);
  });

  it('cannot sign after it is destroyed', function () {
    const key = new LeanSphincsKey(randomBytes(32));
    key.destroy();
    assert.throws(() => key.sign(knownMessage()));
  });

  // Vectors recorded from the leanVM Node bindings (@kevaundray/lean-pq
  // 0.23.0-beta.3) for random seeds and messages: seed, public key, message
  // and signature per line.
  it('matches the leanVM bindings for recorded seeds and messages', function () {
    const lines = readVectors('oracle_signatures.hex');
    assert.equal(lines.length, 9);
    const keys = new Map();
    for (const [seed, pk, msg, sig] of lines) {
      if (!keys.has(seed)) {
        keys.set(seed, new LeanSphincsKey(fromHex(seed)));
      }
      const key = keys.get(seed);
      assert.equal(bytesToHex(key.publicKey), `0x${pk}`);
      assert.equal(bytesToHex(key.sign(fromHex(msg))), `0x${sig}`);
      assert.ok(verify(fromHex(pk), fromHex(msg), fromHex(sig)));
    }
  });

  // Single bit flips of a bindings signature, each rejected by the bindings.
  it('rejects the corrupted signatures the leanVM bindings reject', function () {
    const lines = readVectors('oracle_rejects.hex');
    assert.equal(lines.length, 20);
    for (const [name, pk, msg, sig] of lines) {
      assert.equal(
        verify(fromHex(pk), fromHex(msg), fromHex(sig)),
        false,
        name,
      );
    }
  });
});
