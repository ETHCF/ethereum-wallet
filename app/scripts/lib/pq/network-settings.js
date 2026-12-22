/**
 * The post-quantum settings of a custom network: which addresses and gas its
 * chain uses for the leanSPHINCS accounts this wallet supports.
 */
import {
  getBuiltInNetworkType,
  normalizeChainId,
} from '../../controllers/network/chain-utils';
import {
  BUILT_IN_NETWORKS,
  isPostQuantumChainId,
} from '../../controllers/network/enums';
import { createPostQuantumConfig, DETERMINISTIC_DEPLOYER } from './contracts';
import {
  LEANSPHINCS_PROOF_GAS,
  LEANSPHINCS_VERIFIER,
} from './frame-transaction';

// Leaves room for the rest of the transaction under the protocol's gas cap.
export const MAX_PROOF_GAS = 10000000;

export const DEFAULT_POST_QUANTUM_SETTINGS = Object.freeze({
  verifier: LEANSPHINCS_VERIFIER,
  proofGas: LEANSPHINCS_PROOF_GAS,
  deployer: DETERMINISTIC_DEPLOYER,
  // Empty: the address the deployer gives the contract.
  template: '',
  migrator: '',
});

const isAddress = (value) =>
  typeof value === 'string' &&
  /^0x[0-9a-f]{40}$/iu.test(value) &&
  BigInt(value) > 0n;

const VALIDATORS = {
  // The account code holds the verifier as a two-byte push.
  verifier: (value) => isAddress(value) && BigInt(value) <= 0xffffn,
  proofGas: (value) =>
    /^[0-9]+$/u.test(String(value)) &&
    Number(value) > 0 &&
    Number(value) <= MAX_PROOF_GAS,
  deployer: isAddress,
  template: (value) => value === '' || isAddress(value),
  migrator: (value) => value === '' || isAddress(value),
};

/**
 * Finds the settings that cannot be used.
 *
 * @param {object} settings - The settings, as entered.
 * @returns {string[]} The names of the invalid fields.
 */
export function getInvalidPostQuantumFields(settings) {
  return Object.keys(VALIDATORS).filter(
    (field) =>
      !VALIDATORS[field](
        settings?.[field] ?? DEFAULT_POST_QUANTUM_SETTINGS[field],
      ),
  );
}

/**
 * Whether a custom network with this chain ID may have post-quantum accounts.
 * A migration on a node that uses a public chain's ID, such as a local fork of
 * mainnet, could be replayed on that chain, where it would not work.
 *
 * @param {string} chainId - The chain ID.
 * @returns {boolean} Whether it may.
 */
export function canUsePostQuantum(chainId) {
  const normalized = normalizeChainId(chainId);
  return (
    Boolean(normalized) &&
    (!getBuiltInNetworkType(normalized) || isPostQuantumChainId(normalized))
  );
}

/**
 * Validates settings and gives them the form they are saved in.
 *
 * @param {object} settings - The settings, as entered.
 * @param {string} chainId - The network's chain ID.
 * @returns {object} The settings to save.
 */
export function normalizePostQuantumSettings(settings, chainId) {
  if (!canUsePostQuantum(chainId)) {
    throw new Error(
      `Chain ${chainId} is a public network without quantum-resistant accounts`,
    );
  }
  const invalid = getInvalidPostQuantumFields(settings);
  if (invalid.length) {
    throw new Error(`Invalid quantum settings: ${invalid.join(', ')}`);
  }
  const merged = { ...DEFAULT_POST_QUANTUM_SETTINGS };
  for (const field of Object.keys(merged)) {
    const value = settings[field] ?? merged[field];
    merged[field] =
      field === 'proofGas' ? Number(value) : String(value).toLowerCase();
  }
  return merged;
}

/**
 * The post-quantum settings of the selected network. They belong to the saved
 * network rather than to its chain ID, which two custom networks may share.
 *
 * @param {object} provider - The selected provider.
 * @param {object[]} [customNetworks] - The saved custom networks.
 * @returns {{settings: object, custom: boolean, chainId: string} | undefined}
 * The settings, whether the user entered them for this network, and its chain
 * ID; undefined if the network has no post-quantum accounts.
 */
export function getPostQuantumNetwork(provider, customNetworks = []) {
  const builtIn = BUILT_IN_NETWORKS[provider?.type];
  if (builtIn) {
    return builtIn.postQuantum === true
      ? { settings: {}, custom: false, chainId: builtIn.chainId }
      : undefined;
  }
  if (provider?.type !== 'rpc') {
    return undefined;
  }
  const chainId = normalizeChainId(provider.chainId);
  const entry = customNetworks.find(
    (network) =>
      network.rpcUrl === provider.rpcTarget &&
      normalizeChainId(network.chainId) === chainId,
  );
  if (entry?.postQuantum && canUsePostQuantum(chainId)) {
    return { settings: entry.postQuantum, custom: true, chainId };
  }
  // The user's own RPC for a built-in post-quantum chain.
  return isPostQuantumChainId(chainId)
    ? { settings: {}, custom: false, chainId }
    : undefined;
}

/**
 * Whether an account has migrated on a custom network with its present
 * settings. The wallet recognizes the account by them, so they must stay.
 *
 * @param {object} network - The saved network.
 * @param {object} [postQuantumAccounts] - The migration records, by chain ID.
 * @returns {boolean} Whether one has.
 */
export function hasMigratedAccounts(network, postQuantumAccounts) {
  const records = Object.values(
    postQuantumAccounts?.[normalizeChainId(network?.chainId)] ?? {},
  ).filter((record) => record?.migratedAt);
  if (!network?.postQuantum || records.length === 0) {
    return false;
  }
  const { address } = createPostQuantumConfig(network.postQuantum).template;
  return records.some(({ template }) => template === address);
}
