/**
 * EIP-8141 frame transactions (type 0x06), as pinned for hegota-devnet-0
 * (ethereum/EIPs@2a8d5a46622e01fe04eb602965c33fdd1cc6d57f).
 *
 * The payload is RLP([chain_id, nonce_keys, nonce, sender, frames, fees,
 * blob_versioned_hashes]), each frame being [mode, flags, target,
 * [execution, state], value, data] and fees [max_fee,
 * max_priority_fee_per_gas]. A frame transaction has no signature field: a
 * signature is the proof of a leading PROOF frame, which the signature hash
 * elides to its length.
 */
// Hash-based signatures and big-endian encodings are bit manipulation.
/* eslint-disable no-bitwise */
import { RLP } from '@ethereumjs/rlp';
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';

export const FRAME_TX_TYPE = 0x06;
export const FRAME_TX_INTRINSIC_COST = 12000;
export const FRAME_TX_PER_FRAME_COST = 475;
export const MAX_FRAMES = 64;
export const TX_VALUE_COST = 6000;
export const STANDARD_TOKEN_COST = 4;
export const FLOOR_GAS_PER_BYTE = 64;
export const TX_MAX_GAS_LIMIT = 16777216;
export const CPSB = 1530;
export const STATE_BYTES_PER_NEW_ACCOUNT = 120;

export const MODE = Object.freeze({
  DEFAULT: 0,
  VERIFY: 1,
  SENDER: 2,
  PROOF: 3,
});

export const APPROVE_PAYMENT = 0x1;
export const APPROVE_EXECUTION = 0x2;
export const APPROVE_EXECUTION_AND_PAYMENT = 0x3;
export const APPROVE_SCOPE_MASK = 0x3;
export const ATOMIC_BATCH_FLAG = 0x4;

export const SECP256K1_VERIFIER = '0x00000000000000000000000000000000000081a1';
export const LEANSPHINCS_VERIFIER =
  '0x00000000000000000000000000000000000081a3';

// A leanSPHINCS proof is pk (36 bytes) || signature (5646 bytes).
export const LEANSPHINCS_PROOF_LENGTH = 36 + 5646;
// 21,200 for the verifier plus the warm entry access charge.
export const LEANSPHINCS_PROOF_GAS = 21300;

const ZERO_32 = new Uint8Array(32);

export function hexToBytes(hex) {
  if (hex instanceof Uint8Array) {
    return hex;
  }
  if (typeof hex !== 'string' || !/^0x([0-9a-fA-F]{2})*$/u.test(hex)) {
    throw new Error(`Invalid hex bytes: ${hex}`);
  }
  const out = new Uint8Array((hex.length - 2) / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(2 + 2 * i, 4 + 2 * i), 16);
  }
  return out;
}

export function bytesToHex(bytes) {
  let hex = '0x';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function toBigInt(value, name) {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === 'string' && /^(0x[0-9a-fA-F]+|[0-9]+)$/u.test(value)) {
    return BigInt(value);
  }
  throw new Error(`Invalid integer for ${name}: ${value}`);
}

// Minimal big-endian bytes of an unsigned integer, as RLP encodes integers.
function intToBytes(value) {
  if (value < 0n) {
    throw new Error('Negative integer');
  }
  if (value === 0n) {
    return new Uint8Array(0);
  }
  let hex = value.toString(16);
  if (hex.length % 2) {
    hex = `0${hex}`;
  }
  return hexToBytes(`0x${hex}`);
}

function bytesToInt(bytes) {
  if (bytes.length > 0 && bytes[0] === 0) {
    throw new Error('Non-canonical integer with leading zero');
  }
  return bytes.length === 0 ? 0n : BigInt(bytesToHex(bytes));
}

function addressBytes(address, name) {
  const bytes = hexToBytes(address);
  if (bytes.length !== 20) {
    throw new Error(`Invalid address for ${name}`);
  }
  return bytes;
}

/**
 * Normalizes a frame: integers become bigints, addresses lowercase hex (or
 * null) and data bytes.
 *
 * @param {object} frame - A frame with mode, flags, target, gasLimit,
 * stateGasLimit, value and data.
 * @returns {object} The normalized frame.
 */
export function normalizeFrame(frame) {
  return {
    mode: Number(toBigInt(frame.mode, 'mode')),
    flags: Number(toBigInt(frame.flags ?? 0, 'flags')),
    target:
      frame.target === null || frame.target === undefined
        ? null
        : bytesToHex(addressBytes(frame.target, 'target')),
    gasLimit: toBigInt(frame.gasLimit, 'gasLimit'),
    stateGasLimit: toBigInt(frame.stateGasLimit ?? 0, 'stateGasLimit'),
    value: toBigInt(frame.value ?? 0, 'value'),
    data: Uint8Array.from(hexToBytes(frame.data ?? '0x')),
  };
}

/**
 * Normalizes a frame transaction.
 *
 * @param {object} tx - The transaction: chainId, nonce, sender, frames,
 * maxFee, maxPriorityFeePerGas and optionally blobVersionedHashes.
 * @returns {object} The normalized transaction.
 */
export function normalizeFrameTransaction(tx) {
  if (tx.nonceKeys && tx.nonceKeys.length) {
    throw new Error('nonce_keys must be empty');
  }
  return {
    chainId: toBigInt(tx.chainId, 'chainId'),
    nonce: toBigInt(tx.nonce, 'nonce'),
    sender: bytesToHex(addressBytes(tx.sender, 'sender')),
    frames: tx.frames.map(normalizeFrame),
    maxFee: toBigInt(tx.maxFee, 'maxFee'),
    maxPriorityFeePerGas: toBigInt(
      tx.maxPriorityFeePerGas,
      'maxPriorityFeePerGas',
    ),
    blobVersionedHashes: (tx.blobVersionedHashes ?? []).map((hash) =>
      hexToBytes(hash),
    ),
  };
}

function frameFields(frame, elideProof) {
  let { data } = frame;
  if (elideProof && frame.mode === MODE.PROOF) {
    data = [
      frame.data.subarray(0, 64),
      intToBytes(BigInt(frame.data.length - 64)),
    ];
  }
  return [
    intToBytes(BigInt(frame.mode)),
    intToBytes(BigInt(frame.flags)),
    frame.target === null ? new Uint8Array(0) : hexToBytes(frame.target),
    [intToBytes(frame.gasLimit), intToBytes(frame.stateGasLimit)],
    intToBytes(frame.value),
    data,
  ];
}

function payloadFields(tx, elideProof) {
  return [
    intToBytes(tx.chainId),
    [],
    intToBytes(tx.nonce),
    hexToBytes(tx.sender),
    tx.frames.map((frame) => frameFields(frame, elideProof)),
    [intToBytes(tx.maxFee), intToBytes(tx.maxPriorityFeePerGas)],
    tx.blobVersionedHashes,
  ];
}

/**
 * Checks the static validity constraints of EIP-8141 that a wallet must meet.
 *
 * @param {object} tx - A normalized frame transaction.
 */
export function assertValidFrameTransaction(tx) {
  if (tx.frames.length === 0 || tx.frames.length > MAX_FRAMES) {
    throw new Error('A frame transaction has 1 to 64 frames');
  }
  if (tx.nonce >= 2n ** 64n - 1n) {
    throw new Error('Nonce out of range');
  }
  let totalExecution = 0n;
  tx.frames.forEach((frame, i) => {
    if (!Object.values(MODE).includes(frame.mode)) {
      throw new Error(`Frame ${i}: invalid mode`);
    }
    if (frame.mode !== MODE.SENDER && frame.value !== 0n) {
      throw new Error(`Frame ${i}: only SENDER frames carry value`);
    }
    totalExecution += frame.gasLimit;
    if (frame.mode === MODE.PROOF) {
      if (i > 0 && tx.frames[i - 1].mode !== MODE.PROOF) {
        throw new Error(`Frame ${i}: proof frames must lead`);
      }
      if (frame.flags !== 0 || frame.stateGasLimit !== 0n) {
        throw new Error(
          `Frame ${i}: proof frame flags and state limit must be 0`,
        );
      }
      if (
        frame.data.length < 64 ||
        frame.data.subarray(0, 32).every((byte) => byte === 0)
      ) {
        throw new Error(`Frame ${i}: proof frame claim is invalid`);
      }
    } else if (frame.flags & ~(APPROVE_SCOPE_MASK | ATOMIC_BATCH_FLAG)) {
      throw new Error(`Frame ${i}: reserved flags set`);
    }
    if (
      frame.flags & APPROVE_EXECUTION &&
      frame.target !== null &&
      frame.target !== tx.sender
    ) {
      throw new Error(`Frame ${i}: only the sender may approve execution`);
    }
    if (frame.flags & ATOMIC_BATCH_FLAG) {
      if (
        frame.mode === MODE.VERIFY ||
        i + 1 >= tx.frames.length ||
        tx.frames[i + 1].mode === MODE.VERIFY
      ) {
        throw new Error(`Frame ${i}: invalid atomic batch`);
      }
    }
    if (
      (frame.flags & ATOMIC_BATCH_FLAG ||
        (i > 0 && tx.frames[i - 1].flags & ATOMIC_BATCH_FLAG)) &&
      frame.flags & APPROVE_SCOPE_MASK
    ) {
      throw new Error(`Frame ${i}: batched frames cannot approve`);
    }
  });
  const gas = computeGas(tx);
  if (
    Math.max(
      Number(BigInt(gas.intrinsicGas) + totalExecution),
      gas.calldataFloorGas,
    ) > TX_MAX_GAS_LIMIT
  ) {
    throw new Error('The frame transaction exceeds the transaction gas cap');
  }
}

/**
 * Serializes a frame transaction: 0x06 || rlp(payload).
 *
 * @param {object} tx - A normalized frame transaction.
 * @returns {Uint8Array} The raw transaction.
 */
export function serializeFrameTransaction(tx) {
  return concatBytes(
    Uint8Array.of(FRAME_TX_TYPE),
    RLP.encode(payloadFields(tx, false)),
  );
}

function decodeFrame(fields) {
  if (
    !Array.isArray(fields) ||
    fields.length !== 6 ||
    !Array.isArray(fields[3])
  ) {
    throw new Error('Invalid frame encoding');
  }
  const [mode, flags, target, limits, value, data] = fields;
  if (limits.length !== 2 || (target.length !== 0 && target.length !== 20)) {
    throw new Error('Invalid frame encoding');
  }
  return {
    mode: Number(bytesToInt(mode)),
    flags: Number(bytesToInt(flags)),
    target: target.length === 0 ? null : bytesToHex(target),
    gasLimit: bytesToInt(limits[0]),
    stateGasLimit: bytesToInt(limits[1]),
    value: bytesToInt(value),
    data: Uint8Array.from(data),
  };
}

/**
 * Parses a raw frame transaction.
 *
 * @param {Uint8Array|string} raw - 0x06 || rlp(payload).
 * @returns {object} The normalized transaction.
 */
export function parseFrameTransaction(raw) {
  const bytes = hexToBytes(raw);
  if (bytes[0] !== FRAME_TX_TYPE) {
    throw new Error('Not a frame transaction');
  }
  const fields = RLP.decode(bytes.subarray(1));
  if (!Array.isArray(fields) || fields.length !== 7) {
    throw new Error('Invalid frame transaction encoding');
  }
  const [chainId, nonceKeys, nonce, sender, frames, fees, blobs] = fields;
  if (nonceKeys.length !== 0 || fees.length !== 2 || sender.length !== 20) {
    throw new Error('Invalid frame transaction encoding');
  }
  return {
    chainId: bytesToInt(chainId),
    nonce: bytesToInt(nonce),
    sender: bytesToHex(sender),
    frames: frames.map(decodeFrame),
    maxFee: bytesToInt(fees[0]),
    maxPriorityFeePerGas: bytesToInt(fees[1]),
    blobVersionedHashes: blobs.map((hash) => Uint8Array.from(hash)),
  };
}

/**
 * The canonical signature hash: every proof elided to its length.
 *
 * @param {object} tx - A normalized frame transaction.
 * @returns {Uint8Array} The 32-byte signature hash.
 */
export function computeSigHash(tx) {
  return keccak256(
    concatBytes(
      Uint8Array.of(FRAME_TX_TYPE),
      RLP.encode(payloadFields(tx, true)),
    ),
  );
}

/**
 * The identifying hash JSON-RPC uses: the signature hash bound to the proofs.
 *
 * @param {object} tx - A normalized frame transaction.
 * @returns {Uint8Array} The 32-byte transaction hash.
 */
export function computeTxHash(tx) {
  const digests = tx.frames
    .filter((frame) => frame.mode === MODE.PROOF)
    .map((frame) => keccak256(frame.data.subarray(64)));
  const witnessHash = keccak256(concatBytes(...digests));
  return keccak256(
    concatBytes(
      Uint8Array.of(FRAME_TX_TYPE),
      RLP.encode([computeSigHash(tx), witnessHash]),
    ),
  );
}

function tokensIn(data) {
  let zero = 0;
  for (const byte of data) {
    if (byte === 0) {
      zero += 1;
    }
  }
  return zero + (data.length - zero) * 4;
}

/**
 * The gas a frame transaction can use, per the EIP's intrinsic, floor and
 * max_gas formulas. Every value is static: it needs no state.
 *
 * @param {object} tx - A normalized frame transaction.
 * @returns {{intrinsicGas: number, calldataFloorGas: number, maxGas: number}}
 * The intrinsic gas, the calldata floor and the most gas it can be charged.
 */
export function computeGas(tx) {
  let frameDataCost = 0;
  let valueCost = 0;
  let contentBytes = 0;
  let execution = 0n;
  let state = 0n;
  for (const frame of tx.frames) {
    const tokens =
      frame.mode === MODE.PROOF
        ? tokensIn(frame.data.subarray(0, 64)) + (frame.data.length - 64) * 4
        : tokensIn(frame.data);
    frameDataCost += STANDARD_TOKEN_COST * tokens;
    if (
      frame.value > 0n &&
      frame.target !== null &&
      frame.target !== tx.sender
    ) {
      valueCost += TX_VALUE_COST;
    }
    contentBytes += RLP.encode(frameFields(frame, false)).length;
    execution += frame.gasLimit;
    state += frame.stateGasLimit;
  }
  const intrinsicGas =
    FRAME_TX_INTRINSIC_COST +
    tx.frames.length * FRAME_TX_PER_FRAME_COST +
    frameDataCost +
    valueCost;
  const standardGasLimit = BigInt(intrinsicGas) + execution + state;
  const calldataFloorGas =
    FRAME_TX_INTRINSIC_COST + FLOOR_GAS_PER_BYTE * contentBytes;
  const floorGas = BigInt(calldataFloorGas) + state;
  const maxGas = standardGasLimit > floorGas ? standardGasLimit : floorGas;
  return { intrinsicGas, calldataFloorGas, maxGas: Number(maxGas) };
}

/**
 * Builds the frames of a transaction from a leanSPHINCS account: its proof,
 * the account's own VERIFY frame, then one SENDER frame for the call. The
 * proof's signature is zero until signLeanSphincsFrameTransaction fills it.
 *
 * @param {object} options - The transaction.
 * @param {number|bigint|string} options.chainId - The chain ID.
 * @param {number|bigint|string} options.nonce - The account's nonce.
 * @param {string} options.sender - The account.
 * @param {Uint8Array} options.publicKey - The 36-byte leanSPHINCS public key.
 * @param {string|null} options.to - The call's destination.
 * @param {number|bigint|string} options.value - Wei to send.
 * @param {string} options.data - The call's data.
 * @param {number|bigint|string} options.verifyGas - The VERIFY frame's limit.
 * @param {number|bigint|string} options.callGas - The SENDER frame's
 * execution limit.
 * @param {number|bigint|string} options.callStateGas - The SENDER frame's
 * state limit.
 * @param {number|bigint|string} options.maxFee - The total fee budget, in wei.
 * @param {number|bigint|string} options.maxPriorityFeePerGas - The tip.
 * @param {string} [options.verifier] - The network's leanSPHINCS verifier.
 * @param {number} [options.proofGas] - The PROOF frame's limit.
 * @returns {object} The normalized, unsigned transaction.
 */
export function buildLeanSphincsTransaction({
  chainId,
  nonce,
  sender,
  publicKey,
  to,
  value = 0,
  data = '0x',
  verifyGas,
  callGas,
  callStateGas = 0,
  maxFee,
  maxPriorityFeePerGas,
  verifier = LEANSPHINCS_VERIFIER,
  proofGas = LEANSPHINCS_PROOF_GAS,
}) {
  if (to === null || to === undefined) {
    throw new Error('Post-quantum accounts cannot deploy contracts directly');
  }
  const keyHash = keccak256(publicKey);
  const proof = new Uint8Array(64 + LEANSPHINCS_PROOF_LENGTH);
  proof.set(keyHash, 0);
  proof.set(ZERO_32, 32);
  proof.set(publicKey, 64);
  const tx = normalizeFrameTransaction({
    chainId,
    nonce,
    sender,
    maxFee,
    maxPriorityFeePerGas,
    frames: [
      {
        mode: MODE.PROOF,
        flags: 0,
        target: verifier,
        gasLimit: proofGas,
        stateGasLimit: 0,
        value: 0,
        data: proof,
      },
      {
        mode: MODE.VERIFY,
        flags: APPROVE_EXECUTION_AND_PAYMENT,
        target: null,
        gasLimit: verifyGas,
        stateGasLimit: 0,
        value: 0,
        data: '0x',
      },
      {
        mode: MODE.SENDER,
        flags: 0,
        target: to,
        gasLimit: callGas,
        stateGasLimit: callStateGas,
        value,
        data,
      },
    ],
  });
  assertValidFrameTransaction(tx);
  return tx;
}

/**
 * Signs a transaction built by buildLeanSphincsTransaction: the signed message
 * is sighash || 0x00000000, and the proof becomes pk || signature.
 *
 * @param {object} tx - A normalized transaction with one leanSPHINCS proof frame.
 * @param {{publicKey: Uint8Array, sign: Function}} key - The account's key.
 * @param {Function} verify - leanSPHINCS verification, to check the result.
 * @param {string} [verifier] - The network's leanSPHINCS verifier.
 * @returns {object} The signed transaction (a new object).
 */
export function signLeanSphincsFrameTransaction(
  tx,
  key,
  verify,
  verifier = LEANSPHINCS_VERIFIER,
) {
  const proofFrames = tx.frames.filter((frame) => frame.mode === MODE.PROOF);
  if (
    proofFrames.length !== 1 ||
    proofFrames[0].target !== verifier ||
    proofFrames[0].data.length !== 64 + LEANSPHINCS_PROOF_LENGTH
  ) {
    throw new Error('Expected exactly one leanSPHINCS proof frame');
  }
  const { publicKey } = key;
  const claim = proofFrames[0].data;
  const keyHash = keccak256(publicKey);
  if (
    !keyHash.every((byte, i) => byte === claim[i]) ||
    !claim.subarray(32, 64).every((byte) => byte === 0) ||
    !publicKey.every((byte, i) => byte === claim[64 + i])
  ) {
    throw new Error('The proof frame does not claim this key');
  }
  const sigHash = computeSigHash(tx);
  const message = concatBytes(sigHash, new Uint8Array(4));
  const signature = key.sign(message);
  if (!verify(publicKey, message, signature)) {
    throw new Error('The leanSPHINCS signature does not verify');
  }
  const frames = tx.frames.map((frame) => {
    if (frame.mode !== MODE.PROOF) {
      return frame;
    }
    const data = Uint8Array.from(frame.data);
    data.set(signature, 64 + publicKey.length);
    return { ...frame, data };
  });
  const signed = { ...tx, frames };
  // Proofs are elided from the signature hash, so filling one cannot change it.
  if (bytesToHex(computeSigHash(signed)) !== bytesToHex(sigHash)) {
    throw new Error('The signature hash changed while signing');
  }
  return signed;
}

/**
 * Checks the leanSPHINCS proof frames of a transaction.
 *
 * @param {object} tx - A normalized frame transaction.
 * @param {Function} verify - leanSPHINCS verification.
 * @param {string} [verifier] - The network's leanSPHINCS verifier.
 * @returns {boolean} Whether every leanSPHINCS proof holds.
 */
export function verifyLeanSphincsProofs(
  tx,
  verify,
  verifier = LEANSPHINCS_VERIFIER,
) {
  const sigHash = computeSigHash(tx);
  return tx.frames
    .filter((frame) => frame.mode === MODE.PROOF && frame.target === verifier)
    .every((frame) => {
      const { data } = frame;
      if (data.length !== 64 + LEANSPHINCS_PROOF_LENGTH) {
        return false;
      }
      const publicKey = data.subarray(64, 100);
      const keyHash = keccak256(publicKey);
      if (!keyHash.every((byte, i) => byte === data[i])) {
        return false;
      }
      const msg = data.subarray(32, 64).every((byte) => byte === 0)
        ? sigHash
        : data.subarray(32, 64);
      return verify(
        publicKey,
        concatBytes(msg, new Uint8Array(4)),
        data.subarray(100),
      );
    });
}
