import PropTypes from 'prop-types';
import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { MIGRATION_STEPS } from '../../../../../../app/scripts/lib/pq/migration-steps';
import { useI18nContext } from '../../../../hooks/useI18nContext';
import {
  getSelectedIdentity,
  getSelectedPostQuantumAccount,
  getSelectedPostQuantumMigration,
  isPostQuantumMigrationAvailable,
} from '../../../../selectors';
import {
  completePostQuantumMigration,
  getPostQuantumMigrationInfo,
  hideModal,
  preparePostQuantumMigration,
} from '../../../../store/actions';
import Dialog from '../../../ui/dialog';
import Modal from '../../modal';

const shorten = (hex) => (hex ? `${hex.slice(0, 10)}…${hex.slice(-8)}` : '');

function stepState(step, progress) {
  if (!progress?.step) {
    return 'todo';
  }
  if (progress.step === 'done') {
    return 'done';
  }
  const current = MIGRATION_STEPS.indexOf(progress.step);
  const index = MIGRATION_STEPS.indexOf(step);
  if (index < current) {
    return 'done';
  }
  if (index === current) {
    if (progress.error) {
      return 'failed';
    }
    return progress.running ? 'running' : 'current';
  }
  return 'todo';
}

const STEP_LABELS = {
  preflight: 'postQuantumStepPreflight',
  contracts: 'postQuantumStepContracts',
  canary: 'postQuantumStepCanary',
  confirm: 'postQuantumStepConfirm',
  migrate: 'postQuantumStepMigrate',
  postflight: 'postQuantumStepPostflight',
};

export function PostQuantumMigrationSteps({ progress }) {
  const t = useI18nContext();
  return (
    <ol className="post-quantum-migration__steps">
      {MIGRATION_STEPS.map((step) => {
        const state = stepState(step, progress);
        return (
          <li
            key={step}
            data-testid={`post-quantum-step-${step}`}
            data-state={state}
            className={`post-quantum-migration__step post-quantum-migration__step--${state}`}
          >
            {t(STEP_LABELS[step])}
          </li>
        );
      })}
    </ol>
  );
}

PostQuantumMigrationSteps.propTypes = {
  progress: PropTypes.object,
};

export default function PostQuantumMigrationModal() {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const identity = useSelector(getSelectedIdentity);
  const progress = useSelector(getSelectedPostQuantumMigration);
  const record = useSelector(getSelectedPostQuantumAccount);
  const available = useSelector(isPostQuantumMigrationAvailable);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState('');

  const { address, name } = identity;

  useEffect(() => {
    let cancelled = false;
    if (!available) {
      return undefined;
    }
    // Deriving the key takes a few seconds the first time.
    dispatch(getPostQuantumMigrationInfo(address))
      .then((result) => !cancelled && setInfo(result))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [address, available, dispatch]);

  const run = useCallback(
    async (action) => {
      setBusy(true);
      setError(null);
      try {
        const result = await dispatch(action(address));
        if (result?.keyHash && result.address) {
          setInfo(result);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    },
    [address, dispatch],
  );

  const close = () => dispatch(hideModal());
  const migrated = Boolean(record?.migratedAt) || progress?.step === 'done';
  const ready = Boolean(progress?.ready) && !migrated;
  const running = busy || Boolean(progress?.running);
  const confirmed = confirmation.trim() === name;

  let submitText;
  let onSubmit;
  let submitDisabled = running || !info;
  if (migrated) {
    submitText = t('close');
    onSubmit = close;
    submitDisabled = false;
  } else if (ready) {
    submitText = t('postQuantumMigrateNow');
    onSubmit = () => run(completePostQuantumMigration);
    submitDisabled = submitDisabled || !confirmed;
  } else {
    submitText = t('postQuantumRunChecks');
    onSubmit = () => run(preparePostQuantumMigration);
  }

  return (
    <Modal
      headerText={t('postQuantumMigrate')}
      onClose={close}
      onSubmit={onSubmit}
      submitText={submitText}
      submitDisabled={submitDisabled}
      submitType={ready ? 'danger-primary' : 'primary'}
      onCancel={migrated ? undefined : close}
      cancelText={migrated ? undefined : t('cancel')}
      contentClass="post-quantum-migration"
    >
      <div className="post-quantum-migration__body">
        <p className="post-quantum-migration__intro">
          {t('postQuantumMigrateIntro', [name])}
        </p>

        {info ? (
          <dl className="post-quantum-migration__key">
            <dt>{t('postQuantumKey')}</dt>
            <dd data-testid="post-quantum-key-hash" title={info.keyHash}>
              {shorten(info.keyHash)}
            </dd>
            <dt>{t('postQuantumDerivation')}</dt>
            <dd>
              {info.hbkd.source === 'mnemonic'
                ? t('postQuantumDerivationMnemonic', [
                    String(info.hbkd.account),
                    info.fingerprint,
                  ])
                : t('postQuantumDerivationPrivateKey', [info.fingerprint])}
            </dd>
          </dl>
        ) : (
          !error && (
            <p className="post-quantum-migration__loading">
              {t('postQuantumDerivingKey')}
            </p>
          )
        )}

        <PostQuantumMigrationSteps progress={progress} />

        {error || progress?.error ? (
          <Dialog type="error" className="post-quantum-migration__error">
            {error || progress.error}
          </Dialog>
        ) : null}

        {migrated ? (
          <Dialog type="message" className="post-quantum-migration__done">
            {t('postQuantumMigrated')}
          </Dialog>
        ) : null}

        {ready ? (
          <div className="post-quantum-migration__confirm">
            <Dialog type="warning">{t('postQuantumIrreversible')}</Dialog>
            <label htmlFor="post-quantum-confirmation">
              {t('postQuantumTypeAccountName', [name])}
            </label>
            <input
              id="post-quantum-confirmation"
              data-testid="post-quantum-confirmation"
              className="post-quantum-migration__input"
              autoComplete="off"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
