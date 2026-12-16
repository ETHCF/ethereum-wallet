import PropTypes from 'prop-types';
import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { MIGRATION_STEPS } from '../../../../../../app/scripts/lib/pq/migration-steps';
import { useI18nContext } from '../../../../hooks/useI18nContext';
import {
  getSelectedIdentity,
  getSelectedPostQuantumAccount,
  getSelectedPostQuantumMigration,
  isPostQuantumCanaryEnabled,
  isPostQuantumMigrationAvailable,
} from '../../../../selectors';
import {
  completePostQuantumMigration,
  getPostQuantumMigrationInfo,
  hideModal,
  preparePostQuantumMigration,
} from '../../../../store/actions';
import Dialog from '../../../ui/dialog';
import Spinner from '../../../ui/spinner';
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

// What the background is doing within a step (progress.detail).
const DETAIL_LABELS = {
  checkingKey: 'postQuantumDetailCheckingKey',
  checkingContracts: 'postQuantumDetailCheckingContracts',
  deployingContract: 'postQuantumDetailDeployingContract',
  checkingCanary: 'postQuantumDetailCheckingCanary',
  deployingCanary: 'postQuantumDetailDeployingCanary',
  fundingCanary: 'postQuantumDetailFundingCanary',
  signingCanary: 'postQuantumDetailSigningCanary',
  confirmingCanary: 'postQuantumDetailConfirmingCanary',
  sendingMigration: 'postQuantumDetailSendingMigration',
  checkingMigration: 'postQuantumDetailCheckingMigration',
  sendingFirstTransaction: 'postQuantumDetailSendingFirstTransaction',
};

/**
 * The progress to show. Until the background reports a run the user just
 * started (its first update can wait behind the key check, which keeps the
 * background busy for a few seconds), the run's first step is shown running.
 *
 * @param {object} [progress] - The background's progress.
 * @param {string} [starting] - 'prepare' or 'complete' while the UI waits for
 * a run it started.
 * @returns {object | undefined} The progress to show.
 */
export function displayedProgress(progress, starting) {
  if (!starting || progress?.running) {
    return progress;
  }
  return {
    ...progress,
    step: starting === 'complete' ? 'confirm' : 'preflight',
    running: true,
    detail: 'checkingKey',
    error: undefined,
  };
}

const STEP_LABELS = {
  preflight: 'postQuantumStepPreflight',
  contracts: 'postQuantumStepContracts',
  canary: 'postQuantumStepCanary',
  confirm: 'postQuantumStepConfirm',
  migrate: 'postQuantumStepMigrate',
  postflight: 'postQuantumStepPostflight',
};

const STEP_ICONS = {
  done: '✓',
  failed: '✕',
  current: '›',
  todo: '·',
};

export function PostQuantumMigrationSteps({ progress, canary = true }) {
  const t = useI18nContext();
  // The canary step shows when the setting is on or a run is using it.
  const steps = MIGRATION_STEPS.filter(
    (step) =>
      step !== 'canary' ||
      canary ||
      progress?.step === 'canary' ||
      Boolean(progress?.canaryTransaction),
  );
  return (
    <ol className="post-quantum-migration__steps">
      {steps.map((step) => {
        const state = stepState(step, progress);
        return (
          <li
            key={step}
            data-testid={`post-quantum-step-${step}`}
            data-state={state}
            className={`post-quantum-migration__step post-quantum-migration__step--${state}`}
          >
            <span className="post-quantum-migration__step-icon" aria-hidden>
              {state === 'running' ? (
                <Spinner className="post-quantum-migration__spinner" />
              ) : (
                STEP_ICONS[state]
              )}
            </span>
            <span>{t(STEP_LABELS[step])}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function PostQuantumMigrationStatus({ progress }) {
  const t = useI18nContext();
  if (!progress?.running) {
    return null;
  }
  return (
    <div
      className="post-quantum-migration__status"
      data-testid="post-quantum-status"
      role="status"
      aria-live="polite"
    >
      <Spinner className="post-quantum-migration__spinner" />
      <div>
        <p>
          {t(
            progress.awaitingApproval
              ? 'postQuantumAwaitingApproval'
              : (DETAIL_LABELS[progress.detail] ?? 'postQuantumRunningChecks'),
          )}
        </p>
        <p className="post-quantum-migration__hint">
          {t('postQuantumTakesTime')}
        </p>
      </div>
    </div>
  );
}

PostQuantumMigrationStatus.propTypes = {
  progress: PropTypes.object,
};

PostQuantumMigrationSteps.propTypes = {
  progress: PropTypes.object,
  canary: PropTypes.bool,
};

export default function PostQuantumMigrationModal() {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const identity = useSelector(getSelectedIdentity);
  const reported = useSelector(getSelectedPostQuantumMigration);
  const [starting, setStarting] = useState(null);
  const progress = displayedProgress(reported, starting);
  const record = useSelector(getSelectedPostQuantumAccount);
  const available = useSelector(isPostQuantumMigrationAvailable);
  const canary = useSelector(isPostQuantumCanaryEnabled);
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
    async (action, kind) => {
      setBusy(true);
      setStarting(kind);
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
        setStarting(null);
      }
    },
    [address, dispatch],
  );

  const close = () => dispatch(hideModal());
  const migrated = Boolean(record?.migratedAt) || progress?.step === 'done';
  const running = busy || Boolean(progress?.running);
  const ready = Boolean(progress?.ready) && !migrated && !running;
  const confirmed = confirmation.trim() === name;

  let submitText;
  let onSubmit;
  let submitDisabled = running || info?.address !== address || !available;
  if (migrated) {
    submitText = t('close');
    onSubmit = close;
    submitDisabled = false;
  } else if (ready) {
    submitText = t('postQuantumMigrateNow');
    onSubmit = () => run(completePostQuantumMigration, 'complete');
    submitDisabled = submitDisabled || !confirmed;
  } else if (running) {
    // The safety checks run from preflight to canary; a migration re-checks
    // from the confirm step on.
    submitText = t(
      MIGRATION_STEPS.indexOf(progress?.step) >=
        MIGRATION_STEPS.indexOf('confirm')
        ? 'postQuantumMigrating'
        : 'postQuantumRunningChecks',
    );
    onSubmit = () => undefined;
  } else {
    submitText = t('postQuantumRunChecks');
    onSubmit = () => run(preparePostQuantumMigration, 'prepare');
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
        <p>{t('postQuantumSingleDevice')}</p>

        {info ? (
          <dl className="post-quantum-migration__key">
            <dt>{t('postQuantumKey')}</dt>
            <dd data-testid="post-quantum-key-hash" title={info.keyHash}>
              {shorten(info.keyHash)}
            </dd>
            <dt>{t('postQuantumDerivation')}</dt>
            <dd>
              {t('postQuantumDerivationMnemonic', [
                String(info.hbkd.account),
                info.fingerprint,
              ])}
            </dd>
          </dl>
        ) : (
          !error && (
            <p className="post-quantum-migration__loading">
              {t('postQuantumDerivingKey')}
            </p>
          )
        )}

        <PostQuantumMigrationSteps progress={progress} canary={canary} />
        <PostQuantumMigrationStatus progress={progress} />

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
