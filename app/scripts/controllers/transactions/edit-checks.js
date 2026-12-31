import { decodeCall } from '../../lib/security-checks';

/**
 * The confirmation's alerts describe who receives funds or permissions. A
 * change to those at approval time would skip that review, so it is refused.
 * Amounts may change, for example with a custom spending limit.
 *
 * @param {object} [stored] - The stored txMeta.
 * @param {object} updated - The txMeta as approved by the user.
 */
export function assertSameCounterparties(stored, updated) {
  if (!stored) {
    return;
  }
  const parties = ({ txParams: { to, data } }) => {
    const call = decodeCall(data);
    return [to, call?.recipient, call?.spender].map((address) =>
      address?.toLowerCase(),
    );
  };
  if (
    parties(stored).some(
      (address, index) => address !== parties(updated)[index],
    )
  ) {
    throw new Error(
      'The transaction recipient changed after it was reviewed. Review it again.',
    );
  }
}

/**
 * A custom spending limit may change only the amount an approval grants.
 * Every other byte of the reviewed call, including calldata after its
 * arguments, must stay as reviewed, so an edit cannot change what the
 * approval means without the review that produced its alerts.
 *
 * @param {object} stored - The stored txMeta.
 * @param {object} updated - The txMeta as edited by the user.
 */
export function assertOnlyApprovalAmountChanged(stored, updated) {
  const before = stored.txParams.data?.toLowerCase();
  const after = updated.txParams.data?.toLowerCase();
  const kind = decodeCall(before)?.kind;
  if (before === after || (kind !== 'approve' && kind !== 'approveAll')) {
    return;
  }
  // approve(spender, amount), the only call whose limit the user can edit:
  // the amount is the second argument word.
  const amountStart = 2 + 8 + 64;
  const amountEnd = amountStart + 64;
  if (
    before.slice(2, 10) !== '095ea7b3' ||
    after?.length !== before.length ||
    after.slice(0, amountStart) !== before.slice(0, amountStart) ||
    after.slice(amountEnd) !== before.slice(amountEnd) ||
    decodeCall(after)?.malformed !== false
  ) {
    throw new Error(
      'Only the spending limit of an approval can change after it was reviewed. Review it again.',
    );
  }
}
