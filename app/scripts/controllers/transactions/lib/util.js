import { addHexPrefix, isValidAddress } from '@ethereumjs/util';

import { isFeeMarketTransaction } from '../../../lib/transaction-fees';
import { hexToBn } from '../../../lib/util';

// Geth's default transaction pool refuses anything larger, so a bigger
// transaction could not be sent. Transactions are stored and copied to the UI,
// so this also limits what one request can make the wallet hold.
export const MAX_TX_PAYLOAD_BYTES = 128 * 1024;
// 32 bytes, the widest quantity a transaction can carry.
const MAX_QUANTITY_LENGTH = 66;

/**
 * The text of an RPC error, in lower case. The fetch middleware wraps a node's
 * error in a generic one, with the node's own message only under `data`.
 *
 * @param {Error} error - The error.
 * @returns {string} The distinct messages, outermost first.
 */
export function rpcErrorText(error) {
  const messages = [
    error?.value?.message,
    error?.message,
    error?.data?.message,
    error?.data?.error?.message,
  ].filter((message) => typeof message === 'string');
  return [...new Set(messages)].join(': ').toLowerCase();
}

/**
 * Whether a node refused a transaction because it already has that very
 * transaction, so it was sent.
 *
 * @param {Error} error - The error from eth_sendRawTransaction.
 * @returns {boolean} Whether the node already has the transaction.
 */
export function isKnownTransactionError(error) {
  // geth says "already known", and said "known transaction" before; an
  // "unknown transaction type" is a refusal.
  return /\bknown transaction|\balready ?known|\balready imported/u.test(
    rpcErrorText(error),
  );
}

const normalizers = {
  from: (from) => addHexPrefix(from),
  to: (to, lowerCase) =>
    lowerCase ? addHexPrefix(to).toLowerCase() : addHexPrefix(to),
  nonce: (nonce) => addHexPrefix(nonce),
  value: (value) => addHexPrefix(value),
  data: (data) => addHexPrefix(data),
  gas: (gas) => addHexPrefix(gas),
  gasPrice: (gasPrice) => addHexPrefix(gasPrice),
};

// Copied as-is, even when falsy, for validateEnvelope to check.
const PASSTHROUGH_FIELDS = [
  'type',
  'chainId',
  'maxFeePerGas',
  'maxPriorityFeePerGas',
  'accessList',
  'authorizationList',
];

/**
 * Normalizes the given txParams
 *
 * @param {object} txParams - The transaction params
 * @param {boolean} [lowerCase] - Whether to lowercase the 'to' address.
 * Default: true
 * @returns {object} the normalized tx params
 */
export function normalizeTxParams(txParams, lowerCase = true) {
  for (const field of [
    'blobs',
    'blobVersionedHashes',
    'maxFeePerBlobGas',
    'kzg',
    'commitments',
    'proofs',
  ]) {
    if (Reflect.has(txParams, field)) {
      throw new Error('Blob transactions are not supported');
    }
  }
  // apply only known keys
  const normalizedTxParams = {};
  for (const key in normalizers) {
    if (txParams[key]) {
      // A number would be signed as decimal but shown as hex, so a site could
      // display one amount and sign another. Hex strings only, as upstream.
      if (typeof txParams[key] !== 'string') {
        throw new Error(`Invalid ${key}: expected a hexadecimal string`);
      }
      normalizedTxParams[key] = normalizers[key](txParams[key], lowerCase);
    }
  }
  for (const key of PASSTHROUGH_FIELDS) {
    if (txParams[key] !== undefined) {
      normalizedTxParams[key] = txParams[key];
    }
  }
  // Sites (and upstream MetaMask) commonly send chainId as a number or a
  // decimal string. It is only compared to the selected network and replaced
  // with the network's value when signing, so converting it cannot change
  // what gets signed. Anything else is left for validateEnvelope to reject.
  normalizedTxParams.chainId = normalizeChainId(normalizedTxParams.chainId);
  if (normalizedTxParams.chainId === undefined) {
    delete normalizedTxParams.chainId;
  }
  if (normalizedTxParams.type === undefined) {
    if (normalizedTxParams.authorizationList !== undefined) {
      normalizedTxParams.type = '0x4';
    } else if (isFeeMarketTransaction(normalizedTxParams)) {
      normalizedTxParams.type = '0x2';
    } else if (normalizedTxParams.accessList !== undefined) {
      normalizedTxParams.type = '0x1';
    }
  }
  return normalizedTxParams;
}

function normalizeChainId(chainId) {
  if (
    typeof chainId === 'number' &&
    Number.isSafeInteger(chainId) &&
    chainId > 0
  ) {
    return `0x${chainId.toString(16)}`;
  }
  if (typeof chainId === 'string' && /^[1-9][0-9]{0,15}$/u.test(chainId)) {
    const value = Number(chainId);
    if (Number.isSafeInteger(value)) {
      return `0x${value.toString(16)}`;
    }
  }
  return chainId;
}

/**
 * Validates the given tx parameters
 *
 * @param {object} txParams - the tx params
 * @throws {Error} if the tx params contains invalid fields
 */
export function validateTxParams(txParams) {
  validateFrom(txParams);
  validateRecipient(txParams);
  validateEnvelope(txParams);
  validateData(txParams.data);
  validatePayloadSize(txParams);
  // A hex quantity also rules out a negative or fractional value.
  for (const field of ['nonce', 'value', 'gas', 'gasPrice']) {
    if (txParams[field] !== undefined) {
      quantity(txParams[field], field);
    }
  }
}

// The security checks and the confirmation read data as a hex string, but the
// signer converts it to bytes, padding odd-length hex with a leading zero. Data
// that is not whole bytes would be judged as one call and signed as another.
function validateData(data) {
  if (
    data !== undefined &&
    (typeof data !== 'string' || !/^0x(?:[0-9a-fA-F]{2})*$/u.test(data))
  ) {
    throw new Error('Invalid data: expected hexadecimal bytes');
  }
}

function validatePayloadSize({ data = '0x', accessList = [] }) {
  const accessListBytes = accessList.reduce(
    (total, { storageKeys }) => total + 20 + storageKeys.length * 32,
    0,
  );
  if ((data.length - 2) / 2 + accessListBytes > MAX_TX_PAYLOAD_BYTES) {
    throw new Error('Invalid transaction: data is too large');
  }
}

function quantity(value, field) {
  if (
    typeof value !== 'string' ||
    value.length > MAX_QUANTITY_LENGTH ||
    !/^0x[0-9a-f]+$/iu.test(value)
  ) {
    throw new Error(`Invalid ${field}: expected a hexadecimal quantity`);
  }
}

export function validateEnvelope(params) {
  for (const field of [
    'type',
    'chainId',
    'maxFeePerGas',
    'maxPriorityFeePerGas',
  ]) {
    if (params[field] !== undefined) {
      quantity(params[field], field);
    }
  }
  const type = params.type === undefined ? undefined : Number(params.type);
  if (type !== undefined && ![0, 1, 2, 4].includes(type)) {
    throw new Error('Unsupported transaction type');
  }
  if (
    (isFeeMarketTransaction(params) ||
      params.authorizationList !== undefined) &&
    (params.gasPrice !== undefined || [0, 1].includes(type))
  ) {
    throw new Error(
      'EIP-1559 fees cannot be combined with gasPrice or a legacy/access-list transaction type',
    );
  }
  if (
    params.maxFeePerGas &&
    params.maxPriorityFeePerGas &&
    hexToBn(params.maxFeePerGas).lt(hexToBn(params.maxPriorityFeePerGas))
  ) {
    throw new Error('Maximum fee must be at least the priority fee');
  }
  if (params.accessList !== undefined) {
    if (type === 0 || !Array.isArray(params.accessList)) {
      throw new Error('Invalid access list');
    }
    for (const entry of params.accessList) {
      if (
        !entry ||
        !isValidAddress(entry.address) ||
        !Array.isArray(entry.storageKeys) ||
        entry.storageKeys.some(
          (key) => typeof key !== 'string' || !/^0x[0-9a-f]{64}$/iu.test(key),
        )
      ) {
        throw new Error('Invalid access list entry');
      }
    }
  }
  if (params.authorizationList !== undefined || type === 4) {
    if (
      (type !== undefined && type !== 4) ||
      !params.to ||
      !Array.isArray(params.authorizationList) ||
      !params.authorizationList.length
    ) {
      throw new Error(
        'EIP-7702 requires a recipient and a nonempty authorization list',
      );
    }
    for (const entry of params.authorizationList) {
      if (!entry || !isValidAddress(entry.address)) {
        throw new Error('Invalid authorization address');
      }
      for (const field of ['chainId', 'nonce', 'yParity', 'r', 's']) {
        quantity(entry[field], `authorization ${field}`);
      }
      if (![0, 1].includes(Number(entry.yParity))) {
        throw new Error('Invalid authorization yParity');
      }
    }
  }
}

/**
 * Validates the `from` field in the given tx params
 *
 * @param {object} txParams - the tx params
 * @throws {Error} if the from address isn't valid
 */
export function validateFrom(txParams) {
  if (!(typeof txParams.from === 'string')) {
    throw new Error(`Invalid from address ${txParams.from} not a string`);
  }
  if (!isValidAddress(txParams.from)) {
    throw new Error('Invalid from address');
  }
}

/**
 * Validates the `to` field in the given tx params
 *
 * @param {object} txParams - the tx params
 * @returns {object} the tx params
 * @throws {Error} if the recipient is invalid OR there isn't tx data
 */
export function validateRecipient(txParams) {
  // Without a recipient the transaction creates a contract from its data. With
  // no data either, that contract is empty and any value sent is lost.
  const hasData = Boolean(txParams.data) && txParams.data !== '0x';
  if (
    txParams.to === '0x' ||
    txParams.to === null ||
    txParams.to === undefined
  ) {
    if (hasData) {
      delete txParams.to;
    } else {
      throw new Error('Invalid recipient address');
    }
  } else if (!isValidAddress(txParams.to)) {
    throw new Error('Invalid recipient address');
  }
  return txParams;
}

/**
 * Returns a list of final states
 *
 * @returns {string[]} the states that can be considered final states
 */
export function getFinalStates() {
  return [
    'rejected', // the user has responded no!
    'confirmed', // the tx has been included in a block.
    'failed', // the tx failed for some reason, included on tx data.
    'dropped', // the tx nonce was already used
  ];
}
