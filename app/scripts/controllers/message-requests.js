import * as ethUtil from '@ethereumjs/util';
import log from 'loglevel';

import { canonicalizeTypedMessage } from '../lib/typed-message-manager';

/**
 * Decodes eth_decrypt params, whose data is the encrypted message as hex-encoded
 * JSON, for the keyring.
 *
 * @param {object} msgParams - The eth_decrypt params. Its data is replaced.
 * @returns {object} The same params, with the encrypted message as an object.
 */
function parseEncryptedMessage(msgParams) {
  const hex = ethUtil.stripHexPrefix(msgParams.data);
  msgParams.data = JSON.parse(Buffer.from(hex, 'hex').toString('utf8'));
  return msgParams;
}

/**
 * Handles sites' requests to sign or decrypt a message, or for an account's
 * encryption public key: queues each for the user, and answers the site once
 * the user has decided.
 */
export default class MessageRequests {
  /**
   * Creates the controller.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {object} options.personalMessageManager - Holds personal_sign requests.
   * @param {object} options.typedMessageManager - Holds eth_signTypedData requests.
   * @param {object} options.decryptMessageManager - Holds eth_decrypt requests.
   * @param {object} options.encryptionPublicKeyManager - Holds
   * eth_getEncryptionPublicKey requests.
   * @param {object} options.keyringController - Signs and decrypts.
   * @param {Function} options.isPostQuantumNetwork - Whether the selected
   * network has post-quantum accounts.
   * @param {Function} options.assertCanSignMessages - Refuses an account whose
   * ECDSA key is disabled.
   * @param {Function} options.getTypedDataAlerts - Checks typed data on the device.
   * @param {Function} options.onRequest - Called when a request is queued.
   * @param {Function} options.getState - Returns the wallet's state for the UI.
   */
  constructor({
    personalMessageManager,
    typedMessageManager,
    decryptMessageManager,
    encryptionPublicKeyManager,
    keyringController,
    isPostQuantumNetwork,
    assertCanSignMessages,
    getTypedDataAlerts,
    onRequest,
    getState,
  }) {
    this.personalMessageManager = personalMessageManager;
    this.typedMessageManager = typedMessageManager;
    this.decryptMessageManager = decryptMessageManager;
    this.encryptionPublicKeyManager = encryptionPublicKeyManager;
    this.keyringController = keyringController;
    this._isPostQuantumNetwork = isPostQuantumNetwork;
    this._assertCanSignMessages = assertCanSignMessages;
    this._getTypedDataAlerts = getTypedDataAlerts;
    this._onRequest = onRequest;
    this.getState = getState;
  }

  /**
   * Queues a message for the user's approval and opens the UI to show it.
   *
   * @param {object} messageManager - The manager for the message's type.
   * @param {...any} args - The arguments for its addUnapprovedMessageAsync.
   * @returns {Promise<string>} The result, once the user approves the message.
   */
  _addUnapprovedMessage(messageManager, ...args) {
    const promise = messageManager.addUnapprovedMessageAsync(...args);
    this._onRequest();
    return promise;
  }

  /**
   * Rejects a message the user cancelled.
   *
   * @param {object} messageManager - The manager for the message's type.
   * @param {string} msgId - The ID of the message to cancel.
   * @param {Function} [cb] - Called with a full state update.
   */
  cancelMessage(messageManager, msgId, cb) {
    messageManager.rejectMsg(msgId);
    if (typeof cb === 'function') {
      cb(null, this.getState());
    }
  }

  // personal_sign methods:

  /**
   * Called when a dapp uses the personal_sign method.
   *
   * @param {object} msgParams - The params of the message to sign & return to the Dapp.
   * @param {object} req - (optional) the original request, containing the origin
   * @returns {Promise<string>} The signature, passed back to the requesting Dapp.
   */
  async newUnsignedPersonalMessage(msgParams, req) {
    // Only checked where post-quantum accounts exist, so elsewhere the
    // message is queued at once, as before.
    if (this._isPostQuantumNetwork()) {
      await this._assertCanSignMessages(msgParams?.from);
    }
    return this._addUnapprovedMessage(
      this.personalMessageManager,
      msgParams,
      req,
    );
  }

  /**
   * Signifies a user's approval to sign a personal_sign message in queue.
   * Triggers signing, and the callback function from newUnsignedPersonalMessage.
   *
   * @param {object} msgParams - The params of the message to sign & return to the Dapp.
   * @returns {Promise<object>} A full state update.
   */
  async signPersonalMessage(msgParams) {
    log.info('MessageRequests - signPersonalMessage');
    const msgId = msgParams.ecfWalletId;
    // Only the call that successfully claims approval owns the signing result.
    // A duplicate/stale approval must not fail somebody else's pending request.
    const cleanMsgParams =
      await this.personalMessageManager.approveMessage(msgParams);
    try {
      await this._assertCanSignMessages(
        cleanMsgParams.from,
        this.personalMessageManager.getMsg(msgId).chainId,
      );
      const rawSig =
        await this.keyringController.signPersonalMessage(cleanMsgParams);
      // tells the listener that the message has been signed
      // and can be returned to the dapp
      this.personalMessageManager.setMsgStatusSigned(msgId, rawSig);
      return this.getState();
    } catch (error) {
      log.info('MessageRequests - personal_sign failed.', error);
      // Settle the dapp's request, then tell the UI why signing failed.
      this.personalMessageManager.errorMessage(msgId, error);
      throw error;
    }
  }

  /**
   * Signs a message the user wrote in the wallet, as personal_sign. No site is
   * involved, so there is no request to queue.
   *
   * @param {string} from - The account to sign with.
   * @param {string} text - The message. Always signed as text, even if it
   * looks like hex.
   * @returns {Promise<string>} The signature.
   */
  async signOwnMessage(from, text) {
    if (typeof text !== 'string' || !text) {
      throw new Error('Enter a message to sign.');
    }
    await this._assertCanSignMessages(from);
    return this.keyringController.signPersonalMessage({
      from,
      data: ethUtil.bytesToHex(Buffer.from(text, 'utf8')),
    });
  }

  // eth_decrypt methods

  /**
   * Called when a dapp uses the eth_decrypt method.
   *
   * @param {object} msgParams - The params of the message to sign & return to the Dapp.
   * @param {object} req - (optional) the original request, containing the origin
   * @returns {Promise<string>} The decrypted message, passed back to the requesting Dapp.
   */
  async newRequestDecryptMessage(msgParams, req) {
    return this._addUnapprovedMessage(
      this.decryptMessageManager,
      msgParams,
      req,
    );
  }

  /**
   * Decrypts a message for the confirmation page to show, without answering
   * the site. The text goes only to that page: in the wallet's state it would
   * reach every open page, and stay in memory after locking.
   *
   * @param {object} msgParams - The params of the message to decrypt.
   * @returns {Promise<{rawData: string} | {error: string}>} The decrypted
   * message, or why it could not be decrypted.
   */
  async decryptMessageInline(msgParams) {
    log.info('MessageRequests - decryptMessageInline');
    try {
      return {
        rawData: await this.keyringController.decryptMessage(
          parseEncryptedMessage(msgParams),
        ),
      };
    } catch (error) {
      return { error: error.message };
    }
  }

  /**
   * Signifies a user's approval to decrypt a message in queue.
   * Triggers decrypt, and the callback function from newUnsignedDecryptMessage.
   *
   * @param {object} msgParams - The params of the message to decrypt & return to the Dapp.
   * @returns {Promise<object>} A full state update.
   */
  async decryptMessage(msgParams) {
    log.info('MessageRequests - decryptMessage');
    const msgId = msgParams.ecfWalletId;
    // Only the call that successfully claims approval owns the result; a
    // duplicate/stale approval must not mark the message as errored.
    const cleanMsgParams =
      await this.decryptMessageManager.approveMessage(msgParams);
    try {
      // decrypt the message
      const rawMess = await this.keyringController.decryptMessage(
        parseEncryptedMessage(cleanMsgParams),
      );
      // tells the listener that the message has been decrypted and can be returned to the dapp
      this.decryptMessageManager.setMsgStatusDecrypted(msgId, rawMess);
    } catch (error) {
      log.info('MessageRequests - eth_decrypt failed.', error);
      this.decryptMessageManager.errorMessage(msgId, error);
    }
    return this.getState();
  }

  // eth_getEncryptionPublicKey methods

  /**
   * Called when a dapp uses the eth_getEncryptionPublicKey method.
   *
   * @param {object} msgParams - The params of the message to sign & return to the Dapp.
   * @param {object} req - (optional) the original request, containing the origin
   * @returns {Promise<string>} The public key, passed back to the requesting Dapp.
   */
  async newRequestEncryptionPublicKey(msgParams, req) {
    return this._addUnapprovedMessage(
      this.encryptionPublicKeyManager,
      msgParams,
      req,
    );
  }

  /**
   * Signifies a user's approval to receiving encryption public key in queue.
   * Triggers receiving, and the callback function from newUnsignedEncryptionPublicKey.
   *
   * @param {object} msgParams - The params of the message to receive & return to the Dapp.
   * @returns {Promise<object>} A full state update.
   */
  async encryptionPublicKey(msgParams) {
    log.info('MessageRequests - encryptionPublicKey');
    const msgId = msgParams.ecfWalletId;
    // Only the call that successfully claims approval owns the result; a
    // duplicate/stale approval must not mark the message as errored.
    const params =
      await this.encryptionPublicKeyManager.approveMessage(msgParams);
    try {
      // EncryptionPublicKey message
      const publicKey = await this.keyringController.getEncryptionPublicKey(
        params.data,
      );

      // tells the listener that the message has been processed
      // and can be returned to the dapp
      this.encryptionPublicKeyManager.setMsgStatusReceived(msgId, publicKey);
    } catch (error) {
      log.info('MessageRequests - eth_getEncryptionPublicKey failed.', error);
      this.encryptionPublicKeyManager.errorMessage(msgId, error);
    }
    return this.getState();
  }

  // eth_signTypedData methods

  /**
   * Called when a dapp uses the eth_signTypedData method, per EIP 712.
   *
   * @param {object} msgParams - The params passed to eth_signTypedData.
   * @param {object} req - (optional) the original request, containing the origin
   * @param {string} version - The typed data version: 'V1', 'V3' or 'V4'.
   * @returns {Promise<string>} The signature, passed back to the requesting Dapp.
   */
  async newUnsignedTypedMessage(msgParams, req, version) {
    if (this._isPostQuantumNetwork()) {
      await this._assertCanSignMessages(msgParams?.from);
    }
    // Check the values that will be signed, such as a bool sent as "true".
    const securityAlerts = ['V3', 'V4'].includes(version)
      ? await this._getTypedDataAlerts({
          ...msgParams,
          data: canonicalizeTypedMessage(msgParams.data, version),
        })
      : [];
    return this._addUnapprovedMessage(
      this.typedMessageManager,
      msgParams,
      req,
      version,
      securityAlerts,
    );
  }

  /**
   * The method for a user approving a call to eth_signTypedData, per EIP 712.
   * Triggers the callback in newUnsignedTypedMessage.
   *
   * @param {object} msgParams - The params passed to eth_signTypedData.
   * @returns {Promise<object>} Full state update.
   */
  async signTypedMessage(msgParams) {
    log.info('MessageRequests - eth_signTypedData');
    const msgId = msgParams.ecfWalletId;
    const version = this.typedMessageManager.getMsg(msgId)?.msgParams.version;
    // Only the call that successfully claims approval owns the signing result.
    // A duplicate/stale approval must not fail somebody else's pending request.
    const cleanMsgParams =
      await this.typedMessageManager.approveMessage(msgParams);
    try {
      // For some reason every version after V1 used stringified params.
      if (version !== 'V1') {
        // But we don't have to require that. We can stop suggesting it now:
        if (typeof cleanMsgParams.data === 'string') {
          cleanMsgParams.data = JSON.parse(cleanMsgParams.data);
        }
      }

      await this._assertCanSignMessages(
        cleanMsgParams.from,
        this.typedMessageManager.getMsg(msgId).chainId,
      );
      const signature = await this.keyringController.signTypedMessage(
        cleanMsgParams,
        { version },
      );
      this.typedMessageManager.setMsgStatusSigned(msgId, signature);
      return this.getState();
    } catch (error) {
      log.info('MessageRequests - eth_signTypedData failed.', error);
      // Settle the dapp's request, then tell the UI why signing failed.
      this.typedMessageManager.errorMessage(msgId, error);
      throw error;
    }
  }
}
