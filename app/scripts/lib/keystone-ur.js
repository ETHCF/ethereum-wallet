import { UR, UREncoder, URDecoder } from '@ngraveio/bc-ur';

// Keystone exchanges binary messages as Uniform Resources (URs): text that fits
// a QR code, split over a sequence of codes when it is too long for one.

// The number of bytes per QR code, small enough for the device's camera.
const FRAGMENT_BYTES = 200;

function createEncoder({ type, cbor }, fragmentBytes) {
  return new UREncoder(new UR(Buffer.from(cbor, 'hex'), type), fragmentBytes);
}

/**
 * Encodes a message as one UR of any length, as sent over USB.
 *
 * @param {object} message - The message.
 * @param {string} message.type - The UR type.
 * @param {string} message.cbor - The hex-encoded content.
 * @returns {string} The UR.
 */
export function encodeUR(message) {
  return createEncoder(message, Infinity).nextPart().toUpperCase();
}

/**
 * Splits a message over QR codes.
 *
 * @param {object} message - The message, as for encodeUR.
 * @returns {Function} Returns the text of the next QR code to show.
 */
export function createURSequence(message) {
  const encoder = createEncoder(message, FRAGMENT_BYTES);
  // Capitals only, which QR codes encode more densely.
  return () => encoder.nextPart().toUpperCase();
}

/**
 * Puts a message back together from the URs read so far.
 */
export class URReader {
  #decoder = new URDecoder();

  /**
   * Adds the text of a QR code or USB response.
   *
   * @param {string} text - The text read.
   * @returns {object | undefined} The message, once complete.
   * @throws {Error} If the text is not a UR.
   */
  read(text) {
    if (!this.#decoder.receivePart(text) || this.#decoder.isError()) {
      // Part of another message: the device now shows a different one.
      this.#decoder = new URDecoder();
      this.#decoder.receivePart(text);
    }
    if (!this.#decoder.isComplete()) {
      return undefined;
    }
    const { type, cbor } = this.#decoder.resultUR();
    this.#decoder = new URDecoder();
    return { type, cbor: cbor.toString('hex') };
  }

  /**
   * How much of the message has been read.
   *
   * @returns {number} A fraction from 0 to 1.
   */
  get progress() {
    return this.#decoder.estimatedPercentComplete() || 0;
  }
}
