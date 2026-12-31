import { RLP as rlp } from '@ethereumjs/rlp';
import { bytesToHex, toChecksumAddress } from '@ethereumjs/util';
import { hdkey } from '@ethereumjs/wallet';
import {
  CryptoAccount,
  CryptoCoinInfo,
  CryptoHDKey,
  CryptoKeypath,
  CryptoMultiAccounts,
  CryptoOutput,
  PathComponent,
  QRHardwareCall,
} from '@keystonehq/bc-ur-registry';
import {
  DataType,
  ETHSignature,
  EthSignRequest,
} from '@keystonehq/bc-ur-registry-eth';
import * as sigUtil from '@metamask/eth-sig-util';
import { strict as assert } from 'assert';
import fs from 'fs';
import path from 'path';
import sinon from 'sinon';

import { createRemoteKeyring } from '../../../app/scripts/lib/hardware-keyrings';
import { createHardwareRequestHandler } from '../../../app/scripts/lib/hardware-transport';
import { KeystoneBridge } from '../../../app/scripts/lib/keystone-bridge';
import { KeystoneKeyring } from '../../../app/scripts/lib/keystone-keyring';
import {
  createURSequence,
  encodeUR,
  URReader,
} from '../../../app/scripts/lib/keystone-ur';
import { requestOverUsb } from '../../../app/scripts/lib/keystone-usb';
import {
  createTransaction,
  decodeTransaction,
} from '../../../app/scripts/lib/transaction-codec';

const TYPE = 'Keystone Hardware';
const FINGERPRINT = Buffer.from('12345678', 'hex');
const root = hdkey.EthereumHDKey.fromMasterSeed(Buffer.alloc(32, 1));
const wallet = (derivation) => root.derivePath(derivation).getWallet();
const addressAt = (derivation) =>
  toChecksumAddress(wallet(derivation).getAddressString());

const toMessage = (item) => {
  const { type, cbor } = item.toUR();
  return { type, cbor: Buffer.from(cbor).toString('hex') };
};

function keypath(derivation, fingerprint) {
  return new CryptoKeypath(
    derivation.split('/').map((part) =>
      part === '*'
        ? new PathComponent({ hardened: false })
        : new PathComponent({
            index: parseInt(part, 10),
            hardened: part.endsWith("'"),
          }),
    ),
    fingerprint,
  );
}

function hdKey(origin, children) {
  const node = root.derivePath(`m/${origin}`)._hdkey;
  return new CryptoHDKey({
    isMaster: false,
    isPrivateKey: false,
    key: Buffer.from(node.publicKey),
    chainCode: Buffer.from(node.chainCode),
    useInfo: new CryptoCoinInfo(60, 0),
    origin: keypath(origin, FINGERPRINT),
    children: children && keypath(children),
    parentFingerprint: FINGERPRINT,
    name: 'Keystone',
  });
}

const standardPairing = () => toMessage(hdKey("44'/60'/0'", '0/*'));
const ledgerLivePairing = (count) =>
  toMessage(
    new CryptoAccount(
      FINGERPRINT,
      Array.from(
        { length: count },
        (_, i) => new CryptoOutput([], hdKey(`44'/60'/${i}'/0/0`)),
      ),
    ),
  );

// Signs a request as the device does: from the message alone.
function signOnDevice({ type, cbor }, requestId) {
  assert.equal(type, 'eth-sign-request');
  const request = EthSignRequest.fromCBOR(Buffer.from(cbor, 'hex'));
  assert.deepEqual(request.getSourceFingerprint(), FINGERPRINT);
  const privateKey = Buffer.from(
    wallet(`m/${request.getDerivationPath()}`).getPrivateKey(),
  );
  const data = request.getSignData();
  let signature;
  switch (request.getDataType()) {
    case DataType.personalMessage:
      signature = sigUtil.personalSign({ privateKey, data });
      break;
    case DataType.typedData:
      signature = sigUtil.signTypedData({
        privateKey,
        data: JSON.parse(data.toString('utf8')),
        version: 'V4',
      });
      break;
    default: {
      const chainId = request.getChainId();
      let tx;
      if (request.getDataType() === DataType.typedTransaction) {
        tx = decodeTransaction(data.toString('hex'), chainId);
      } else {
        // The legacy signing payload: the fields, then chain ID, 0, 0.
        const [nonce, gasPrice, gasLimit, to, value, txData, id] = rlp
          .decode(data)
          .map((field) => bytesToHex(field));
        assert.equal(Number(id), chainId);
        tx = createTransaction(
          { nonce, gasPrice, gasLimit, to, value, data: txData },
          chainId,
        );
      }
      const { r, s, v } = tx.sign(privateKey);
      const v16 = v.toString(16);
      signature = [
        r.toString(16).padStart(64, '0'),
        s.toString(16).padStart(64, '0'),
        v16.padStart(v16.length + (v16.length % 2), '0'),
      ].join('');
    }
  }
  return toMessage(
    new ETHSignature(
      Buffer.from(signature.replace(/^0x/u, ''), 'hex'),
      requestId || request.getRequestId(),
    ),
  );
}

function createKeystone({ pairing = standardPairing, state = {} } = {}) {
  const requestScan = sinon.spy(async ({ request }) =>
    request ? signOnDevice(request.payload) : pairing(),
  );
  // A new handler per request, as when the tab closes in between.
  const createTab = () =>
    createHardwareRequestHandler({
      keystone: () => new KeystoneKeyring({ bridge: { requestScan } }),
    });
  const session = { tab: createTab() };
  const Remote = createRemoteKeyring(TYPE, async (request) =>
    JSON.parse(
      JSON.stringify(await session.tab(JSON.parse(JSON.stringify(request)))),
    ),
  );
  return {
    keyring: new Remote(state),
    requestScan,
    reopenTab: () => {
      session.tab = createTab();
    },
    Remote,
  };
}

async function importAccount(keyring, index = 0) {
  await keyring.getFirstPage();
  keyring.setAccountToUnlock(index);
  const [address] = await keyring.addAccounts(1);
  return address;
}

describe('Keystone', function () {
  describe('keyring', function () {
    it('pairs once and lists the standard accounts', async function () {
      const { keyring, requestScan, reopenTab } = createKeystone();
      const first = await keyring.getFirstPage();
      assert.deepEqual(
        first,
        [0, 1, 2, 3, 4].map((index) => ({
          address: addressAt(`m/44'/60'/0'/0/${index}`),
          index,
        })),
      );
      await keyring.getNextPage();
      reopenTab();
      const third = await keyring.getNextPage();
      assert.equal(third[0].index, 10);
      assert.equal(third[0].address, addressAt("m/44'/60'/0'/0/10"));
      assert.equal((await keyring.getPreviousPage())[0].index, 5);
      assert.equal(requestScan.callCount, 1);
      assert.equal(keyring.isUnlocked(), true);
    });

    it('lists a fixed set of Ledger Live accounts up to its end', async function () {
      const { keyring } = createKeystone({
        pairing: () => ledgerLivePairing(7),
      });
      assert.equal((await keyring.getFirstPage()).length, 5);
      assert.deepEqual(
        (await keyring.getNextPage()).map(({ index }) => index),
        [5, 6],
      );
      assert.deepEqual(await keyring.getNextPage(), []);
      keyring.setAccountToUnlock(6);
      const [address] = await keyring.addAccounts(1);
      assert.equal(address, addressAt("m/44'/60'/6'/0/0"));
      const message = '0x68656c6c6f';
      assert.equal(
        sigUtil.recoverPersonalSignature({
          data: message,
          signature: await keyring.signPersonalMessage(address, message),
        }),
        address.toLowerCase(),
      );
    });

    it('lists fewer accounts than fit a page', async function () {
      const { keyring } = createKeystone({
        pairing: () => ledgerLivePairing(2),
      });
      assert.equal((await keyring.getFirstPage()).length, 2);
    });

    it('keeps the paired path when requests overlap or a path is selected', async function () {
      const { keyring } = createKeystone();
      keyring.setHdPath("m/44'/60'/1'");
      const [, page] = await Promise.all([
        keyring.getFirstPage(),
        keyring.getNextPage(),
      ]);
      assert.equal(page[0].address, addressAt("m/44'/60'/0'/0/5"));
      keyring.setHdPath("m/44'/60'/1'");
      assert.equal((await keyring.serialize()).hdPath, "m/44'/60'/0'");
    });

    it('signs after the wallet is unlocked again, without pairing', async function () {
      const { keyring, Remote, requestScan, reopenTab } = createKeystone();
      const address = await importAccount(keyring, 6);
      const restored = new Remote(await keyring.serialize());
      reopenTab();
      assert.deepEqual(await restored.getAccounts(), [address]);
      const message = '0x68656c6c6f';
      const signature = await restored.signPersonalMessage(address, message);
      assert.equal(
        sigUtil.recoverPersonalSignature({ data: message, signature }),
        address.toLowerCase(),
      );
      assert.deepEqual(
        requestScan.args.map(([{ type }]) => type),
        ['pair', 'sign'],
      );
    });

    for (const [name, fields] of [
      ['legacy', { gasPrice: '0x04a817c800' }],
      ['type 1', { type: '0x1', gasPrice: '0x64' }],
      [
        'type 2',
        { type: '0x2', maxFeePerGas: '0xc8', maxPriorityFeePerGas: '0x2' },
      ],
    ]) {
      for (const chainId of [1, 1337]) {
        it(`signs a ${name} transaction on chain ${chainId}`, async function () {
          const { keyring } = createKeystone();
          const address = await importAccount(keyring);
          const tx = createTransaction(
            {
              nonce: '0x1',
              gasLimit: '0x186a0',
              to: `0x${'2'.repeat(40)}`,
              value: '0x1',
              data: '0x1234',
              ...fields,
            },
            chainId,
          );
          const signed = await keyring.signTransaction(address, tx);
          assert.equal(signed.type, tx.type);
          assert.equal(signed.verifySignature(), true);
          assert.equal(
            signed.getSenderAddress().toString(),
            address.toLowerCase(),
          );
          assert.deepEqual(
            Buffer.from(signed.getHashedMessageToSign()),
            Buffer.from(tx.getHashedMessageToSign()),
          );
        });
      }
    }

    it('signs typed data V4 and refuses other versions before showing them', async function () {
      const { keyring, requestScan } = createKeystone();
      const address = await importAccount(keyring);
      const data = {
        types: {
          EIP712Domain: [{ name: 'chainId', type: 'uint256' }],
          Greeting: [{ name: 'text', type: 'string' }],
        },
        primaryType: 'Greeting',
        domain: { chainId: 1337 },
        message: { text: 'hello' },
      };
      const signature = await keyring.signTypedData(address, data, {
        version: 'V4',
      });
      assert.equal(
        sigUtil.recoverTypedSignature({ data, signature, version: 'V4' }),
        address.toLowerCase(),
      );
      const { callCount } = requestScan;
      await assert.rejects(
        keyring.signTypedData(address, data, { version: 'V3' }),
        /only version 4/u,
      );
      assert.equal(requestScan.callCount, callCount);
    });

    it('forgets the device, so the next connection pairs again', async function () {
      const { keyring, requestScan } = createKeystone();
      await importAccount(keyring);
      await keyring.forgetDevice();
      assert.deepEqual(await keyring.serialize(), { accounts: [] });
      await keyring.getFirstPage();
      assert.equal(requestScan.callCount, 2);
    });
  });

  describe('messages', function () {
    const long = { type: 'eth-sign-request', cbor: 'ab'.repeat(3000) };

    it('splits a long message over QR codes and restores it', function () {
      const nextPart = createURSequence(long);
      const reader = new URReader();
      let read;
      let parts = 0;
      while (!read && parts < 100) {
        const part = nextPart();
        assert.match(part, /^[0-9A-Z:/-]+$/u);
        read = reader.read(part);
        parts += 1;
      }
      assert.ok(parts > 1);
      assert.deepEqual(read, long);
    });

    it('starts over when the device shows another message', function () {
      const reader = new URReader();
      reader.read(createURSequence(long)());
      const other = { type: 'eth-signature', cbor: 'cd'.repeat(20) };
      assert.deepEqual(reader.read(encodeUR(other)), other);
      assert.throws(() => reader.read('https://example.com'));
    });
  });

  describe('USB', function () {
    const answerKeyCall = (derivation) => async (message) => {
      assert.equal(message.type, 'qr-hardware-call');
      const call = QRHardwareCall.fromCBOR(Buffer.from(message.cbor, 'hex'));
      const [schema] = call.getParams().getSchemas();
      assert.equal(schema.getKeypath().getPath(), "44'/60'/0'");
      return toMessage(
        new CryptoMultiAccounts(FINGERPRINT, [hdKey(derivation)], 'Keystone'),
      );
    };

    it('pairs to the same accounts as the QR code', async function () {
      const pairing = await requestOverUsb(
        { type: 'pair' },
        answerKeyCall("44'/60'/0'"),
      );
      const { keyring } = createKeystone({ pairing: () => pairing });
      const address = await importAccount(keyring, 3);
      assert.equal(address, addressAt("m/44'/60'/0'/0/3"));
      assert.ok(await keyring.signPersonalMessage(address, '0x01'));
    });

    it('refuses a key for another path', async function () {
      await assert.rejects(
        requestOverUsb({ type: 'pair' }, answerKeyCall("44'/60'/1'")),
        /different key/u,
      );
    });
  });

  describe('request page', function () {
    let bridge, scan, usb, showPage, container;
    const element = (name) => document.getElementById(`keystone-${name}`);
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    const show = (message) => {
      const nextPart = createURSequence(message);
      for (let i = 0; i < 50 && !element('request').hidden; i++) {
        const [{ onText, signal }] = scan.lastCall.args;
        if (signal.aborted) {
          return;
        }
        onText(nextPart());
      }
    };
    const signRequest = () => {
      const requestId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      const payload = toMessage(
        EthSignRequest.constructETHRequest(
          Buffer.from('hello'),
          DataType.personalMessage,
          "m/44'/60'/0'/0/0",
          FINGERPRINT.toString('hex'),
          requestId,
        ),
      );
      return { type: 'sign', request: { requestId, payload } };
    };

    beforeEach(function () {
      const html = fs.readFileSync(
        path.join(__dirname, '../../../app/hardware.html'),
        'utf8',
      );
      container = document.createElement('div');
      container.innerHTML = html.match(/<body>([\s\S]*?)<script/u)[1];
      document.body.appendChild(container);
      // jsdom draws nothing.
      sinon.stub(window.HTMLCanvasElement.prototype, 'getContext').returns({
        fillRect: () => undefined,
      });
      scan = sinon.stub().resolves();
      usb = sinon.stub();
      showPage = sinon.stub().resolves();
      bridge = new KeystoneBridge({
        scan,
        usb,
        showPage,
        usbSupported: () => true,
      });
    });

    afterEach(function () {
      bridge.cancel();
      container.remove();
      sinon.restore();
    });

    it('comes to the front, reads the pairing code and frees the camera', async function () {
      const pending = bridge.requestScan({ type: 'pair' });
      assert.equal(showPage.callCount, 1);
      assert.equal(element('request').hidden, false);
      assert.equal(element('code').hidden, true);
      assert.equal(scan.callCount, 0, 'the camera waits for a click');
      element('scan').click();
      show(standardPairing());
      assert.deepEqual(await pending, standardPairing());
      assert.equal(scan.firstCall.args[0].signal.aborted, true);
      assert.equal(element('request').hidden, true);
    });

    it('keeps scanning after a code that is not the answer', async function () {
      const request = signRequest();
      const pending = bridge.requestScan(request);
      assert.equal(element('code').hidden, false);
      element('scan').click();
      scan.lastCall.args[0].onText('https://example.com');
      assert.match(element('status').textContent, /not a Keystone/u);
      show(standardPairing());
      assert.match(element('status').textContent, /not a signature/u);
      show(signOnDevice(request.request.payload, Buffer.alloc(16, 7)));
      assert.match(element('status').textContent, /another request/u);
      const answer = signOnDevice(request.request.payload);
      show(answer);
      assert.deepEqual(await pending, answer);
    });

    it('refuses keys that are not for Ethereum', async function () {
      const pending = bridge.requestScan({ type: 'pair' });
      element('scan').click();
      const bitcoin = hdKey("84'/0'/0'");
      for (const item of [
        bitcoin,
        new CryptoAccount(FINGERPRINT, [new CryptoOutput([], bitcoin)]),
        // One Ethereum key does not vouch for the others.
        new CryptoAccount(FINGERPRINT, [
          new CryptoOutput([], hdKey("44'/60'/0'/0/0")),
          new CryptoOutput([], bitcoin),
        ]),
      ]) {
        element('status').textContent = '';
        show(toMessage(item));
        assert.match(element('status').textContent, /not for Ethereum/u);
      }
      show(ledgerLivePairing(2));
      assert.deepEqual(await pending, ledgerLivePairing(2));
    });

    it('goes back from the camera to the request code', async function () {
      const request = signRequest();
      const pending = bridge.requestScan(request);
      assert.equal(element('show-code').hidden, true);
      element('scan').click();
      assert.equal(element('code').hidden, true);
      assert.equal(element('show-code').hidden, false);
      element('show-code').click();
      assert.equal(scan.firstCall.args[0].signal.aborted, true);
      assert.equal(element('code').hidden, false);
      assert.equal(element('video').hidden, true);
      assert.equal(element('scan').hidden, false);
      assert.equal(element('show-code').hidden, true);
      element('scan').click();
      const answer = signOnDevice(request.request.payload);
      show(answer);
      assert.deepEqual(await pending, answer);
    });

    it('keeps explaining a wrong animated code for a while', async function () {
      const clock = sinon.useFakeTimers({ toFake: ['Date'] });
      const pending = bridge.requestScan({ type: 'pair' });
      element('scan').click();
      const [{ onText }] = scan.lastCall.args;
      const nextPart = createURSequence({
        type: 'crypto-multi-accounts',
        cbor: 'ab'.repeat(3000),
      });
      for (let i = 0; i < 100; i++) {
        onText(nextPart());
        if (/not a wallet/u.test(element('status').textContent)) {
          break;
        }
      }
      onText(nextPart());
      assert.match(element('status').textContent, /not a wallet/u);
      clock.tick(4000);
      onText(nextPart());
      assert.match(element('status').textContent, /Reading the code/u);
      element('cancel').click();
      await assert.rejects(pending, /cancelled/u);
    });

    it('allows a retry after a camera or USB failure', async function () {
      const pending = bridge.requestScan({ type: 'pair' });
      scan.rejects(new Error('No camera was found.'));
      element('scan').click();
      await flush();
      assert.equal(element('status').textContent, 'No camera was found.');
      assert.equal(element('scan').hidden, false);
      usb.onFirstCall().rejects(new Error('Device is locked'));
      usb.onSecondCall().resolves(standardPairing());
      element('usb').click();
      await flush();
      assert.equal(element('status').textContent, 'Device is locked');
      element('usb').click();
      assert.deepEqual(await pending, standardPairing());
    });

    it('rejects when cancelled, then accepts another request', async function () {
      const pending = bridge.requestScan({ type: 'pair' });
      await assert.rejects(bridge.requestScan({ type: 'pair' }), /Finish/u);
      element('cancel').click();
      await assert.rejects(pending, /cancelled/u);
      const next = bridge.requestScan({ type: 'pair' });
      element('cancel').click();
      await assert.rejects(next, /cancelled/u);
    });
  });
});
