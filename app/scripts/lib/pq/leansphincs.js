/**
 * leanSPHINCS: the stateless hash-based signature scheme the EIP-8141
 * LEANSPHINCS_VERIFIER (0x81a3) checks on hegota-devnet-0. It is SLH-DSA
 * (FIPS 205) over Keccak-256 truncated to 18 bytes, with WOTS+C one-time
 * signatures, FORS, and a three-layer hypertree with top-tree surrogate pruning.
 *
 * This is a port of spamoor's txtypes/leansphincs (pure Go), which follows
 * crates/lean_sphincs of leanEthereum/leanVM at bindings-v0.23.0-beta.3
 * (commit c61a17c4349fc810cb3715cf6d7ae71a871da365). The tests check it byte for
 * byte against that crate's known-answer vectors and its Node bindings.
 *
 * Parameters: n = 18, FORS k = 16 trees of height a = 10, WOTS+C with v = 36
 * chains of w = 16 positions and target sum T = 340, hypertree layer heights
 * (5, 5, 18) from the bottom, and a kept top subtree of height b = 10 with 8
 * surrogates above it. A public key is 36 bytes, a message 36 bytes and a
 * signature 5646 bytes. A key must not sign more than 340,000 distinct messages.
 */
// Hash-based signatures and big-endian encodings are bit manipulation.
/* eslint-disable no-bitwise */
import { keccak_256 as keccak256, shake256 } from '@noble/hashes/sha3.js';

const n = 18;
const ADRS_SIZE = 22;
const PREFIX_SIZE = n + ADRS_SIZE;
const COUNTER_SIZE = 4;

const CHAINS = 36;
const CHAIN_STEPS = 15;
const TARGET_SUM = 340;
const LOWER_HEIGHT = 5;
const TOP_HEIGHT = 18;
const KEPT_HEIGHT = 10;
const LAYERS = 3;

const SURROGATE_COUNT = TOP_HEIGHT - KEPT_HEIGHT;
const TOTAL_HEIGHT = 2 * LOWER_HEIGHT + TOP_HEIGHT;

const FORS_TREES = 16;
const FORS_HEIGHT = 10;
const FORS_LEAVES = 1 << FORS_HEIGHT;
const FORS_OPENING_SIZE = n + FORS_HEIGHT * n;

const MD_SIZE = (FORS_TREES * FORS_HEIGHT) / 8;
const TREE_INDEX_BITS = TOTAL_HEIGHT - LOWER_HEIGHT;

const FORS_OFFSET = n;
const HT_OFFSET = FORS_OFFSET + FORS_TREES * FORS_OPENING_SIZE;

const MAX_ATTEMPTS = 2 ** 32;

export const SEED_SIZE = 32;
export const MESSAGE_SIZE = 36;
export const PUBLIC_KEY_SIZE = 2 * n;
export const SIGNATURE_SIZE =
  n +
  FORS_TREES * FORS_OPENING_SIZE +
  2 * (COUNTER_SIZE + CHAINS * n + LOWER_HEIGHT * n) +
  COUNTER_SIZE +
  CHAINS * n +
  TOP_HEIGHT * n;
// The number of distinct messages one key may sign (standard user profile).
export const SIGNATURE_LIMIT = 340000;

const ADRS_CHAIN = 0;
const ADRS_WOTS_PK = 1;
const ADRS_TREE = 2;
const ADRS_FORS_TREE = 3;
const ADRS_FORS_ROOTS = 4;
const ADRS_WOTS_PRF = 5;
const ADRS_FORS_PRF = 6;
const ADRS_ENCODING = 7;
const ADRS_SURROGATE = 8;
const ADRS_KEYS = 9;

const textEncoder = new TextEncoder();
const SCHEME_TAG = textEncoder.encode('leanSPHINCS');
export const CONTEXT = 'leanSPHINCS:n18:h5.5.18:k16a10w16v36T340';
const CONTEXT_BYTES = textEncoder.encode(CONTEXT);
const MESSAGE_FRAME = concat(
  Uint8Array.of(0x00, CONTEXT_BYTES.length),
  CONTEXT_BYTES,
);

const LAYER_HEIGHT = [LOWER_HEIGHT, LOWER_HEIGHT, TOP_HEIGHT];
const LAYER_BELOW = [0, LOWER_HEIGHT, 2 * LOWER_HEIGHT];

function concat(...parts) {
  let length = 0;
  for (const part of parts) {
    length += part.length;
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function writeUint32(dst, offset, value) {
  dst[offset] = (value >>> 24) & 0xff;
  dst[offset + 1] = (value >>> 16) & 0xff;
  dst[offset + 2] = (value >>> 8) & 0xff;
  dst[offset + 3] = value & 0xff;
}

function readUint32(src, offset) {
  return (
    ((src[offset] << 24) >>> 0) +
    (src[offset + 1] << 16) +
    (src[offset + 2] << 8) +
    src[offset + 3]
  );
}

// FIPS 205's 22-byte compressed address ADRSc:
// layer (1) || tree (8) || type (1) || keypair (4) || word2 (4) || word3 (4).
// Every tree index here is below 2^23, so the high word of tree is always 0.
function writeAdrs(dst, offset, layer, tree, type, keyPair, word2, word3) {
  dst[offset] = layer;
  writeUint32(dst, offset + 1, Math.floor(tree / 2 ** 32));
  writeUint32(dst, offset + 5, tree >>> 0);
  dst[offset + 9] = type;
  writeUint32(dst, offset + 10, keyPair);
  writeUint32(dst, offset + 14, word2);
  writeUint32(dst, offset + 18, word3);
}

// The one-time key of a layer on the way from bottom leaf idx up to the root.
function otsKeyOf(layer, idx) {
  const e = Math.floor(idx / 2 ** LAYER_BELOW[layer]);
  const height = LAYER_HEIGHT[layer];
  return {
    layer,
    tree: Math.floor(e / 2 ** height),
    leaf: e % 2 ** height,
  };
}

// A built Merkle tree: every node, level by level from the leaves.
class Tree {
  constructor(height, levels) {
    this.height = height;
    this.levels = levels;
  }

  root() {
    return this.levels[this.height].subarray(0, n);
  }

  // Writes the siblings from leaf up to the root into out, height 0 first.
  path(leaf, out, outOffset) {
    for (let z = 0; z < this.height; z++) {
      const sibling = (leaf >>> z) ^ 1;
      out.set(
        this.levels[z].subarray(sibling * n, (sibling + 1) * n),
        outOffset + z * n,
      );
    }
  }
}

/**
 * The tweakable hash Th(PK.seed, ADRSc, M), with one reusable preimage buffer:
 * PK.seed || ADRSc || payload.
 */
class Hasher {
  constructor(pkSeed) {
    this.buf = new Uint8Array(PREFIX_SIZE + CHAINS * n);
    this.buf.set(pkSeed.subarray(0, n), 0);
    this.payload = this.buf.subarray(PREFIX_SIZE);
  }

  adrs(key, type, keyPair, word2, word3) {
    writeAdrs(this.buf, n, key.layer, key.tree, type, keyPair, word2, word3);
  }

  // Hashes the prefix and the first size payload bytes into out[0:n].
  sum(size, out, outOffset = 0) {
    const digest = keccak256(this.buf.subarray(0, PREFIX_SIZE + size));
    out.set(digest.subarray(0, n), outOffset);
  }

  // F: one n-byte value hashed, written to out (which may alias input).
  hash(input, inOffset, out, outOffset) {
    this.payload.set(input.subarray(inOffset, inOffset + n), 0);
    this.sum(n, out, outOffset);
  }

  node(left, leftOffset, right, rightOffset, out, outOffset) {
    this.payload.set(left.subarray(leftOffset, leftOffset + n), 0);
    this.payload.set(right.subarray(rightOffset, rightOffset + n), n);
    this.sum(2 * n, out, outOffset);
  }

  // Secret bytes SHAKE256(PK.seed || ADRSc || SK.seed) for the current address.
  secrets(seed, length) {
    return shake256
      .create({ dkLen: length })
      .update(this.buf.subarray(0, PREFIX_SIZE))
      .update(seed)
      .digest();
  }

  // Enc(K, M, c): the digits a one-time key signs for a counter, and whether
  // they form a codeword (sum to TARGET_SUM).
  encode(key, msg, counter, digits) {
    this.adrs(key, ADRS_ENCODING, key.leaf, 0, 0);
    this.payload.set(msg.subarray(0, n), 0);
    writeUint32(this.payload, n, counter);
    const d = keccak256(this.buf.subarray(0, PREFIX_SIZE + n + COUNTER_SIZE));
    let sum = 0;
    for (let i = 0; i < CHAINS; i++) {
      const digit = (d[i >> 1] >> (4 - 4 * (i % 2))) & 0x0f;
      digits[i] = digit;
      sum += digit;
    }
    return sum === TARGET_SUM;
  }

  // Walks chain i of a one-time key steps steps from start, in place.
  chain(key, i, start, steps, values, offset) {
    for (let mu = start; mu < start + steps; mu++) {
      this.adrs(key, ADRS_CHAIN, key.leaf, i, mu);
      this.hash(values, offset, values, offset);
    }
  }

  // Hashes 36 chain ends into the Merkle leaf of a one-time key.
  otsLeafHash(key, ends, out, outOffset) {
    this.payload.set(ends, 0);
    this.adrs(key, ADRS_WOTS_PK, key.leaf, 0, 0);
    this.sum(CHAINS * n, out, outOffset);
  }

  // Folds a path of siblings from a leaf to its tree's root, in place in node.
  climb(
    key,
    type,
    keyPair,
    leafIndex,
    height,
    treeIndex,
    node,
    path,
    pathOffset,
  ) {
    for (let z = 0; z < height; z++) {
      const siblingOffset = pathOffset + z * n;
      const parent = leafIndex >>> (z + 1);
      this.adrs(key, type, keyPair, z + 1, treeIndex(z + 1, parent));
      if (((leafIndex >>> z) & 1) === 0) {
        this.node(node, 0, path, siblingOffset, node, 0);
      } else {
        this.node(path, siblingOffset, node, 0, node, 0);
      }
    }
  }

  buildTree(key, type, keyPair, height, treeIndex, leaves) {
    const levels = [leaves];
    for (let z = 1; z <= height; z++) {
      const below = levels[z - 1];
      const level = new Uint8Array(below.length / 2);
      for (let j = 0; j < level.length / n; j++) {
        this.adrs(key, type, keyPair, z, treeIndex(z, j));
        this.node(below, 2 * j * n, below, (2 * j + 1) * n, level, j * n);
      }
      levels.push(level);
    }
    return new Tree(height, levels);
  }

  chainStarts(seed, key) {
    this.adrs(key, ADRS_WOTS_PRF, key.leaf, 0, 0);
    return this.secrets(seed, CHAINS * n);
  }

  otsPublicLeaf(seed, key, out, outOffset) {
    const ends = this.chainStarts(seed, key);
    for (let i = 0; i < CHAINS; i++) {
      this.chain(key, i, 0, CHAIN_STEPS, ends, i * n);
    }
    this.otsLeafHash(key, ends, out, outOffset);
  }

  // The Merkle subtree over the first 2^height one-time keys of key's tree.
  subtree(seed, key, height) {
    const leaves = new Uint8Array(n << height);
    const leafKey = { ...key };
    for (let e = 0; e < 2 ** height; e++) {
      leafKey.leaf = e;
      this.otsPublicLeaf(seed, leafKey, leaves, e * n);
    }
    return this.buildTree(
      { ...key, leaf: 0 },
      ADRS_TREE,
      0,
      height,
      plainIndex,
      leaves,
    );
  }

  hypertree(seed, layer, treeIdx) {
    return this.subtree(
      seed,
      { layer, tree: treeIdx, leaf: 0 },
      LAYER_HEIGHT[layer],
    );
  }
}

function plainIndex(_z, j) {
  return j;
}

function forsIndex(c) {
  return (z, j) => ((c << (FORS_HEIGHT - z)) | j) >>> 0;
}

// H_msg(R, PK, FRAME, M): the 16 FORS leaf indices and the 28-bit bottom leaf.
function messageDigest(randomizer, pk, msg) {
  const d = keccak256(
    concat(
      randomizer.subarray(0, n),
      pk.subarray(0, PUBLIC_KEY_SIZE),
      MESSAGE_FRAME,
      msg.subarray(0, MESSAGE_SIZE),
    ),
  );
  const leaves = new Array(FORS_TREES);
  for (let c = 0; c < FORS_TREES; c++) {
    const bit = c * FORS_HEIGHT;
    const word = (d[bit >> 3] << 8) | d[(bit >> 3) + 1];
    leaves[c] = (word >>> (16 - FORS_HEIGHT - (bit % 8))) & (FORS_LEAVES - 1);
  }
  const tree =
    ((d[MD_SIZE] << 16) | (d[MD_SIZE + 1] << 8) | d[MD_SIZE + 2]) &
    (2 ** TREE_INDEX_BITS - 1);
  const leaf = d[MD_SIZE + 3] & (2 ** LOWER_HEIGHT - 1);
  return { leaves, idx: tree * 2 ** LOWER_HEIGHT + leaf };
}

function checkLength(value, length, name) {
  if (!(value instanceof Uint8Array) || value.length !== length) {
    throw new Error(`leansphincs: ${name} must be ${length} bytes`);
  }
}

/**
 * Verifies a leanSPHINCS signature. Inputs of the wrong length are rejected.
 *
 * @param {Uint8Array} pk - The 36-byte public key.
 * @param {Uint8Array} msg - The 36-byte message.
 * @param {Uint8Array} signature - The 5646-byte signature.
 * @returns {boolean} Whether the signature is valid.
 */
export function verify(pk, msg, signature) {
  if (
    !(pk instanceof Uint8Array) ||
    !(msg instanceof Uint8Array) ||
    !(signature instanceof Uint8Array) ||
    pk.length !== PUBLIC_KEY_SIZE ||
    msg.length !== MESSAGE_SIZE ||
    signature.length !== SIGNATURE_SIZE
  ) {
    return false;
  }
  const h = new Hasher(pk);
  const { leaves, idx } = messageDigest(signature, pk, msg);
  const bottom = otsKeyOf(0, idx);
  const roots = new Uint8Array(FORS_TREES * n);

  for (let c = 0; c < FORS_TREES; c++) {
    const openingOffset = FORS_OFFSET + c * FORS_OPENING_SIZE;
    const node = new Uint8Array(n);
    h.adrs(
      bottom,
      ADRS_FORS_TREE,
      bottom.leaf,
      0,
      ((c << FORS_HEIGHT) | leaves[c]) >>> 0,
    );
    h.hash(signature, openingOffset, node, 0);
    h.climb(
      bottom,
      ADRS_FORS_TREE,
      bottom.leaf,
      leaves[c],
      FORS_HEIGHT,
      forsIndex(c),
      node,
      signature,
      openingOffset + n,
    );
    roots.set(node, c * n);
  }

  const signed = new Uint8Array(n);
  h.payload.set(roots, 0);
  h.adrs(bottom, ADRS_FORS_ROOTS, bottom.leaf, 0, 0);
  h.sum(FORS_TREES * n, signed, 0);

  let offset = HT_OFFSET;
  const digits = new Uint8Array(CHAINS);
  for (let layer = 0; layer < LAYERS; layer++) {
    const key = otsKeyOf(layer, idx);
    const height = LAYER_HEIGHT[layer];
    const sigOffset = offset;
    offset += COUNTER_SIZE + CHAINS * n + height * n;

    if (!h.encode(key, signed, readUint32(signature, sigOffset), digits)) {
      return false;
    }
    const ends = signature.slice(
      sigOffset + COUNTER_SIZE,
      sigOffset + COUNTER_SIZE + CHAINS * n,
    );
    for (let i = 0; i < CHAINS; i++) {
      h.chain(key, i, digits[i], CHAIN_STEPS - digits[i], ends, i * n);
    }
    h.otsLeafHash(key, ends, signed, 0);
    h.climb(
      key,
      ADRS_TREE,
      0,
      key.leaf,
      height,
      plainIndex,
      signed,
      signature,
      sigOffset + COUNTER_SIZE + CHAINS * n,
    );
  }

  for (let i = 0; i < n; i++) {
    if (signed[i] !== pk[n + i]) {
      return false;
    }
  }
  return true;
}

/**
 * A leanSPHINCS key pair. Creating one builds the kept top subtree (2^10
 * one-time keys), which dominates the cost; signing is then cheap.
 */
export class LeanSphincsKey {
  /**
   * Derives the key pair of a seed.
   *
   * @param {Uint8Array} seed - The 32-byte SK.seed, the whole secret key.
   */
  constructor(seed) {
    checkLength(seed, SEED_SIZE, 'seed');
    this._seed = Uint8Array.from(seed);

    // PK.seed || SK.prf = SHAKE256(KEYS_PREFIX || ADRSc(KEYS) || SK.seed).
    const keysPrefix = new Uint8Array(n);
    keysPrefix.set(SCHEME_TAG, 0);
    keysPrefix[n - 1] = KEPT_HEIGHT;
    const keysAdrs = new Uint8Array(ADRS_SIZE);
    writeAdrs(keysAdrs, 0, 0, 0, ADRS_KEYS, 0, 0, 0);
    const expanded = shake256
      .create({ dkLen: n + 32 })
      .update(keysPrefix)
      .update(keysAdrs)
      .update(this._seed)
      .digest();

    this._pk = new Uint8Array(PUBLIC_KEY_SIZE);
    this._pk.set(expanded.subarray(0, n), 0);
    this._skPrf = expanded.slice(n);

    const h = new Hasher(this._pk);
    const top = { layer: LAYERS - 1, tree: 0, leaf: 0 };
    this._top = h.subtree(this._seed, top, KEPT_HEIGHT);

    h.adrs(top, ADRS_SURROGATE, 0, 0, 0);
    this._surrogates = h.secrets(this._seed, SURROGATE_COUNT * n);

    const root = Uint8Array.from(this._top.root());
    for (let k = 0; k < SURROGATE_COUNT; k++) {
      h.adrs(top, ADRS_TREE, 0, KEPT_HEIGHT + 1 + k, 0);
      h.node(root, 0, this._surrogates, k * n, root, 0);
    }
    this._pk.set(root, n);
  }

  /**
   * The public key.
   *
   * @returns {Uint8Array} The 36-byte public key, PK.seed || PK.root.
   */
  get publicKey() {
    return Uint8Array.from(this._pk);
  }

  /**
   * Signs a 36-byte message. Signing is deterministic.
   *
   * @param {Uint8Array} msg - The 36-byte message.
   * @returns {Uint8Array} The 5646-byte signature.
   */
  sign(msg) {
    checkLength(msg, MESSAGE_SIZE, 'message');
    const sig = new Uint8Array(SIGNATURE_SIZE);
    const h = new Hasher(this._pk);

    // Initial randomizer PRF_msg(SK.prf, PK.seed, FRAME, M), then R, R+1, ...
    // until the digest's top leaf lands in the kept subtree.
    const r = keccak256(
      concat(this._skPrf, this._pk.subarray(0, n), MESSAGE_FRAME, msg),
    ).slice(0, n);
    let digest;
    let found = false;
    for (let attempts = 0; attempts < MAX_ATTEMPTS; attempts++) {
      digest = messageDigest(r, this._pk, msg);
      if (otsKeyOf(LAYERS - 1, digest.idx).leaf >>> KEPT_HEIGHT === 0) {
        found = true;
        break;
      }
      for (let i = n - 1; i >= 0; i--) {
        r[i] = (r[i] + 1) & 0xff;
        if (r[i] !== 0) {
          break;
        }
      }
    }
    if (!found) {
      throw new Error(
        'leansphincs: no randomizer lands in the kept top subtree',
      );
    }
    const { leaves, idx } = digest;
    sig.set(r, 0);

    const signed = new Uint8Array(n);
    this._signFors(h, idx, leaves, sig, signed);

    let offset = HT_OFFSET;
    for (let layer = 0; layer < LAYERS; layer++) {
      const key = otsKeyOf(layer, idx);
      const height = LAYER_HEIGHT[layer];
      const outOffset = offset;
      offset += COUNTER_SIZE + CHAINS * n + height * n;

      this._signLayer(h, key, signed, sig, outOffset);

      const pathOffset = outOffset + COUNTER_SIZE + CHAINS * n;
      if (layer < LAYERS - 1) {
        const built = h.hypertree(this._seed, layer, key.tree);
        built.path(key.leaf, sig, pathOffset);
        signed.set(built.root(), 0);
      } else {
        this._top.path(key.leaf, sig, pathOffset);
        sig.set(this._surrogates, pathOffset + KEPT_HEIGHT * n);
      }
    }
    return sig;
  }

  _signFors(h, idx, leaves, sig, pkOut) {
    const roots = new Uint8Array(FORS_TREES * n);
    const bottom = otsKeyOf(0, idx);
    for (let c = 0; c < FORS_TREES; c++) {
      const openingOffset = FORS_OFFSET + c * FORS_OPENING_SIZE;
      h.adrs(bottom, ADRS_FORS_PRF, bottom.leaf, 0, (c << FORS_HEIGHT) >>> 0);
      const treeSecrets = h.secrets(this._seed, FORS_LEAVES * n);
      sig.set(
        treeSecrets.subarray(leaves[c] * n, (leaves[c] + 1) * n),
        openingOffset,
      );
      const hashed = new Uint8Array(FORS_LEAVES * n);
      for (let s = 0; s < FORS_LEAVES; s++) {
        h.adrs(
          bottom,
          ADRS_FORS_TREE,
          bottom.leaf,
          0,
          ((c << FORS_HEIGHT) | s) >>> 0,
        );
        h.hash(treeSecrets, s * n, hashed, s * n);
      }
      const built = h.buildTree(
        bottom,
        ADRS_FORS_TREE,
        bottom.leaf,
        FORS_HEIGHT,
        forsIndex(c),
        hashed,
      );
      built.path(leaves[c], sig, openingOffset + n);
      roots.set(built.root(), c * n);
    }
    h.payload.set(roots, 0);
    h.adrs(bottom, ADRS_FORS_ROOTS, bottom.leaf, 0, 0);
    h.sum(FORS_TREES * n, pkOut, 0);
  }

  _signLayer(h, key, msg, sig, outOffset) {
    const digits = new Uint8Array(CHAINS);
    let counter = 0;
    for (; counter < MAX_ATTEMPTS; counter++) {
      if (h.encode(key, msg, counter, digits)) {
        break;
      }
    }
    if (counter === MAX_ATTEMPTS) {
      throw new Error('leansphincs: no counter gives a codeword');
    }
    writeUint32(sig, outOffset, counter);
    const values = h.chainStarts(this._seed, key);
    for (let i = 0; i < CHAINS; i++) {
      h.chain(key, i, 0, digits[i], values, i * n);
    }
    sig.set(values, outOffset + COUNTER_SIZE);
  }

  /**
   * Overwrites the secret material. The key cannot sign afterwards.
   */
  destroy() {
    this._seed.fill(0);
    this._skPrf.fill(0);
    this._surrogates.fill(0);
    this._top = null;
  }
}
