import assert from 'assert';
import React from 'react';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import TransactionActivityLog from '../transaction-activity-log.component';

const activities = [
  {
    eventKey: 'transactionCreated',
    hash: '0xa',
    id: 1,
    timestamp: 1,
    value: '0x1',
  },
  {
    eventKey: 'transactionSubmitted',
    hash: '0xa',
    id: 1,
    timestamp: 2,
    value: '0x1',
  },
  {
    eventKey: 'transactionResubmitted',
    hash: '0x7d09d337fc6f5d6fe2dbf3a6988d69532deb0a82b665f9180b5a20db377eea87',
    id: 2,
    timestamp: 3,
    value: '0x1',
  },
  {
    eventKey: 'transactionCancelAttempted',
    hash: '0x7d09d337fc6f5d6fe2dbf3a6988d69532deb0a82b665f9180b5a20db377eea87',
    id: 3,
    timestamp: 4,
    value: '0x1',
  },
];

describe('TransactionActivityLog Component', function () {
  const render = (isEarliestNonce) =>
    renderWithProvider(
      <TransactionActivityLog
        activities={activities}
        className="test-class"
        inlineRetryIndex={2}
        inlineCancelIndex={3}
        nativeCurrency="ETH"
        onCancel={() => undefined}
        onRetry={() => undefined}
        primaryTransactionStatus="pending"
        isEarliestNonce={isEarliestNonce}
      />,
      undefined,
      { t: (str1, str2) => (str2 ? str1 + str2 : str1) },
    );

  it('should render inline retry and cancel buttons for earliest pending transaction', function () {
    const { container } = render(true);

    const root = container.firstChild;
    assert.ok(root.classList.contains('transaction-activity-log'));
    assert.ok(root.classList.contains('test-class'));
    assert.equal(
      container.querySelectorAll('.transaction-activity-log__action-link')
        .length,
      2,
    );
  });

  it('should not render inline retry and cancel buttons for newer pending transactions', function () {
    const { container } = render(false);

    const root = container.firstChild;
    assert.ok(root.classList.contains('transaction-activity-log'));
    assert.ok(root.classList.contains('test-class'));
    assert.equal(
      container.querySelectorAll('.transaction-activity-log__action-link')
        .length,
      0,
    );
  });
});
