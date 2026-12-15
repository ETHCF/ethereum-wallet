/**
 * ERC-8499 (draft, 2026-11-13): Hash-Based Key Derivation from BIP-39.
 *
 * A BIP-39 seed is extracted into a root, R = HKDF-Extract("HBKD/v1", seed),
 * the root expands into a chain sub-root ("slip44:60" for every EVM chain),
 * and the sub-root expands into one stateless seed per key type and account:
 *
 *   seed = HKDF-Expand(K, 0x01 || be32(account) || be16(L) || len8(name) ||
 *                         name, L)
 *
 * Every HKDF uses HMAC-SHA512.
 */
// Hash-based signatures and big-endian encodings are bit manipulation.
/* eslint-disable no-bitwise */
import { extract, expand } from '@noble/hashes/hkdf.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha512 } from '@noble/hashes/sha2.js';

export const HBKD_VERSION = 'HBKD/v1';
export const EVM_CHAIN_LABEL = 'slip44:60';

// ERC-8499 names only SLH-DSA key types; any other key type takes a name
// prefixed with its definer. leanSPHINCS is defined by EIP-8141 and its
// parameters are fixed by the scheme's context string.
export const LEAN_SPHINCS_KEY_TYPE =
  'eip-8141/leanSPHINCS:n18:h5.5.18:k16a10w16v36T340';

const PURPOSE_STATELESS = 0x01;
const PURPOSE_SUB_ROOT = 0x04;
const PURPOSE_FINGERPRINT = 0x05;

const MIN_LENGTH = 32;
const MAX_LENGTH = 16320;
const MAX_ACCOUNT = 2 ** 32 - 1;

const textEncoder = new TextEncoder();

function be16(value) {
  return Uint8Array.of((value >>> 8) & 0xff, value & 0xff);
}

function be32(value) {
  return Uint8Array.of(
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  );
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function assertBytes(value, length, name) {
  if (!(value instanceof Uint8Array) || value.length !== length) {
    throw new Error(`${name} must be ${length} bytes`);
  }
}

function lengthPrefixed(name) {
  if (name.length < 1 || name.length > 255) {
    throw new Error('A name is 1 to 255 bytes');
  }
  return concat(Uint8Array.of(name.length), name);
}

/**
 * The BIP-39 seed of a mnemonic: PBKDF2-HMAC-SHA512 over the NFKD-normalized
 * mnemonic, salted with "mnemonic" || passphrase, 2048 iterations, 64 bytes.
 * The mnemonic must already be validated against the wordlist.
 *
 * @param {string} mnemonic - The words, separated by single spaces.
 * @param {string} [passphrase] - The BIP-39 passphrase.
 * @returns {Uint8Array} The 64-byte seed.
 */
export function bip39Seed(mnemonic, passphrase = '') {
  if (typeof mnemonic !== 'string' || !/^[a-z]+( [a-z]+)*$/u.test(mnemonic)) {
    throw new Error(
      'The mnemonic must be lowercase words separated by single spaces',
    );
  }
  return pbkdf2(
    sha512,
    textEncoder.encode(mnemonic.normalize('NFKD')),
    textEncoder.encode(`mnemonic${passphrase}`.normalize('NFKD')),
    { c: 2048, dkLen: 64 },
  );
}

/**
 * The root of a BIP-39 seed or of random input keying material.
 *
 * @param {Uint8Array} ikm - A 64-byte BIP-39 seed, or at least 32 random bytes.
 * @returns {Uint8Array} The 64-byte root.
 */
export function rootFromSeed(ikm) {
  if (!(ikm instanceof Uint8Array) || ikm.length < 32) {
    throw new Error('Input keying material must be at least 32 bytes');
  }
  return extract(sha512, ikm, textEncoder.encode(HBKD_VERSION));
}

function assertLabel(label) {
  if (
    typeof label !== 'string' ||
    label.length < 1 ||
    label.length > 255 ||
    !/^[\x21-\x7e]+$/u.test(label)
  ) {
    throw new Error(
      'A label is 1 to 255 printable ASCII characters without spaces',
    );
  }
  if (label.startsWith('slip44:')) {
    const coinType = label.slice('slip44:'.length);
    if (!/^(0|[1-9][0-9]*)$/u.test(coinType) || Number(coinType) >= 2 ** 31) {
      throw new Error('Invalid chain label');
    }
  } else if (!label.includes('/')) {
    throw new Error('A label that is not a chain label must contain "/"');
  }
}

/**
 * A sub-root: HKDF-Expand(parent, 0x04 || be16(64) || len8(label) || label, 64).
 *
 * @param {Uint8Array} parent - The root (or, for non-chain labels, a sub-root).
 * @param {string} label - The sub-root's label, such as "slip44:60".
 * @returns {Uint8Array} The 64-byte sub-root.
 */
export function subRoot(parent, label) {
  assertBytes(parent, 64, 'The parent');
  assertLabel(label);
  return expand(
    sha512,
    parent,
    concat(
      Uint8Array.of(PURPOSE_SUB_ROOT),
      be16(64),
      lengthPrefixed(textEncoder.encode(label)),
    ),
    64,
  );
}

/**
 * The info bytes of a stateless seed.
 *
 * @param {number} account - The account, 0 to 2^32 - 1.
 * @param {number} length - The seed length L, 32 to 16320.
 * @param {string} keyType - The key type name.
 * @returns {Uint8Array} 0x01 || be32(account) || be16(L) || len8(name) || name.
 */
export function statelessSeedInfo(account, length, keyType) {
  if (!Number.isInteger(account) || account < 0 || account > MAX_ACCOUNT) {
    throw new Error('The account is an integer from 0 to 2^32 - 1');
  }
  if (!Number.isInteger(length) || length < MIN_LENGTH || length > MAX_LENGTH) {
    throw new Error('The seed length is 32 to 16320 bytes');
  }
  return concat(
    Uint8Array.of(PURPOSE_STATELESS),
    be32(account),
    be16(length),
    lengthPrefixed(textEncoder.encode(keyType)),
  );
}

/**
 * A stateless seed under a sub-root.
 *
 * @param {Uint8Array} parent - The 64-byte sub-root.
 * @param {number} account - The account index.
 * @param {number} length - The seed length L.
 * @param {string} keyType - The key type name.
 * @returns {Uint8Array} The L-byte seed.
 */
export function statelessSeed(parent, account, length, keyType) {
  assertBytes(parent, 64, 'The sub-root');
  return expand(
    sha512,
    parent,
    statelessSeedInfo(account, length, keyType),
    length,
  );
}

/**
 * The fingerprint of a sub-root, shown as 8 hex digits.
 *
 * @param {Uint8Array} parent - The 64-byte sub-root.
 * @returns {string} The fingerprint.
 */
export function fingerprint(parent) {
  assertBytes(parent, 64, 'The sub-root');
  const bytes = expand(
    sha512,
    parent,
    concat(Uint8Array.of(PURPOSE_FINGERPRINT), be16(4)),
    4,
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

/**
 * The leanSPHINCS SK.seed of an EVM account derived from a BIP-39 mnemonic.
 *
 * @param {string} mnemonic - The wallet's recovery phrase.
 * @param {number} account - The account index, the HD account's index.
 * @returns {{seed: Uint8Array, fingerprint: string}} The 32-byte seed and the
 * fingerprint of the slip44:60 sub-root.
 */
export function leanSphincsSeedFromMnemonic(mnemonic, account) {
  const chain = subRoot(rootFromSeed(bip39Seed(mnemonic)), EVM_CHAIN_LABEL);
  return {
    seed: statelessSeed(chain, account, 32, LEAN_SPHINCS_KEY_TYPE),
    fingerprint: fingerprint(chain),
  };
}

/**
 * The leanSPHINCS SK.seed of an imported (non-mnemonic) account. ERC-8499 has
 * no rule for an imported key; this uses its random-root construction with the
 * 32-byte secp256k1 private key as input keying material, so a backup of that
 * key still recovers the post-quantum key. Its account is 0.
 *
 * @param {Uint8Array} privateKey - The 32-byte secp256k1 private key.
 * @returns {{seed: Uint8Array, fingerprint: string}} The 32-byte seed and the
 * fingerprint of the slip44:60 sub-root.
 */
export function leanSphincsSeedFromPrivateKey(privateKey) {
  assertBytes(privateKey, 32, 'The private key');
  const chain = subRoot(rootFromSeed(privateKey), EVM_CHAIN_LABEL);
  return {
    seed: statelessSeed(chain, 0, 32, LEAN_SPHINCS_KEY_TYPE),
    fingerprint: fingerprint(chain),
  };
}
