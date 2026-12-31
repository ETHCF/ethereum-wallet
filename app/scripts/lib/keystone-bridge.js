import {
  CryptoAccount,
  CryptoHDKey,
  ETHSignature,
} from '@keystonehq/bc-ur-registry-eth';
import { QrScanRequestType } from '@metamask/eth-qr-keyring';
import qrCode from 'qrcode-generator';

import { createURSequence, URReader } from './keystone-ur';
import { isUsbSupported, requestOverUsb } from './keystone-usb';
import { scanQrCodes } from './qr-camera';

const FRAME_INTERVAL_MS = 100;
// How long to explain a wrong code before showing progress again. The camera
// reads the next frame of an animated code almost at once.
const REJECTION_MS = 4000;
const ETHEREUM_PATH = /^44'\/60'(?:\/|$)/u;
const QR_MODULE_PIXELS = 4;
// The blank border the QR code standard requires, in modules.
const QR_MARGIN = 4;

const TEXT = {
  [QrScanRequestType.PAIR]: {
    title: 'Connect your Keystone',
    instructions:
      'On your Keystone, open Connect Software Wallet, choose a wallet that supports Ethereum, such as Rabby or MetaMask, and show its QR code to your camera. You can also connect the device with a USB cable.',
    scan: 'Scan QR code',
  },
  [QrScanRequestType.SIGN]: {
    title: 'Sign with your Keystone',
    instructions:
      'Scan this code with your Keystone. Check the request on its screen and approve it there, then scan the signature it shows.',
    scan: 'Scan signature',
  },
};

function drawQrCode(canvas, text) {
  const code = qrCode(0, 'L');
  code.addData(text, 'Alphanumeric');
  code.make();
  const modules = code.getModuleCount();
  const size = (modules + 2 * QR_MARGIN) * QR_MODULE_PIXELS;
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  context.fillStyle = '#000';
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (code.isDark(row, column)) {
        context.fillRect(
          (column + QR_MARGIN) * QR_MODULE_PIXELS,
          (row + QR_MARGIN) * QR_MODULE_PIXELS,
          QR_MODULE_PIXELS,
          QR_MODULE_PIXELS,
        );
      }
    }
  }
}

/**
 * Whether a pairing code shares only Ethereum keys. Any other key also gives
 * valid addresses, but the device may refuse to sign for them.
 *
 * @param {object} answer - The device's crypto-hdkey or crypto-account.
 * @returns {boolean} Whether every key is on an Ethereum path.
 */
function sharesEthereumKeys(answer) {
  const data = Buffer.from(answer.cbor, 'hex');
  const keys =
    answer.type === 'crypto-hdkey'
      ? [CryptoHDKey.fromCBOR(data)]
      : CryptoAccount.fromCBOR(data)
          .getOutputDescriptors()
          .map((descriptor) => descriptor.getHDKey())
          .filter(Boolean);
  return (
    keys.length > 0 &&
    keys.every((key) => ETHEREUM_PATH.test(key.getOrigin()?.getPath() ?? ''))
  );
}

/**
 * Why an answer does not belong to a request. The keyring checks signatures
 * again; checking here lets the user scan the right code instead.
 *
 * @param {object} scanRequest - The keyring's scan request.
 * @param {object} answer - The device's message.
 * @returns {string | undefined} What is wrong, if anything.
 */
function findMismatch(scanRequest, answer) {
  const { type, request } = scanRequest;
  if (type === QrScanRequestType.PAIR) {
    if (!['crypto-hdkey', 'crypto-account'].includes(answer.type)) {
      return 'This is not a wallet connection code. Open Connect Software Wallet on your Keystone and scan the code it shows.';
    }
    return sharesEthereumKeys(answer)
      ? undefined
      : 'This code is not for Ethereum accounts. On your Keystone, choose a wallet that supports Ethereum, such as Rabby or MetaMask.';
  }
  if (answer.type !== 'eth-signature') {
    return 'This code is not a signature. Approve the request on your Keystone and scan the code it shows.';
  }
  const id = ETHSignature.fromCBOR(
    Buffer.from(answer.cbor, 'hex'),
  ).getRequestId();
  return id?.toString('hex') === request.requestId.replaceAll('-', '')
    ? undefined
    : 'This signature is for another request. Scan the code shown here with your Keystone first.';
}

/**
 * Carries the Keystone keyring's requests to the device and back, using the
 * controls in hardware.html.
 */
export class KeystoneBridge {
  #cancel = null;

  /**
   * Creates the bridge.
   *
   * @param {object} [options] - Options, replaced in tests.
   * @param {Function} [options.showPage] - Brings this page to the front.
   * @param {Function} [options.scan] - Reads QR codes from the camera.
   * @param {Function} [options.usb] - Performs a request over USB.
   * @param {Function} [options.usbSupported] - Whether USB can be used.
   */
  constructor({
    showPage = async () => undefined,
    scan = scanQrCodes,
    usb = requestOverUsb,
    usbSupported = isUsbSupported,
  } = {}) {
    this._showPage = showPage;
    this._scan = scan;
    this._usb = usb;
    this._usbSupported = usbSupported;
  }

  /**
   * Cancels the request being shown, if any.
   */
  cancel() {
    this.#cancel?.();
  }

  /**
   * Shows a request until the device answers it or the user cancels.
   *
   * @param {object} request - The keyring's scan request.
   * @returns {Promise<object>} The device's answer: its UR type and hex CBOR.
   */
  async requestScan(request) {
    if (this.#cancel) {
      throw new Error('Finish the current Keystone request first.');
    }
    const page = new AbortController();
    try {
      return await new Promise((resolve, reject) => {
        this.#cancel = () =>
          reject(new Error('The Keystone request was cancelled.'));
        this.#show(request, { resolve, signal: page.signal });
        // The request can still be completed from a page the user opens.
        this._showPage().catch(() => undefined);
      });
    } finally {
      this.#cancel = null;
      page.abort();
    }
  }

  #show(request, { resolve, signal }) {
    const find = (name) => document.getElementById(`keystone-${name}`);
    const text = TEXT[request.type];
    const elements = Object.fromEntries(
      ['code', 'video', 'status', 'scan', 'show-code', 'usb', 'cancel'].map(
        (name) => [name, find(name)],
      ),
    );
    const { code, video, status, scan, usb, cancel } = elements;
    const showCode = elements['show-code'];
    find('title').textContent = text.title;
    find('instructions').textContent = text.instructions;
    scan.textContent = text.scan;
    status.textContent = '';
    code.hidden = !request.request;
    video.hidden = true;
    scan.hidden = false;
    scan.disabled = false;
    showCode.hidden = true;
    usb.hidden = !this._usbSupported();
    usb.disabled = false;
    document.getElementById('connection').hidden = true;
    find('request').hidden = false;

    // Aborted when the user switches between the camera and USB.
    let attempt = new AbortController();
    signal.addEventListener('abort', () => {
      attempt.abort();
      for (const button of [scan, showCode, usb, cancel]) {
        button.onclick = null;
      }
      find('request').hidden = true;
      document.getElementById('connection').hidden = false;
    });
    const startAttempt = () => {
      attempt.abort();
      attempt = new AbortController();
      status.textContent = '';
      return attempt.signal;
    };
    const accept = (answer) => {
      const mismatch = findMismatch(request, answer);
      if (mismatch) {
        status.textContent = mismatch;
        return false;
      }
      resolve(answer);
      return true;
    };

    const resetScan = () => {
      scan.hidden = false;
      code.hidden = !request.request;
      video.hidden = true;
      showCode.hidden = true;
    };
    const startScan = async () => {
      const current = startAttempt();
      const reader = new URReader();
      let rejectionUntil = 0;
      scan.hidden = true;
      code.hidden = true;
      video.hidden = false;
      // The device may not have read the whole request yet.
      showCode.hidden = !request.request;
      try {
        await this._scan({
          video,
          signal: current,
          onText: (read) => {
            try {
              const answer = reader.read(read);
              if (answer) {
                if (!accept(answer)) {
                  rejectionUntil = Date.now() + REJECTION_MS;
                }
              } else if (Date.now() >= rejectionUntil) {
                status.textContent = `Reading the code: ${Math.floor(reader.progress * 100)}%`;
              }
            } catch (_) {
              status.textContent = 'This is not a Keystone QR code.';
              rejectionUntil = Date.now() + REJECTION_MS;
            }
          },
        });
      } catch (error) {
        if (!current.aborted) {
          resetScan();
          status.textContent = error.message;
        }
      }
    };
    const startUsb = async () => {
      const current = startAttempt();
      resetScan();
      scan.disabled = true;
      usb.disabled = true;
      status.textContent = 'Continue on your Keystone.';
      try {
        const answer = await this._usb(request);
        if (!current.aborted) {
          accept(answer);
        }
      } catch (error) {
        if (!current.aborted) {
          status.textContent =
            error?.message || 'The Keystone did not respond. Please retry.';
        }
      } finally {
        if (!current.aborted) {
          scan.disabled = false;
          usb.disabled = false;
        }
      }
    };
    scan.onclick = startScan;
    showCode.onclick = () => {
      startAttempt();
      resetScan();
    };
    usb.onclick = startUsb;
    cancel.onclick = () => this.cancel();

    if (request.request) {
      const nextPart = createURSequence(request.request.payload);
      let shown;
      const drawNext = () => {
        const part = nextPart();
        if (part !== shown) {
          shown = part;
          drawQrCode(code, part);
        }
      };
      drawNext();
      const timer = setInterval(drawNext, FRAME_INTERVAL_MS);
      signal.addEventListener('abort', () => clearInterval(timer));
    }
  }
}
