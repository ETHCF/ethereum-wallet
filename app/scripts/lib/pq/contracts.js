/**
 * The contracts a post-quantum account needs on hegota-devnet-0, from
 * ethpandaops/spamoor scenarios/frametx-lean (account.geas, migrator.geas),
 * assembled by hand. The geas sources are in
 * test/fixtures/hegota/reference/spamoor/, and test/unit/app/pq/contracts.test.js
 * disassembles this bytecode and checks it against them instruction by
 * instruction.
 *
 * Both are deployed with CREATE2 through the deterministic deployer, so their
 * addresses commit to their exact code and anyone may deploy them.
 */
import { keccak_256 as keccak256 } from '@noble/hashes/sha3.js';

import {
  LEANSPHINCS_PROOF_GAS,
  LEANSPHINCS_VERIFIER,
  bytesToHex,
  concatBytes,
  hexToBytes,
} from './frame-transaction';

// Arachnid's deterministic deployment proxy: calldata is salt (32) || initcode.
export const DETERMINISTIC_DEPLOYER =
  '0x4e59b44847b379578588920ca78fbf26c0b4956c';
export const CONTRACT_SALT = `0x${'00'.repeat(32)}`;

// EIP-7702 and EIP-7851 delegation indicator prefixes.
export const DELEGATION_PREFIX = '0xef0100';
export const ECDSA_DISABLED_PREFIX = '0xef0101';

/**
 * LeanAccount runtime (account.geas): a VERIFY frame approves the scope its
 * flags allow if the transaction proves (LEANSPHINCS_VERIFIER, slot 0,
 * signature hash); any other call succeeds and does nothing.
 *
 * The verifier is a two-byte push, which every jump target after it relies
 * on, so only addresses up to 0xffff fit.
 *
 * @param {string} verifier - The leanSPHINCS verifier's address.
 * @returns {string} The runtime code, without a 0x prefix.
 */
function accountRuntime(verifier) {
  if (!/^0x0{36}[0-9a-f]{4}$/iu.test(verifier)) {
    throw new Error(`The verifier address must be at most 0xffff: ${verifier}`);
  }
  return [
    '33', //         00 CALLER
    '60aa', //       01 PUSH1 0xaa (ENTRY_POINT)
    '14', //         03 EQ
    '6008', //       04 PUSH1 @frame
    '57', //         06 JUMPI
    '00', //         07 STOP
    '5b', //         08 frame: JUMPDEST
    '6002', //       09 PUSH1 0x02 (FRAMEPARAM mode)
    '600a', //       0b PUSH1 0x0a (TXPARAM current frame index)
    'b0', //         0d TXPARAM
    'b3', //         0e FRAMEPARAM
    '6001', //       0f PUSH1 1 (VERIFY)
    '14', //         11 EQ
    '6016', //       12 PUSH1 @verify
    '57', //         14 JUMPI
    '00', //         15 STOP
    '5b', //         16 verify: JUMPDEST
    '6008', //       17 PUSH1 0x08 (TXPARAM signature hash)
    'b0', //         19 TXPARAM
    '6000', //       1a PUSH1 0
    '54', //         1c SLOAD (keccak256(pk))
    `61${verifier.slice(-4).toLowerCase()}`, // 1d PUSH2 (LEANSPHINCS_VERIFIER, 0x81a3)
    'b4', //         20 HASCLAIM
    '6029', //       21 PUSH1 @approve
    '57', //         23 JUMPI
    '6000', //       24 PUSH1 0
    '6000', //       26 PUSH1 0
    'fd', //         28 REVERT
    '5b', //         29 approve: JUMPDEST
    '6006', //       2a PUSH1 0x06 (FRAMEPARAM allowed scope)
    '600a', //       2c PUSH1 0x0a (TXPARAM current frame index)
    'b0', //         2e TXPARAM
    'b3', //         2f FRAMEPARAM
    '6000', //       30 PUSH1 0
    '6000', //       32 PUSH1 0
    'aa', //         34 APPROVE
  ].join('');
}

export const ACCOUNT_RUNTIME = accountRuntime(LEANSPHINCS_VERIFIER);

/**
 * LeanMigrator runtime (migrator.geas): run as an EOA's EIP-7702 delegate in
 * a call from the EOA to itself with calldata keccak256(pk) || bytes32(template),
 * it stores the key hash in slot 0 and executes SETSELFDELEGATE(template),
 * which leaves the EOA with the ECDSA-disabled delegation 0xef0101 || template.
 */
export const MIGRATOR_RUNTIME = [
  '33', //   00 CALLER
  '30', //   01 ADDRESS
  '14', //   02 EQ
  '600b', // 03 PUSH1 @migrate
  '57', //   05 JUMPI
  '6000', // 06 PUSH1 0
  '6000', // 08 PUSH1 0
  'fd', //   0a REVERT
  '5b', //   0b migrate: JUMPDEST
  '6000', // 0c PUSH1 0
  '35', //   0e CALLDATALOAD (keccak256(pk))
  '6000', // 0f PUSH1 0
  '55', //   11 SSTORE
  '6020', // 12 PUSH1 32
  '35', //   14 CALLDATALOAD (template)
  'a7', //   15 SETSELFDELEGATE
].join('');

// The standard constructor for code without arguments: it returns the code
// that follows it. start is its own length plus anything before it.
function constructor(start) {
  const s = start.toString(16).padStart(2, '0');
  // PUSH1 start, CODESIZE, SUB, DUP1, PUSH1 start, PUSH0, CODECOPY, PUSH0, RETURN
  return `60${s}38038060${s}5f395ff3`;
}

const CONSTRUCTOR_LENGTH = 11;

export const ACCOUNT_TEMPLATE_INITCODE = `0x${constructor(
  CONSTRUCTOR_LENGTH,
)}${ACCOUNT_RUNTIME}`;
export const MIGRATOR_INITCODE = `0x${constructor(
  CONSTRUCTOR_LENGTH,
)}${MIGRATOR_RUNTIME}`;

/**
 * Initcode for an account carrying its own copy of the account code, with the
 * key hash already stored (spamoor's deploy mode). The wallet deploys one as a
 * canary to prove the chain accepts its signatures before migrating.
 *
 * @param {string} keyHash - keccak256(pk), 0x-prefixed 32 bytes.
 * @param {string} [runtime] - The account's code, without a 0x prefix.
 * @returns {string} The initcode.
 */
export function accountInitcode(keyHash, runtime = ACCOUNT_RUNTIME) {
  const key = hexToBytes(keyHash);
  if (key.length !== 32) {
    throw new Error('The key hash must be 32 bytes');
  }
  // PUSH32 key, PUSH1 0, SSTORE: 36 bytes before the constructor.
  const prefix = `7f${bytesToHex(key).slice(2)}600055`;
  return `0x${prefix}${constructor(36 + CONSTRUCTOR_LENGTH)}${runtime}`;
}

/**
 * The CREATE2 address of initcode deployed by the deterministic deployer.
 *
 * @param {string} initcode - The initcode.
 * @param {string} [salt] - The 32-byte salt.
 * @param {string} [deployer] - The deterministic deployer.
 * @returns {string} The lowercase address.
 */
export function create2Address(
  initcode,
  salt = CONTRACT_SALT,
  deployer = DETERMINISTIC_DEPLOYER,
) {
  const digest = keccak256(
    concatBytes(
      Uint8Array.of(0xff),
      hexToBytes(deployer),
      hexToBytes(salt),
      keccak256(hexToBytes(initcode)),
    ),
  );
  return bytesToHex(digest.subarray(12));
}

/**
 * The data of a call to the deterministic deployer.
 *
 * @param {string} initcode - The initcode.
 * @param {string} [salt] - The 32-byte salt.
 * @returns {string} salt || initcode.
 */
export function deployerCalldata(initcode, salt = CONTRACT_SALT) {
  return `${salt}${initcode.slice(2)}`;
}

export const ACCOUNT_TEMPLATE_ADDRESS = create2Address(
  ACCOUNT_TEMPLATE_INITCODE,
);
export const MIGRATOR_ADDRESS = create2Address(MIGRATOR_INITCODE);

export const ACCOUNT_RUNTIME_HEX = `0x${ACCOUNT_RUNTIME}`;
export const MIGRATOR_RUNTIME_HEX = `0x${MIGRATOR_RUNTIME}`;

/**
 * The calldata of a migrating EOA's call to itself.
 *
 * @param {string} keyHash - keccak256(pk).
 * @param {string} [template] - The account template.
 * @returns {string} keccak256(pk) || bytes32(template).
 */
export function migrateCalldata(keyHash, template = ACCOUNT_TEMPLATE_ADDRESS) {
  const key = hexToBytes(keyHash);
  const target = hexToBytes(template);
  if (key.length !== 32 || target.length !== 20) {
    throw new Error('Invalid migration calldata');
  }
  return `${bytesToHex(key)}${'00'.repeat(12)}${bytesToHex(target).slice(2)}`;
}

/**
 * The code a migrated account has: 0xef0101 || template.
 *
 * @param {string} [template] - The account template.
 * @returns {string} The delegation indicator.
 */
export function ecdsaDisabledDelegation(template = ACCOUNT_TEMPLATE_ADDRESS) {
  return `${ECDSA_DISABLED_PREFIX}${template.slice(2).toLowerCase()}`;
}

/**
 * The CREATE2 salt of a canary account for a key.
 *
 * @param {string} keyHash - keccak256(pk).
 * @returns {string} The salt.
 */
export function canarySalt(keyHash) {
  return bytesToHex(
    keccak256(
      concatBytes(
        new TextEncoder().encode('ecf-wallet/pq-canary/v1'),
        hexToBytes(keyHash),
      ),
    ),
  );
}

/**
 * Classifies an account's code for migration.
 *
 * @param {string} code - The account's code, from eth_getCode.
 * @param {string} [template] - The network's account template.
 * @returns {'eoa'|'delegated'|'migrated'|'foreign-ecdsa-disabled'|'contract'}
 * What the code means: no code, an EIP-7702 delegation (still ECDSA), this
 * wallet's migrated account, an ECDSA-disabled delegation to another
 * contract, or contract code.
 */
export function classifyAccountCode(code, template) {
  const normalized = (code || '0x').toLowerCase();
  if (normalized === '0x') {
    return 'eoa';
  }
  if (normalized.length === 48 && normalized.startsWith(DELEGATION_PREFIX)) {
    return 'delegated';
  }
  if (normalized === ecdsaDisabledDelegation(template)) {
    return 'migrated';
  }
  if (normalized.startsWith(ECDSA_DISABLED_PREFIX)) {
    return 'foreign-ecdsa-disabled';
  }
  return 'contract';
}

/**
 * Everything about post-quantum accounts that can differ between networks.
 *
 * @typedef {object} PostQuantumConfig
 * @property {string} verifier - The leanSPHINCS verifier.
 * @property {number} proofGas - The gas limit of a proof frame.
 * @property {string} deployer - The deterministic deployer.
 * @property {string} accountRuntime - The account's code, 0x-prefixed.
 * @property {{address: string, initcode: string, runtime: string, deployable: boolean}} template
 * The account template. It is deployable if its address is the one the
 * deployer gives it, rather than one the user entered.
 * @property {{address: string, initcode: string, runtime: string, deployable: boolean}} migrator
 * The migrator, likewise.
 * @property {Function} canaryInitcode - (keyHash) => a canary's initcode.
 */

/**
 * Builds a network's post-quantum configuration. Without settings it is the
 * one for hegota-devnet-0.
 *
 * @param {object} [settings] - The network's settings (see network-settings.js).
 * @param {string} [settings.verifier] - The leanSPHINCS verifier.
 * @param {number} [settings.proofGas] - The gas limit of a proof frame.
 * @param {string} [settings.deployer] - The deterministic deployer.
 * @param {string} [settings.template] - An already deployed account template.
 * @param {string} [settings.migrator] - An already deployed migrator.
 * @returns {PostQuantumConfig} The configuration.
 */
export function createPostQuantumConfig({
  verifier = LEANSPHINCS_VERIFIER,
  proofGas = LEANSPHINCS_PROOF_GAS,
  deployer = DETERMINISTIC_DEPLOYER,
  template,
  migrator,
} = {}) {
  const runtime = accountRuntime(verifier);
  const contract = (initcode, code, address) => {
    const derived = create2Address(initcode, CONTRACT_SALT, deployer);
    const used = address ? address.toLowerCase() : derived;
    return {
      address: used,
      initcode,
      runtime: code,
      deployable: used === derived,
    };
  };
  return Object.freeze({
    verifier: verifier.toLowerCase(),
    proofGas,
    deployer: deployer.toLowerCase(),
    accountRuntime: `0x${runtime}`,
    template: contract(
      `0x${constructor(CONSTRUCTOR_LENGTH)}${runtime}`,
      `0x${runtime}`,
      template,
    ),
    migrator: contract(MIGRATOR_INITCODE, MIGRATOR_RUNTIME_HEX, migrator),
    canaryInitcode: (keyHash) => accountInitcode(keyHash, runtime),
  });
}

export const DEFAULT_POST_QUANTUM_CONFIG = createPostQuantumConfig();
