import { RLP } from '@ethereumjs/rlp';
import {
  bytesToHex,
  ecrecover,
  privateToAddress,
  publicToAddress,
} from '@ethereumjs/util';
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';
import { strict as assert } from 'assert';

import KeyringController from '../../../app/scripts/lib/modern-keyring-controller';
import {
  HBKD_VERSION,
  LEAN_SPHINCS_KEY_TYPE,
  leanSphincsSeedFromMnemonic,
  leanSphincsSeedFromPrivateKey,
} from '../../../app/scripts/lib/pq/hbkd';
import {
  LeanSphincsKey,
  verify,
} from '../../../app/scripts/lib/pq/leansphincs';

const MNEMONIC = 'test test test test test test test test test test test junk';
const PASSWORD = 'a password for tests';
const IMPORTED = Buffer.alloc(32, 7);
const IMPORTED_ADDRESS = bytesToHex(privateToAddress(IMPORTED));
const MIGRATOR = '0x948a60f5f34cdfb18ffb009103bfb512c13b52c1';

const hex = (bytes) => `0x${Buffer.from(bytes).toString('hex')}`;

describe('Post-quantum keys in the keyring controller', function () {
  this.timeout(120000);

  let controller;
  let hdAccounts;

  beforeEach(async function () {
    controller = new KeyringController({});
    await controller.createNewVaultAndRestore(PASSWORD, MNEMONIC);
    const [hd] = controller.getKeyringsByType('HD Key Tree');
    await controller.addNewAccount(hd);
    hdAccounts = await hd.getAccounts();
  });

  it('derives an HD account’s key from the recovery phrase at the account’s index', async function () {
    const pq = await controller.getPostQuantumKey(hdAccounts[1]);
    const expected = new LeanSphincsKey(
      leanSphincsSeedFromMnemonic(MNEMONIC, 1).seed,
    );
    assert.equal(hex(pq.key.publicKey), hex(expected.publicKey));
    assert.equal(pq.keyHash, hex(keccak256(expected.publicKey)));
    assert.equal(
      pq.fingerprint,
      leanSphincsSeedFromMnemonic(MNEMONIC, 1).fingerprint,
    );
    assert.deepEqual(pq.hbkd, {
      version: HBKD_VERSION,
      keyType: LEAN_SPHINCS_KEY_TYPE,
      source: 'mnemonic',
      account: 1,
    });
    // It signs.
    const message = new Uint8Array(36).fill(1);
    assert.ok(verify(pq.key.publicKey, message, pq.key.sign(message)));
  });

  it('gives each account its own key, and the same key every time', async function () {
    const [first, second] = await Promise.all(
      hdAccounts.map((address) => controller.getPostQuantumKey(address)),
    );
    assert.notEqual(first.keyHash, second.keyHash);
    assert.equal(
      await controller.getPostQuantumKey(
        hdAccounts[0].toUpperCase().replace('0X', '0x'),
      ),
      first,
    );
  });

  it('only permits imported keys for recovery, including on a cache hit', async function () {
    await controller.addNewKeyring('Simple Key Pair', [
      IMPORTED.toString('hex'),
    ]);
    await assert.rejects(
      controller.getPostQuantumKey(IMPORTED_ADDRESS),
      /recovery phrase/u,
    );
    const pq = await controller.getPostQuantumKey(IMPORTED_ADDRESS, {
      allowImported: true,
    });
    await assert.rejects(
      controller.getPostQuantumKey(IMPORTED_ADDRESS),
      /recovery phrase/u,
    );
    await assert.rejects(
      controller.signEip7702Authorization(IMPORTED_ADDRESS, {
        chainId: 1,
        address: MIGRATOR,
        nonce: 1,
      }),
      /recovery phrase/u,
    );
    const expected = new LeanSphincsKey(
      leanSphincsSeedFromPrivateKey(new Uint8Array(IMPORTED)).seed,
    );
    assert.equal(hex(pq.key.publicKey), hex(expected.publicKey));
    assert.equal(pq.hbkd.source, 'private-key');
    assert.equal(pq.hbkd.account, 0);
  });

  it('destroys the signing key on account removal', async function () {
    await controller.addNewKeyring('Simple Key Pair', [
      IMPORTED.toString('hex'),
    ]);
    const pq = await controller.getPostQuantumKey(IMPORTED_ADDRESS, {
      allowImported: true,
    });
    await controller.removeAccount(IMPORTED_ADDRESS);
    assert.throws(() => pq.key.sign(new Uint8Array(36)));
    await assert.rejects(
      controller.getPostQuantumKey(IMPORTED_ADDRESS, { allowImported: true }),
    );
  });

  it('destroys cached keys when replacing an unlocked vault', async function () {
    const pq = await controller.getPostQuantumKey(hdAccounts[0]);
    await controller.createNewVaultAndRestore(PASSWORD, MNEMONIC);
    assert.throws(() => pq.key.sign(new Uint8Array(36)));
  });

  it('rejects and destroys a derivation finishing after removal', async function () {
    await controller.addNewKeyring('Simple Key Pair', [
      IMPORTED.toString('hex'),
    ]);
    let finish;
    let destroyed = false;
    const started = new Promise((resolve) => {
      controller._derivePostQuantumKey = () =>
        new Promise((resolveKey) => {
          finish = resolveKey;
          resolve();
        });
    });
    const pending = controller.getPostQuantumKey(IMPORTED_ADDRESS, {
      allowImported: true,
    });
    await started;
    await controller.removeAccount(IMPORTED_ADDRESS);
    finish({
      key: {
        destroy: () => {
          destroyed = true;
        },
      },
    });
    await assert.rejects(pending, /changed/u);
    assert.equal(destroyed, true);
  });

  it('refuses accounts whose keys it does not hold', async function () {
    const address = '0x1234567890123456789012345678901234567890';
    controller.keyrings.push({
      type: 'Ledger Hardware',
      getAccounts: async () => [address],
    });
    await assert.rejects(
      controller.getPostQuantumKey(address),
      /accounts whose keys this wallet holds/u,
    );
    await assert.rejects(
      controller.signEip7702Authorization(address, {
        chainId: 1,
        address: MIGRATOR,
        nonce: 0,
      }),
      /recovery phrase/u,
    );
  });

  it('forgets keys when the wallet locks', async function () {
    const pq = await controller.getPostQuantumKey(hdAccounts[0]);
    await controller.setLocked();
    // Destroyed asynchronously, once the cached promise settles.
    await new Promise((resolve) => setImmediate(resolve));
    assert.throws(() => pq.key.sign(new Uint8Array(36)));
    await assert.rejects(controller.getPostQuantumKey(hdAccounts[0]));
  });

  it('signs EIP-7702 authorizations that recover to the account', async function () {
    for (const nonce of [0, 1, 300]) {
      const signed = await controller.signEip7702Authorization(hdAccounts[0], {
        chainId: 0x2a0f1895,
        address: MIGRATOR,
        nonce,
      });
      assert.equal(signed.chainId, '0x2a0f1895');
      assert.equal(signed.address, MIGRATOR);
      assert.equal(signed.nonce, `0x${nonce.toString(16)}`);
      assert.ok(['0x0', '0x1'].includes(signed.yParity));
      // Quantities without leading zeros.
      assert.doesNotMatch(signed.r, /^0x0/u);
      assert.doesNotMatch(signed.s, /^0x0/u);

      // keccak256(0x05 || rlp([chain_id, address, nonce])), per EIP-7702.
      const digest = keccak256(
        Buffer.concat([
          Buffer.from([0x05]),
          RLP.encode([0x2a0f1895, MIGRATOR, nonce]),
        ]),
      );
      const publicKey = ecrecover(
        digest,
        BigInt(signed.yParity) + 27n,
        Buffer.from(signed.r.slice(2).padStart(64, '0'), 'hex'),
        Buffer.from(signed.s.slice(2).padStart(64, '0'), 'hex'),
      );
      assert.equal(
        bytesToHex(publicToAddress(publicKey)),
        hdAccounts[0].toLowerCase(),
      );
    }
  });
});
