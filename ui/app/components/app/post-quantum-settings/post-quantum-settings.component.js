import PropTypes from 'prop-types';
import React, { useContext } from 'react';

import { normalizeChainId } from '../../../../../app/scripts/controllers/network/chain-utils';
import { createPostQuantumConfig } from '../../../../../app/scripts/lib/pq/contracts';
import {
  DEFAULT_POST_QUANTUM_SETTINGS,
  canUsePostQuantum,
  getInvalidPostQuantumFields,
} from '../../../../../app/scripts/lib/pq/network-settings';
import { I18nContext } from '../../../contexts/i18n';
import TextField from '../../ui/text-field';

/**
 * Whether a network can be saved with these quantum settings.
 *
 * @param {object | null} [value] - The settings, or null for none.
 * @param {string} chainId - The network's chain ID.
 * @returns {boolean} Whether it can.
 */
export function isPostQuantumFormValid(value, chainId) {
  return (
    !value ||
    (canUsePostQuantum(chainId) &&
      getInvalidPostQuantumFields(value).length === 0)
  );
}

// The addresses used for contracts the user enters none for.
function getDerivedAddresses({ verifier, deployer }) {
  const invalid = getInvalidPostQuantumFields({ verifier, deployer });
  if (invalid.length) {
    return {};
  }
  const { template, migrator } = createPostQuantumConfig({
    verifier,
    deployer,
  });
  return { template: template.address, migrator: migrator.address };
}

/**
 * Marks a custom network as quantum resistant, and edits the addresses and gas
 * its chain uses.
 *
 * @param {object} props - The props.
 * @param {string} [props.chainId] - The network's chain ID.
 * @param {boolean} [props.locked] - Whether an account has already migrated
 * with the settings, so they cannot change.
 * @param {Function} props.onChange - Called with the new settings, or null.
 * @param {object | null} [props.value] - The settings, or null for none.
 * @returns {React.ReactElement} The settings.
 */
export default function PostQuantumSettings({
  chainId,
  locked = false,
  onChange,
  value = null,
}) {
  const t = useContext(I18nContext);
  const unavailable =
    Boolean(normalizeChainId(chainId)) && !canUsePostQuantum(chainId);
  const invalid = value ? getInvalidPostQuantumFields(value) : [];
  const derived = value ? getDerivedAddresses(value) : {};

  const renderField = (field, label, error) => (
    <TextField
      id={`post-quantum-${field}`}
      className="post-quantum-settings__field"
      type="text"
      dir="ltr"
      label={label}
      fullWidth
      margin="dense"
      disabled={locked}
      value={String(value[field] ?? '')}
      placeholder={derived[field]}
      error={invalid.includes(field) ? error : null}
      onChange={(event) =>
        onChange({ ...value, [field]: event.target.value.trim() })
      }
    />
  );

  return (
    <div className="post-quantum-settings">
      <label className="post-quantum-settings__toggle">
        <input
          type="checkbox"
          data-testid="post-quantum-network"
          checked={Boolean(value)}
          disabled={locked || (unavailable && !value)}
          onChange={(event) =>
            onChange(
              event.target.checked
                ? { ...DEFAULT_POST_QUANTUM_SETTINGS }
                : null,
            )
          }
        />
        {t('quantumResistantNetwork')}
      </label>
      {unavailable && (
        <div className="post-quantum-settings__note">
          {t('quantumResistantUnavailable')}
        </div>
      )}
      {value && (
        <>
          <div className="post-quantum-settings__note">
            {locked
              ? t('quantumSettingsLocked')
              : t('quantumResistantNetworkDescription')}
          </div>
          {renderField(
            'verifier',
            t('quantumVerifier'),
            t('quantumVerifierInvalid'),
          )}
          {renderField(
            'proofGas',
            t('quantumProofGas'),
            t('quantumProofGasInvalid'),
          )}
          {renderField(
            'deployer',
            t('quantumDeployer'),
            t('quantumAddressInvalid'),
          )}
          {renderField(
            'template',
            t('quantumTemplate'),
            t('quantumAddressInvalid'),
          )}
          {renderField(
            'migrator',
            t('quantumMigrator'),
            t('quantumAddressInvalid'),
          )}
          {!locked && (
            <button
              type="button"
              className="post-quantum-settings__reset"
              onClick={() => onChange({ ...DEFAULT_POST_QUANTUM_SETTINGS })}
            >
              {t('quantumResetDefaults')}
            </button>
          )}
        </>
      )}
    </div>
  );
}

PostQuantumSettings.propTypes = {
  chainId: PropTypes.string,
  locked: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  value: PropTypes.object,
};
