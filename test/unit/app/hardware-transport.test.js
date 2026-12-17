import { RLP as rlp } from '@ethereumjs/rlp';
import { bytesToHex, toChecksumAddress } from '@ethereumjs/util';
import { hdkey } from '@ethereumjs/wallet';
import {
  LedgerDmkBridge,
  LedgerKeyring,
} from '@metamask/eth-ledger-bridge-keyring';
import * as sigUtil from '@metamask/eth-sig-util';
import { TrezorKeyring } from '@metamask/eth-trezor-keyring';
import { strict as assert } from 'assert';
import sinon from 'sinon';

import { createRemoteKeyring } from '../../../app/scripts/lib/hardware-keyrings';
import {
  createHardwareRequestHandler,
  LedgerWebHIDBridge,
} from '../../../app/scripts/lib/hardware-transport';
import KeyringController from '../../../app/scripts/lib/modern-keyring-controller';
import {
  createTransaction,
  decodeTransaction,
} from '../../../app/scripts/lib/transaction-codec';

const root = hdkey.EthereumHDKey.fromMasterSeed(Buffer.alloc(32, 1));
const ledgerPath = "m/44'/60'/0'";
const trezorPath = "m/44'/60'/0'/0";

function publicKey(path) {
  const node = root.derivePath(path.startsWith('m/') ? path : `m/${path}`);
  return {
    publicKey: Buffer.from(node._hdkey.publicKey).toString('hex'),
    chainCode: Buffer.from(node._hdkey.chainCode).toString('hex'),
    address: node.getWallet().getAddressString(),
  };
}

// Simulates the device: signs what the keyring sent and returns v, r and s.
function signTransaction(path, data) {
  let unsigned;
  if (typeof data !== 'string') {
    unsigned = createTransaction(data, Number(data.chainId || 1337));
  } else if (['01', '02'].includes(data.slice(0, 2))) {
    unsigned = decodeTransaction(data, 1337);
  } else {
    // Ledger sends the legacy EIP-155 signing payload: the fields, then chain ID, 0, 0.
    const [nonce, gasPrice, gasLimit, to, value, txData, chainId] = rlp
      .decode(Buffer.from(data, 'hex'))
      .map((field) => bytesToHex(field));
    unsigned = createTransaction(
      { nonce, gasPrice, gasLimit, to, value, data: txData },
      Number(chainId),
    );
  }
  const signed = unsigned.sign(
    Buffer.from(root.derivePath(path).getWallet().getPrivateKey()),
  );
  const v = signed.v.toString(16);
  return {
    v: v.padStart(v.length + (v.length % 2), '0'),
    r: signed.r.toString(16).padStart(64, '0'),
    s: signed.s.toString(16).padStart(64, '0'),
  };
}

function signMessage(path, data, typed = false) {
  const key = Buffer.from(root.derivePath(path).getWallet().getPrivateKey());
  return typed
    ? sigUtil.signTypedData({
        privateKey: key,
        data,
        version: sigUtil.SignTypedDataVersion.V4,
      })
    : sigUtil.personalSign({ privateKey: key, data });
}

function ledgerSignature(signature) {
  return {
    r: signature.slice(2, 66),
    s: signature.slice(66, 130),
    v: parseInt(signature.slice(130), 16),
  };
}

function setupHardware(kind, opts = {}) {
  const isLedger = kind === 'ledger';
  const bridge = {
    init: sinon.stub().resolves(),
    destroy: sinon.stub().resolves(),
    dispose: sinon.stub().resolves(),
    getPublicKey: sinon.stub().callsFake(async ({ path, hdPath }) => {
      const payload = publicKey(path || hdPath);
      return isLedger ? payload : { success: true, payload };
    }),
    deviceSignMessage: sinon
      .stub()
      .callsFake(async ({ hdPath, message }) =>
        ledgerSignature(signMessage(hdPath, `0x${message}`)),
      ),
    deviceSignTypedData: sinon
      .stub()
      .callsFake(async ({ hdPath, message }) =>
        ledgerSignature(signMessage(hdPath, message, true)),
      ),
    ethereumSignMessage: sinon.stub().callsFake(async ({ path, message }) => ({
      success: true,
      payload: {
        address: toChecksumAddress(publicKey(path).address),
        signature: signMessage(path, `0x${message}`).slice(2),
      },
    })),
    ethereumSignTypedData: sinon.stub().callsFake(async ({ path, data }) => ({
      success: true,
      payload: {
        address: toChecksumAddress(publicKey(path).address),
        signature: signMessage(path, data, true),
      },
    })),
    deviceSignTransaction: sinon
      .stub()
      .callsFake(async ({ hdPath, tx }) => signTransaction(hdPath, tx)),
    ethereumSignTransaction: sinon
      .stub()
      .callsFake(async ({ path, transaction }) => ({
        success: true,
        payload: signTransaction(path, transaction),
      })),
  };
  const Keyring = isLedger ? LedgerKeyring : TrezorKeyring;
  const handler = createHardwareRequestHandler({
    [kind]: () => new Keyring({ bridge }),
  });
  const Remote = createRemoteKeyring(Keyring.type, (request) =>
    handler(JSON.parse(JSON.stringify(request))),
  );
  return { keyring: new Remote(opts), bridge, handler };
}

describe('Hardware wallets', function () {
  describe('Current hardware keyring compatibility', function () {
    for (const kind of ['trezor', 'ledger']) {
      describe(kind, function () {
        const hdPath = kind === 'ledger' ? ledgerPath : trezorPath;

        it('pages accounts, retains multiple imported accounts, and restores their public state', async function () {
          const { keyring, bridge } = setupHardware(kind, { hdPath });
          const firstPage = await keyring.getFirstPage();
          const secondPage = await keyring.getNextPage();
          assert.equal(firstPage[0].index, 0);
          assert.equal(secondPage[0].index, 5);
          keyring.setAccountToUnlock(0);
          await keyring.addAccounts(1);
          keyring.setAccountToUnlock(6);
          await keyring.addAccounts(1);
          const accounts = await keyring.getAccounts();
          assert.equal(accounts.length, 2);
          assert.equal(
            accounts[0].toLowerCase(),
            publicKey(`${hdPath}/0`).address,
          );
          assert.equal(
            accounts[1].toLowerCase(),
            publicKey(`${hdPath}/6`).address,
          );
          const restored = setupHardware(kind, await keyring.serialize());
          assert.deepEqual(await restored.keyring.getAccounts(), accounts);
          assert.equal(restored.bridge.init.callCount, 0);
          assert.equal(bridge.init.callCount, 1);
        });

        it('signs a legacy transaction on a custom chain through the real keyring', async function () {
          const { keyring } = setupHardware(kind, { hdPath });
          await keyring.getFirstPage();
          keyring.setAccountToUnlock(2);
          const [account] = await keyring.addAccounts(1);
          const tx = createTransaction(
            {
              nonce: '0x01',
              gasPrice: '0x04a817c800',
              gasLimit: '0x5208',
              to: `0x${'2'.repeat(40)}`,
              value: '0x01',
            },
            1337,
          );
          const signed = await keyring.signTransaction(account, tx);
          assert.equal(signed.type, 0);
          assert.equal(Number(signed.common.chainId()), 1337);
          assert.equal(signed.verifySignature(), true);
          assert.equal(
            signed.getSenderAddress().toString(),
            account.toLowerCase(),
          );
          assert.deepEqual(signed.raw().slice(0, 6), tx.raw().slice(0, 6));
        });

        for (const type of kind === 'ledger' ? ['0x1', '0x2'] : ['0x2']) {
          it(`signs ${type} with access lists through the real hardware keyring`, async function () {
            const { keyring } = setupHardware(kind, { hdPath });
            await keyring.getFirstPage();
            keyring.setAccountToUnlock(0);
            const [account] = await keyring.addAccounts(1);
            const accessList = [
              {
                address: `0x${'2'.repeat(40)}`,
                storageKeys: [`0x${'3'.repeat(64)}`],
              },
            ];
            const tx = createTransaction(
              {
                type,
                nonce: '0x1',
                gas: '0x186a0',
                to: account,
                value: '0x0',
                accessList,
                ...(type === '0x1'
                  ? { gasPrice: '0x64' }
                  : { maxFeePerGas: '0xc8', maxPriorityFeePerGas: '0x2' }),
              },
              1337,
            );
            const signed = await keyring.signTransaction(account, tx);
            assert.equal(signed.verifySignature(), true);
            assert.equal(
              signed.getSenderAddress().toString(),
              account.toLowerCase(),
            );
            assert.deepEqual(signed.toJSON().accessList, accessList);
            assert.equal(signed.common.chainId().toString(), '1337');
            assert.equal(
              tx.isSigned(),
              false,
              'immutable signing returns a new transaction',
            );
          });
        }

        it('signs personal messages and EIP-712 V4 data across transport restarts', async function () {
          const { keyring } = setupHardware(kind, { hdPath });
          await keyring.getFirstPage();
          keyring.setAccountToUnlock(1);
          const [address] = await keyring.addAccounts(1);
          const message = '0x68656c6c6f';
          const personal = await keyring.signPersonalMessage(address, message);
          assert.equal(
            sigUtil.recoverPersonalSignature({
              data: message,
              signature: personal,
            }),
            address.toLowerCase(),
          );
          const data = {
            types: {
              EIP712Domain: [{ name: 'chainId', type: 'uint256' }],
              Greeting: [{ name: 'text', type: 'string' }],
            },
            primaryType: 'Greeting',
            domain: { chainId: 1337 },
            message: { text: 'hello' },
          };
          // Closing hardware.html discards its SDK instances. The next signing
          // operation must work with only the returned, serialized public state.
          const restored = setupHardware(kind, await keyring.serialize());
          const typed = await restored.keyring.signTypedData(address, data, {
            version: 'V4',
          });
          assert.equal(
            sigUtil.recoverTypedSignature({
              data,
              signature: typed,
              version: sigUtil.SignTypedDataVersion.V4,
            }),
            address.toLowerCase(),
          );
        });

        it('replaces a previous transport session after background restoration', async function () {
          const { keyring, bridge, handler } = setupHardware(kind, { hdPath });
          await keyring.getFirstPage();
          keyring.setAccountToUnlock(1);
          await keyring.addAccounts(1);
          const Restored = createRemoteKeyring(keyring.type, handler);
          const restored = new Restored(await keyring.serialize());
          await restored.getFirstPage();
          assert.equal(bridge.init.callCount, 2);
          assert.equal(
            (kind === 'ledger' ? bridge.destroy : bridge.dispose).callCount,
            1,
          );
          assert.deepEqual(
            await restored.getAccounts(),
            await keyring.getAccounts(),
          );
        });

        it('forgets the device and destroys its transport', async function () {
          const { keyring, bridge } = setupHardware(kind, { hdPath });
          await keyring.getFirstPage();
          await keyring.forgetDevice();
          assert.deepEqual(await keyring.getAccounts(), []);
          assert.equal(keyring.isUnlocked(), false);
          assert.equal(
            (kind === 'ledger' ? bridge.destroy : bridge.dispose).callCount,
            1,
          );
        });
      });
    }

    it('migrates old Ledger Live accountIndexes without losing the account path', async function () {
      const address = toChecksumAddress(publicKey("m/44'/60'/7'/0/0").address);
      const { keyring } = setupHardware('ledger', {
        hdPath: "m/44'/60'/0'/0/0",
        accounts: [address],
        accountIndexes: { [address]: 7 },
      });
      assert.deepEqual(await keyring.getAccounts(), [address]);
      await keyring.getFirstPage();
      assert.deepEqual((await keyring.serialize()).accountDetails[address], {
        bip44: true,
        hdPath: "m/44'/60'/7'/0/0",
      });
    });

    it('defers old Ledger legacy-path migration until device use, preserving a changed discovery path', async function () {
      const address = toChecksumAddress(publicKey(`${ledgerPath}/3`).address);
      const { keyring, bridge } = setupHardware('ledger', {
        hdPath: ledgerPath,
        accounts: [address],
      });
      assert.deepEqual(await keyring.getAccounts(), [address]);
      assert.equal(bridge.getPublicKey.callCount, 0);
      keyring.setHdPath("m/44'/60'/0'/0/0");
      await keyring.getFirstPage();
      assert.deepEqual((await keyring.serialize()).accountDetails[address], {
        bip44: false,
        hdPath: `${ledgerPath}/3`,
      });
      assert.deepEqual(await keyring.getAccounts(), [address]);
    });

    it('preserves Ledger Live paths when discovery switches to the legacy path', async function () {
      const address = toChecksumAddress(publicKey("m/44'/60'/7'/0/0").address);
      const { keyring } = setupHardware('ledger', {
        hdPath: "m/44'/60'/0'/0/0",
        accounts: [address],
        accountIndexes: { [address]: 7 },
      });
      keyring.setHdPath(ledgerPath);
      await keyring.getFirstPage();
      assert.equal(
        (await keyring.serialize()).accountDetails[address].hdPath,
        "m/44'/60'/7'/0/0",
      );
      assert.deepEqual(await keyring.getAccounts(), [address]);
    });

    it('retains public accounts when a legacy Ledger vault lacks migration information', async function () {
      const address = toChecksumAddress(publicKey("m/44'/60'/7'/0/0").address);
      const { keyring } = setupHardware('ledger', {
        hdPath: "m/44'/60'/0'/0/0",
        accounts: [address],
      });
      await assert.rejects(
        keyring.getFirstPage(),
        /Unable to restore hardware account paths/u,
      );
      assert.deepEqual(await keyring.getAccounts(), [address]);
    });

    it('rejects unsupported operations before creating a device connection', async function () {
      const { handler, bridge } = setupHardware('trezor');
      await assert.rejects(
        handler({
          id: 'test',
          keyringType: 'Trezor Hardware',
          method: 'deserialize',
          args: [],
          state: { accounts: [] },
        }),
        /Invalid hardware wallet request/u,
      );
      assert.equal(bridge.init.callCount, 0);
    });

    it('propagates device rejection without replaying the signing request', async function () {
      const { keyring, bridge } = setupHardware('ledger', {
        hdPath: ledgerPath,
      });
      await keyring.getFirstPage();
      keyring.setAccountToUnlock(0);
      const [address] = await keyring.addAccounts(1);
      bridge.deviceSignTransaction.rejects(new Error('User rejected'));
      const tx = createTransaction({ gasLimit: '0x5208' }, 1);
      await assert.rejects(keyring.signTransaction(address, tx));
      assert.equal(bridge.deviceSignTransaction.callCount, 1);
      assert.deepEqual(await keyring.getAccounts(), [address]);
      await keyring.getFirstPage();
    });

    it('asks a Trezor to export its public key once per unlocked session', async function () {
      const { keyring, bridge } = setupHardware('trezor', {
        hdPath: trezorPath,
      });
      await keyring.getFirstPage();
      keyring.setAccountToUnlock(0);
      const [address] = await keyring.addAccounts(1);
      assert.equal(bridge.getPublicKey.callCount, 1);

      // Each signature closes hardware.html, discarding its keyring.
      const nextTab = () =>
        createHardwareRequestHandler({
          trezor: () => new TrezorKeyring({ bridge }),
        });
      let handler = nextTab();
      const Remote = createRemoteKeyring(TrezorKeyring.type, (request) =>
        handler(JSON.parse(JSON.stringify(request))),
      );
      const session = new Remote(await keyring.serialize());
      session.publicKey = keyring.publicKey;
      for (const nonce of ['0x1', '0x2']) {
        handler = nextTab();
        const signed = await session.signTransaction(
          address,
          createTransaction({ nonce, gasLimit: '0x5208' }, 1),
        );
        assert.equal(
          signed.getSenderAddress().toString(),
          address.toLowerCase(),
        );
      }
      assert.equal(bridge.getPublicKey.callCount, 1);
      assert.equal(bridge.ethereumSignTransaction.callCount, 2);

      // The key is never written to the vault, so a new unlock asks again.
      const serialized = await session.serialize();
      assert.equal(
        JSON.stringify(serialized).includes(session.publicKey.publicKey),
        false,
      );
      handler = nextTab();
      const unlocked = new Remote(serialized);
      await unlocked.signTransaction(
        address,
        createTransaction({ nonce: '0x3', gasLimit: '0x5208' }, 1),
      );
      assert.equal(bridge.getPublicKey.callCount, 2);
    });
  });

  describe('Ledger connection over WebHID', function () {
    const ledgerDevice = { vendorId: 0x2c97, productId: 0x4011 };
    const discovered = { id: 'ledger-1', transport: 'WEB-HID' };
    // jsdom's navigator, which the bridge reads as window.navigator; not Node's.
    // eslint-disable-next-line n/no-unsupported-features/node-builtins
    const { navigator } = window;

    function setNavigatorHid(hid) {
      Object.defineProperty(navigator, 'hid', {
        configurable: true,
        value: hid,
      });
    }

    afterEach(function () {
      delete navigator.hid;
      sinon.restore();
    });

    it('rejects when the browser has no WebHID', async function () {
      setNavigatorHid(undefined);
      await assert.rejects(new LedgerWebHIDBridge().connect(), {
        message: /requires a browser with WebHID support/u,
      });
    });

    it('never prompts and rejects when no Ledger was authorized', async function () {
      const requestDevice = sinon.stub().resolves([]);
      setNavigatorHid({
        getDevices: sinon.stub().resolves([{ vendorId: 0x1234 }]),
        requestDevice,
      });
      const connect = sinon.stub(LedgerDmkBridge.prototype, 'connect');
      await assert.rejects(new LedgerWebHIDBridge().connect(), {
        message: /Connect and authorize your Ledger/u,
      });
      assert.equal(requestDevice.callCount, 0);
      assert.equal(connect.callCount, 0);
    });

    it('connects to the authorized device once the transport lists it', async function () {
      setNavigatorHid({ getDevices: sinon.stub().resolves([ledgerDevice]) });
      const bridge = new LedgerWebHIDBridge();
      // Like the transport's device list, it starts empty.
      const observer = {};
      const unsubscribe = sinon.spy();
      const listen = sinon
        .stub(bridge.dmk, 'listenToAvailableDevices')
        .returns({
          subscribe: (handlers) => {
            Object.assign(observer, handlers);
            handlers.next([]);
            return { unsubscribe };
          },
        });
      const connect = sinon
        .stub(LedgerDmkBridge.prototype, 'connect')
        .resolves('session');
      const connecting = bridge.connect();
      await new Promise((resolve) => setTimeout(resolve, 0));
      observer.next([discovered]);
      await connecting;
      assert.deepEqual(listen.firstCall.args, [{ transport: 'WEB-HID' }]);
      assert.deepEqual(connect.firstCall.args, [{ device: discovered }]);
      assert.equal(unsubscribe.callCount, 1);
    });

    it('does not reconnect a connected device', async function () {
      sinon
        .stub(LedgerDmkBridge.prototype, 'isDeviceConnected')
        .get(() => true);
      const connect = sinon.stub(LedgerDmkBridge.prototype, 'connect');
      setNavigatorHid(undefined);
      await new LedgerWebHIDBridge().connect();
      assert.equal(connect.callCount, 0);
    });
  });

  describe('Hardware accounts through the keyring controller', function () {
    it('adds another account from the same device after the vault is locked and unlocked', async function () {
      const Remote = setupHardware('trezor', { hdPath: trezorPath }).keyring
        .constructor;
      const controller = new KeyringController({ keyringTypes: [Remote] });
      await controller.createNewVaultAndRestore(
        'password',
        'debris dizzy just program just float decrease vacant alarm reduce speak stadium',
      );
      const added = await controller.addNewKeyring(Remote.type);
      await added.getFirstPage();
      added.setAccountToUnlock(3);
      await controller.addNewAccount(added);

      await controller.setLocked();
      await controller.submitPassword('password');
      const [restored] = controller.getKeyringsByType(Remote.type);
      await restored.getFirstPage();
      restored.setAccountToUnlock(0);
      await controller.addNewAccount(restored);

      assert.deepEqual(
        await restored.getAccounts(),
        [3, 0].map((index) =>
          toChecksumAddress(publicKey(`${trezorPath}/${index}`).address),
        ),
      );
      assert.equal((await controller.getAccounts()).length, 3);
    });
  });
});
