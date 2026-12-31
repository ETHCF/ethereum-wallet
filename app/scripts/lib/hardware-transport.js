import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common';
import { createTx } from '@ethereumjs/tx';
import {
  webHidIdentifier,
  webHidTransportFactory,
} from '@ledgerhq/device-transport-kit-web-hid';
import {
  LedgerDmkBridge,
  LedgerKeyring,
} from '@metamask/eth-ledger-bridge-keyring';
import {
  TrezorKeyring,
  TrezorConnectBridge,
} from '@metamask/eth-trezor-keyring';

import { HARDWARE_KEYRING_METHODS } from './enums';
import { KeystoneBridge } from './keystone-bridge';
import { KeystoneKeyring } from './keystone-keyring';

const LEDGER_VENDOR_ID = 0x2c97;
// How long to wait for the transport to list a device that WebHID reports.
const DEVICE_LIST_TIMEOUT_MS = 5000;

const NOT_AUTHORIZED_MESSAGE =
  'Connect and authorize your Ledger in Connect Hardware Wallet, then open its Ethereum app.';

/**
 * Resolves with the first non-empty list of devices the transport reports,
 * or rejects if none arrives in time. The list starts empty and is filled in
 * asynchronously from navigator.hid.getDevices().
 *
 * @param {object} dmk - The Device Management Kit.
 * @returns {Promise<object[]>} The discovered devices.
 */
function firstAvailableDevices(dmk) {
  return new Promise((resolve, reject) => {
    let subscription = null;
    let done = false;
    let timer = null;
    const finish = (settle, value) => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      subscription?.unsubscribe();
      settle(value);
    };
    timer = setTimeout(
      () => finish(reject, new Error(NOT_AUTHORIZED_MESSAGE)),
      DEVICE_LIST_TIMEOUT_MS,
    );
    subscription = dmk
      .listenToAvailableDevices({ transport: webHidIdentifier })
      .subscribe({
        next: (devices) => {
          if (devices.length) {
            finish(resolve, devices);
          }
        },
        error: (error) => finish(reject, error),
      });
    if (done) {
      subscription.unsubscribe();
    }
  });
}

// The Device Management Kit can also prompt for a device, which needs a user
// gesture. Open only a device already authorized by the wallet's Connect button.
export class LedgerWebHIDBridge extends LedgerDmkBridge {
  constructor() {
    super({ transportFactory: webHidTransportFactory });
  }

  async connect() {
    if (this.isDeviceConnected) {
      return;
    }
    const hid = window.navigator?.hid;
    if (!hid) {
      throw new Error(
        'Ledger requires a browser with WebHID support, such as Chrome, Edge, or Brave.',
      );
    }
    const authorized = await hid.getDevices();
    if (!authorized.some(({ vendorId }) => vendorId === LEDGER_VENDOR_ID)) {
      throw new Error(NOT_AUTHORIZED_MESSAGE);
    }
    const [device] = await firstAvailableDevices(this.dmk);
    await super.connect({ device });
  }
}

export function createHardwareRequestHandler({
  trezor = () => new TrezorKeyring({ bridge: new TrezorConnectBridge() }),
  ledger = () => new LedgerKeyring({ bridge: new LedgerWebHIDBridge() }),
  // Keystone requests are shown on this page, so it has to come to the front.
  showPage,
  keystone = () =>
    new KeystoneKeyring({ bridge: new KeystoneBridge({ showPage }) }),
} = {}) {
  const instances = new Map();
  const factories = new Map([
    ['Trezor Hardware', trezor],
    ['Ledger Hardware', ledger],
    ['Keystone Hardware', keystone],
  ]);
  const methods = new Set(HARDWARE_KEYRING_METHODS);

  return async function performRequest({
    id,
    keyringType,
    method,
    args,
    state,
    publicKey,
  }) {
    const factory = factories.get(keyringType);
    if (
      !factory ||
      !methods.has(method) ||
      !Array.isArray(args) ||
      typeof id !== 'string' ||
      !state ||
      !Array.isArray(state.accounts)
    ) {
      throw new Error('Invalid hardware wallet request');
    }
    if (
      method === 'signTransaction' &&
      (!args[1] || ![0, 1, 2].includes(Number(args[1].type || 0)))
    ) {
      throw new Error('Unsupported hardware transaction type');
    }
    if (
      method === 'signTransaction' &&
      keyringType === 'Trezor Hardware' &&
      Number(args[1].type) === 1
    ) {
      throw new Error(
        'Trezor Connect does not support EIP-2930 type 1 transactions',
      );
    }
    let keyring = instances.get(id);
    if (keyring && keyring.type !== keyringType) {
      throw new Error('Hardware wallet type does not match the session');
    }
    if (!keyring) {
      // A restarted background process restores a new keyring ID. Retire the
      // previous session before initializing the singleton SDK/USB connection.
      for (const [previousId, previous] of instances) {
        if (previous.type === keyringType) {
          await previous.destroy();
          instances.delete(previousId);
        }
      }
      keyring = factory();
      await keyring.init();
      instances.set(id, keyring);
    }
    if (method === 'forgetDevice') {
      keyring.forgetDevice();
      await keyring.destroy();
      instances.delete(id);
      return { result: undefined, state: { accounts: [] }, unlocked: false };
    }
    if (keyring.bridge.connect) {
      await keyring.bridge.connect();
    }
    // Pre-0.3 Ledger vaults lack accountDetails. Migrating their legacy paths
    // requires the device's public key; never migrate at vault unlock or drop
    // accounts just because the device is disconnected.
    if (
      keyringType === 'Ledger Hardware' &&
      state.accounts.length &&
      !state.accountDetails
    ) {
      const hdPath = state.legacyHdPath || state.hdPath || "m/44'/60'/0'";
      keyring.setHdPath(hdPath);
      if (hdPath !== "m/44'/60'/0'/0/0") {
        await keyring.unlock();
      }
      await keyring.deserialize({ ...state, hdPath });
      keyring.setHdPath(state.hdPath || hdPath);
    } else {
      if (state.hdPath) {
        keyring.setHdPath(state.hdPath);
      }
      await keyring.deserialize(state);
    }
    // This tab, and the keyring in it, is closed after each signature. Restore
    // the public key exported earlier in this unlocked session, so that Trezor
    // Connect does not ask the user to export it again for every transaction.
    if (
      keyringType === 'Trezor Hardware' &&
      !keyring.isUnlocked() &&
      publicKey?.hdPath === keyring.hdPath &&
      /^[0-9a-f]{66}$/u.test(publicKey.publicKey) &&
      /^[0-9a-f]{64}$/u.test(publicKey.chainCode)
    ) {
      keyring.hdk.publicKey = Buffer.from(publicKey.publicKey, 'hex');
      keyring.hdk.chainCode = Buffer.from(publicKey.chainCode, 'hex');
    }
    const accounts = await keyring.getAccounts();
    if (
      state.accounts.some(
        (account) =>
          !accounts.some(
            (restored) => restored.toLowerCase() === account.toLowerCase(),
          ),
      )
    ) {
      throw new Error(
        'Unable to restore hardware account paths. Reconnect the original device.',
      );
    }
    if (state.page !== undefined) {
      keyring.page = state.page;
    }
    if (state.unlockedAccount !== undefined) {
      keyring.setAccountToUnlock(Number(state.unlockedAccount));
    }
    let callArgs = args;
    if (method === 'signTransaction') {
      // The type was checked when the request arrived.
      const params = args[1];
      const type = Number(params.type || 0);
      const tx = createTx(
        { ...params, type },
        {
          common: createCustomCommon(
            { chainId: Number(params.chainId) },
            Mainnet,
            { hardfork: Hardfork.London },
          ),
        },
      );
      callArgs = [args[0], tx];
    }
    let result = await keyring[method](...callArgs);
    if (method === 'signTransaction') {
      result = Buffer.from(result.serialize()).toString('hex');
    }
    return {
      result,
      state: {
        ...(await keyring.serialize()),
        page: keyring.page,
        unlockedAccount: keyring.unlockedAccount,
      },
      unlocked: keyring.isUnlocked(),
      publicKey:
        keyringType === 'Trezor Hardware' && keyring.isUnlocked()
          ? {
              hdPath: keyring.hdPath,
              publicKey: Buffer.from(keyring.hdk.publicKey).toString('hex'),
              chainCode: Buffer.from(keyring.hdk.chainCode).toString('hex'),
            }
          : undefined,
    };
  };
}
