import {
  CryptoCoinInfo,
  CryptoHDKey,
  CryptoKeypath,
  CryptoMultiAccounts,
  Curve,
  DerivationAlgorithm,
  KeyDerivation,
  KeyDerivationSchema,
  PathComponent,
  QRHardwareCall,
  QRHardwareCallType,
  QRHardwareCallVersion,
} from '@keystonehq/bc-ur-registry';
import { Actions } from '@keystonehq/hw-transport-usb';
import { TransportWebUSB } from '@keystonehq/hw-transport-webusb';

import { encodeUR, URReader } from './keystone-ur';

// How long the user has to review a request on the device.
const REVIEW_TIMEOUT_MS = 100000;

const ETHEREUM_COIN_TYPE = 60;

const accountPath = () =>
  [44, ETHEREUM_COIN_TYPE, 0].map(
    (index) => new PathComponent({ index, hardened: true }),
  );

const toMessage = (item) => {
  const { type, cbor } = item.toUR();
  return { type, cbor: Buffer.from(cbor).toString('hex') };
};

/**
 * Sends a message to a Keystone and waits for its answer. Prompts for a device
 * if none is authorized yet, so it must be called from a click.
 *
 * @param {object} message - The message, as for encodeUR.
 * @returns {Promise<object>} The answer.
 */
async function exchange(message) {
  if (!(await TransportWebUSB.getKeystoneDevices()).length) {
    try {
      await TransportWebUSB.requestPermission();
    } catch (error) {
      // The user closed the browser's list, or it was empty.
      if (error?.name === 'NotFoundError') {
        throw new Error(
          'No Keystone was selected. Plug it in, unlock it, then try again and choose it.',
        );
      }
      throw error;
    }
  }
  const transport = await TransportWebUSB.connect({
    timeout: REVIEW_TIMEOUT_MS,
  });
  const response = await transport.send(
    Actions.CMD_RESOLVE_UR,
    encodeUR(message),
  );
  const answer =
    typeof response?.payload === 'string' &&
    new URReader().read(response.payload);
  if (!answer) {
    throw new Error('The Keystone sent an incomplete response.');
  }
  return answer;
}

/**
 * Asks for the public key of the standard Ethereum account path, and gives it
 * the form of the pairing QR code.
 *
 * @param {Function} send - Exchanges a message with the device.
 * @returns {Promise<object>} The crypto-hdkey message.
 */
async function readAccountKey(send) {
  const call = new QRHardwareCall(
    QRHardwareCallType.KeyDerivation,
    new KeyDerivation([
      new KeyDerivationSchema(
        new CryptoKeypath(accountPath()),
        Curve.secp256k1,
        DerivationAlgorithm.slip10,
        'ETH',
      ),
    ]),
    'ECF Wallet',
    QRHardwareCallVersion.V1,
  );
  const answer = await send(toMessage(call));
  if (answer.type !== 'crypto-multi-accounts') {
    throw new Error('The Keystone did not share its public key.');
  }
  const accounts = CryptoMultiAccounts.fromCBOR(
    Buffer.from(answer.cbor, 'hex'),
  );
  const [key] = accounts.getKeys();
  const fingerprint = accounts.getMasterFingerprint();
  if (
    !key?.getChainCode() ||
    key.getOrigin()?.getPath() !== `44'/${ETHEREUM_COIN_TYPE}'/0'`
  ) {
    throw new Error('The Keystone shared a different key than requested.');
  }
  return toMessage(
    new CryptoHDKey({
      isMaster: false,
      isPrivateKey: false,
      key: key.getKey(),
      chainCode: key.getChainCode(),
      useInfo: new CryptoCoinInfo(ETHEREUM_COIN_TYPE, 0),
      origin: new CryptoKeypath(accountPath(), fingerprint),
      children: new CryptoKeypath([
        new PathComponent({ index: 0, hardened: false }),
        new PathComponent({ hardened: false }),
      ]),
      parentFingerprint: key.getParentFingerprint() || fingerprint,
      name: 'Keystone',
      note: 'account.standard',
    }),
  );
}

/**
 * Whether this browser can reach a Keystone over USB.
 *
 * @returns {boolean} False in Firefox, which has no WebUSB.
 */
export function isUsbSupported() {
  return Boolean(window.navigator.usb);
}

/**
 * Performs a request of the Keystone keyring over USB.
 *
 * @param {object} scanRequest - The keyring's scan request.
 * @param {Function} [send] - Exchanges a message with the device.
 * @returns {Promise<object>} The device's answer, as its QR code would hold it.
 */
export async function requestOverUsb(scanRequest, send = exchange) {
  const { request } = scanRequest;
  return request ? send(request.payload) : readAccountKey(send);
}
