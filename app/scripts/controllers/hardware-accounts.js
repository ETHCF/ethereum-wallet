import {
  Trezor as TrezorKeyring,
  Ledger as LedgerBridgeKeyring,
  Keystone as KeystoneKeyring,
} from '../lib/hardware-keyrings';

/**
 * Lists the accounts of a hardware wallet and imports them.
 */
export default class HardwareAccounts {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {object} options.keyringController - Holds the device keyrings.
   * @param {Function} options.getNetworkType - Returns the selected network's type.
   * @param {Function} options.addAccount - Adds an account to a keyring and selects it.
   * @param {Function} options.trackAccounts - Tracks the balances of the given
   * accounts and of previewAddresses.
   */
  constructor({
    keyringController,
    getNetworkType,
    addAccount,
    trackAccounts,
  }) {
    this.keyringController = keyringController;
    this._getNetworkType = getNetworkType;
    this._addAccount = addAccount;
    this._trackAccounts = trackAccounts;
    // Accounts listed on the connect page but not imported. Their balances are
    // tracked alongside the wallet's own accounts until the device is
    // forgotten, the wallet locks, or the list starts over.
    this.previewAddresses = new Set();
  }

  async getKeyringForDevice(deviceName, hdPath = null) {
    let keyringName = null;
    switch (deviceName) {
      case 'trezor':
        keyringName = TrezorKeyring.type;
        break;
      case 'ledger':
        keyringName = LedgerBridgeKeyring.type;
        break;
      case 'keystone':
        keyringName = KeystoneKeyring.type;
        break;
      default:
        throw new Error(
          'EcfWalletController:getKeyringForDevice - Unknown device',
        );
    }
    let keyring =
      await this.keyringController.getKeyringsByType(keyringName)[0];
    if (!keyring) {
      keyring = await this.keyringController.addNewKeyring(keyringName);
    }
    if (hdPath && keyring.setHdPath) {
      keyring.setHdPath(hdPath);
    }

    keyring.network = this._getNetworkType();

    return keyring;
  }

  /**
   * Fetch account list from a hardware wallet.
   *
   * @param {string} deviceName - The device type: 'trezor', 'ledger' or 'keystone'.
   * @param {number} page - -1 for the previous page, 1 for the next, or anything else for the first.
   * @param {string} [hdPath] - The HD path to derive accounts at.
   * @returns {Promise<object[]>} accounts
   */
  async connectHardware(deviceName, page, hdPath) {
    const keyring = await this.getKeyringForDevice(deviceName, hdPath);
    let accounts = [];
    switch (page) {
      case -1:
        accounts = await keyring.getPreviousPage();
        break;
      case 1:
        accounts = await keyring.getNextPage();
        break;
      default:
        this.previewAddresses.clear();
        accounts = await keyring.getFirstPage();
    }

    // Keep tracking the pages already listed: the Trezor and Keystone
    // lists grow as they scroll, and every row shows a balance.
    for (const account of accounts) {
      this.previewAddresses.add(account.address.toLowerCase());
    }
    this._trackAccounts(await this.keyringController.getAccounts());
    return accounts;
  }

  /**
   * Check if the device is unlocked
   *
   * @param {string} deviceName - The device type: 'trezor', 'ledger' or 'keystone'.
   * @param {string} [hdPath] - The HD path to derive accounts at.
   * @returns {Promise<boolean>} Whether the device is unlocked.
   */
  async checkHardwareStatus(deviceName, hdPath) {
    const keyring = await this.getKeyringForDevice(deviceName, hdPath);
    return keyring.isUnlocked();
  }

  /**
   * Forgets a hardware wallet device.
   *
   * @param {string} deviceName - The device type: 'trezor', 'ledger' or 'keystone'.
   * @returns {Promise<boolean>} True once the device is forgotten.
   */
  async forgetDevice(deviceName) {
    const keyring = await this.getKeyringForDevice(deviceName);
    await keyring.forgetDevice();
    this.previewAddresses.clear();
    this._trackAccounts(await this.keyringController.getAccounts());
    return true;
  }

  /**
   * Imports an account from a hardware wallet.
   *
   * @param {number|string} index - The index of the account on the device.
   * @param {string} deviceName - The device type: 'trezor', 'ledger' or 'keystone'.
   * @param {string} [hdPath] - The HD path to derive accounts at.
   * @returns {Promise<object>} keyState
   */
  async unlockHardwareWalletAccount(index, deviceName, hdPath) {
    const keyring = await this.getKeyringForDevice(deviceName, hdPath);

    keyring.setAccountToUnlock(index);
    return this._addAccount(keyring, {
      // Label the account Trezor 1 / Ledger 1, etc
      label: `${deviceName[0].toUpperCase()}${deviceName.slice(1)} ${parseInt(index, 10) + 1}`,
    });
  }
}
