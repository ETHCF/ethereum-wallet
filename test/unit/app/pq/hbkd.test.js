import assert from 'assert';

import {
  EVM_CHAIN_LABEL,
  LEAN_SPHINCS_KEY_TYPE,
  bip39Seed,
  fingerprint,
  leanSphincsSeedFromMnemonic,
  leanSphincsSeedFromPrivateKey,
  rootFromSeed,
  statelessSeed,
  statelessSeedInfo,
  subRoot,
} from '../../../../app/scripts/lib/pq/hbkd';

const hex = (bytes) => Buffer.from(bytes).toString('hex');

// The test vectors of ERC-8499 (draft of 2026-11-13).
const MNEMONIC = `${'abandon '.repeat(23)}art`;
const VECTORS = {
  seed: '408b285c123836004f4b8842c89324c1f01382450c0d439af345ba7fc49acf705489c6fc77dbd4e3dc1dd8cc6bc9f043db8ada1e243c4a0eafb290d399480840',
  seedTrezor:
    'bda85446c68413707090a52022edd26a1c9462295029f2e60cd7c4f2bbd3097170af7a4d73245cafa9c3cca8d561a7c3de6f5d4a10be8ed2a5e608d68f92fcc8',
  root: '31a48aa502c800ed2e98d6ea19e8121861876ac755601b53f3772c4c910cc292e8f1650268f6df3f7b7f030536b6b4e55a13b0d673b24e7e6a8fdecb9c5854ed',
  evmSubRoot:
    '99961f5f5b52040fab6346b0411fb55c222625c16216dc0af03972f65f8aa31ce058d927ede2ce15a4551a95fcc43bd8faa33d9e081aaa9c0ae26ce05381b3da',
  stateless: 'c20922e8913e3aa901dc7a1519ca4be49160aa36f61f0b7e9c3c68a16df60163',
  slhDsaSha2128s:
    'ef0596a8151fd590cff7aacbe0075785a108c2aaa0d7f569afae00e984de14034c89425b5d1703b7dd6a4a3390776927',
  randomRoot:
    '719bbea6f6e3bec595afff3dccc8558972a4aa4893a654ce6b793616eab6f3d5c18887c81e3a4009c5488c1070b86a65e6bb32279473b8d8a21548e8d02fc07a',
};

describe('ERC-8499 hash-based key derivation', function () {
  const seed = bip39Seed(MNEMONIC);
  const root = rootFromSeed(seed);
  const evm = subRoot(root, EVM_CHAIN_LABEL);

  it('computes the BIP-39 seed, with and without a passphrase', function () {
    assert.equal(hex(seed), VECTORS.seed);
    assert.equal(hex(bip39Seed(MNEMONIC, 'TREZOR')), VECTORS.seedTrezor);
  });

  it('extracts the root', function () {
    assert.equal(hex(root), VECTORS.root);
  });

  it('expands the slip44:60 sub-root', function () {
    assert.equal(hex(evm), VECTORS.evmSubRoot);
  });

  it('encodes info bytes as the ERC lays them out', function () {
    assert.equal(
      hex(statelessSeedInfo(0, 32, 'example.org/stateless/v1')),
      `0100000000002018${hex(Buffer.from('example.org/stateless/v1'))}`,
    );
  });

  it('derives stateless seeds', function () {
    assert.equal(
      hex(statelessSeed(evm, 0, 32, 'example.org/stateless/v1')),
      VECTORS.stateless,
    );
    assert.equal(
      hex(statelessSeed(evm, 0, 48, 'SLH-DSA-SHA2-128s')),
      VECTORS.slhDsaSha2128s,
    );
  });

  it('computes fingerprints of sub-roots', function () {
    assert.equal(fingerprint(evm), 'aa1ad82d');
    assert.equal(fingerprint(subRoot(root, 'slip44:0')), '6192716e');
  });

  it('extracts a root from random input keying material', function () {
    const ikm = Uint8Array.from({ length: 32 }, (_, i) => 0x20 + i);
    assert.equal(hex(rootFromSeed(ikm)), VECTORS.randomRoot);
  });

  it('rejects invalid inputs', function () {
    assert.throws(() => rootFromSeed(new Uint8Array(31)), /at least 32/u);
    assert.throws(() => subRoot(root, 'slip44:060'), /chain label/u);
    assert.throws(() => subRoot(root, `slip44:${2 ** 31}`), /chain label/u);
    assert.throws(() => subRoot(root, 'nolabel'), /contain "\/"/u);
    assert.throws(() => subRoot(root, 'has space/x'), /printable/u);
    assert.throws(() => subRoot(root.subarray(1), 'slip44:60'), /64 bytes/u);
    assert.throws(() => statelessSeedInfo(-1, 32, 'a/b'), /account/u);
    assert.throws(() => statelessSeedInfo(2 ** 32, 32, 'a/b'), /account/u);
    assert.throws(() => statelessSeedInfo(0, 31, 'a/b'), /length/u);
    assert.throws(() => statelessSeedInfo(0, 16321, 'a/b'), /length/u);
    assert.throws(() => statelessSeedInfo(0, 32, ''), /1 to 255/u);
    assert.throws(() => bip39Seed('Abandon art'), /lowercase/u);
    assert.throws(() => bip39Seed('abandon  art'), /single spaces/u);
  });

  describe('leanSPHINCS keys', function () {
    it('names the key type after the scheme parameters', function () {
      assert.equal(
        LEAN_SPHINCS_KEY_TYPE,
        'eip-8141/leanSPHINCS:n18:h5.5.18:k16a10w16v36T340',
      );
    });

    it('derives a 32-byte seed per HD account under slip44:60', function () {
      const first = leanSphincsSeedFromMnemonic(MNEMONIC, 0);
      const second = leanSphincsSeedFromMnemonic(MNEMONIC, 1);
      assert.equal(first.seed.length, 32);
      assert.equal(first.fingerprint, 'aa1ad82d');
      assert.equal(
        hex(first.seed),
        hex(statelessSeed(evm, 0, 32, LEAN_SPHINCS_KEY_TYPE)),
      );
      assert.notEqual(hex(first.seed), hex(second.seed));
      assert.equal(
        hex(leanSphincsSeedFromMnemonic(MNEMONIC, 1).seed),
        hex(second.seed),
      );
    });

    it('derives an imported key from its private key as a random root', function () {
      const privateKey = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
      const derived = leanSphincsSeedFromPrivateKey(privateKey);
      const chain = subRoot(rootFromSeed(privateKey), EVM_CHAIN_LABEL);
      assert.equal(
        hex(derived.seed),
        hex(statelessSeed(chain, 0, 32, LEAN_SPHINCS_KEY_TYPE)),
      );
      assert.equal(derived.fingerprint, fingerprint(chain));
      assert.throws(
        () => leanSphincsSeedFromPrivateKey(new Uint8Array(31)),
        /32 bytes/u,
      );
    });
  });
});
