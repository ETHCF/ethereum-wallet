import React, { useContext } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { I18nContext } from '../../../contexts/i18n';
import { canMigrateSelectedAccountToPostQuantum } from '../../../selectors';
import { showModal } from '../../../store/actions';

/**
 * Tells the user, at the bottom of the account page, that the selected
 * account can migrate to a post-quantum key on this network, and opens the
 * migration when clicked. Shown only where the migration is offered (see
 * canMigrateSelectedAccountToPostQuantum).
 *
 * @returns {React.ReactElement|null} The prompt, or nothing.
 */
export default function PostQuantumPrompt() {
  const t = useContext(I18nContext);
  const dispatch = useDispatch();
  const canMigrate = useSelector(canMigrateSelectedAccountToPostQuantum);

  if (!canMigrate) {
    return null;
  }

  return (
    <button
      type="button"
      className="post-quantum-prompt"
      data-testid="post-quantum-prompt"
      onClick={() => dispatch(showModal({ name: 'POST_QUANTUM_MIGRATION' }))}
    >
      <i className="fas fa-shield-alt" aria-hidden />
      <span>{t('postQuantumPrompt')}</span>
    </button>
  );
}
