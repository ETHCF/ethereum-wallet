import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import { CONFIRM_TRANSACTION_ROUTE } from '../../../helpers/constants/routes';
import { getSelectedPostQuantumMigration } from '../../../selectors';
import { hideModal, showModal } from '../../../store/actions';

const MODAL = 'POST_QUANTUM_MIGRATION';

/**
 * Moves the user between the migration's progress and the confirmation of
 * each transaction it proposes, which the user must approve: a proposed
 * transaction is opened for approval, and returning to the account page while
 * the migration still runs shows its progress again. Renders nothing.
 *
 * @returns {null} Nothing.
 */
export default function PostQuantumMigrationWatcher() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const progress = useSelector(getSelectedPostQuantumMigration);
  const awaitingId = progress?.awaitingApproval?.id;
  const awaitingTx = useSelector((state) =>
    awaitingId === undefined
      ? undefined
      : state.ecfWallet.unapprovedTxs?.[awaitingId],
  );
  const modalOpen = useSelector(
    (state) =>
      state.appState.modal?.open &&
      state.appState.modal.modalState?.name === MODAL,
  );

  useEffect(() => {
    if (awaitingTx) {
      dispatch(hideModal());
      navigate(`${CONFIRM_TRANSACTION_ROUTE}/${awaitingTx.id}`);
    }
  }, [awaitingTx, dispatch, navigate]);

  // Only on arriving at the account page, so closing the progress keeps it
  // closed.
  useEffect(() => {
    if (progress?.running && awaitingId === undefined && !modalOpen) {
      dispatch(showModal({ name: MODAL }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on mount only
  }, []);

  return null;
}
