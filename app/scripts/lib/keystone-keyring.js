import { QrKeyring, QrScanRequestType } from '@metamask/eth-qr-keyring';

const ACCOUNTS_PER_PAGE = 5;

/**
 * A Keystone's accounts. The device shares its public keys once, when it is
 * paired; after that only signatures need it. The bridge carries each exchange,
 * as QR codes or over USB (see keystone-bridge.js).
 *
 * Runs in the hardware connection tab, behind hardware-transport.js.
 */
export class KeystoneKeyring extends QrKeyring {
  static type = 'Keystone Hardware';

  type = KeystoneKeyring.type;

  page = 0;

  // The page QrKeyring is on, which only moves one page at a time.
  #position = 0;

  async init() {
    // Nothing to prepare: the device is reached only when a request needs it.
  }

  async destroy() {
    this.bridge.cancel?.();
  }

  setHdPath() {
    // The device chooses the path when it is paired.
  }

  isUnlocked() {
    return this.getMode() !== undefined;
  }

  async unlock() {
    if (!this.isUnlocked()) {
      this.pairDevice(
        await this.bridge.requestScan({ type: QrScanRequestType.PAIR }),
      );
    }
  }

  async getFirstPage() {
    return this.#showPage(0);
  }

  async getNextPage() {
    return this.#showPage(this.page + 1);
  }

  async getPreviousPage() {
    return this.#showPage(Math.max(this.page - 1, 0));
  }

  async #showPage(page) {
    await this.unlock();
    const { keyringMode, paths } = await this.serialize();
    let accounts;
    if (keyringMode === 'account') {
      // The device shared a fixed list of accounts (its Ledger Live layout)
      // rather than a key to derive them from, so the list has an end.
      const start = page * ACCOUNTS_PER_PAGE;
      accounts = Object.keys(paths)
        .slice(start, start + ACCOUNTS_PER_PAGE)
        .map((address, i) => ({ address, index: start + i }));
      if (page > 0 && !accounts.length) {
        return [];
      }
    } else {
      accounts = await super.getFirstPage();
      for (this.#position = 0; this.#position < page; this.#position++) {
        accounts = await super.getNextPage();
      }
    }
    this.page = page;
    return accounts;
  }

  async signTypedData(address, data, { version } = {}) {
    if (version !== 'V4') {
      throw new Error(
        'Keystone supports only version 4 of typed data signing.',
      );
    }
    return super.signTypedData(address, data);
  }

  async exportAccount() {
    throw new Error('Private keys cannot be exported from a Keystone.');
  }
}
