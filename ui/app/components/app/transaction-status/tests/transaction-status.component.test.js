import { fireEvent, render, screen } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import * as i18nHook from '../../../../hooks/useI18nContext';
import TransactionStatus from '../transaction-status.component';

describe('TransactionStatus Component', function () {
  before(function () {
    sinon.stub(i18nHook, 'useI18nContext').returns((str) => str.toUpperCase());
  });

  after(function () {
    sinon.restore();
  });

  it('should render CONFIRMED properly', function () {
    const { container } = render(
      <TransactionStatus status="confirmed" date="June 1" />,
    );

    assert.equal(container.textContent, 'June 1');
  });

  it('should render PENDING properly when status is APPROVED', async function () {
    const { container, getByText } = render(
      <TransactionStatus
        status="approved"
        isEarliestNonce
        error={{ message: 'test-title' }}
      />,
    );

    assert.equal(container.textContent, 'PENDING');
    fireEvent.mouseEnter(getByText('PENDING'));
    const tooltip = await screen.findByRole('tooltip');
    assert.equal(tooltip.textContent, 'test-title');
  });

  it('should render PENDING properly', function () {
    const { container } = render(
      <TransactionStatus date="June 1" status="submitted" isEarliestNonce />,
    );

    assert.equal(container.textContent, 'PENDING');
  });

  it('should render QUEUED properly', function () {
    const { container } = render(<TransactionStatus status="queued" />);

    assert.ok(
      container.querySelector('.transaction-status--queued'),
      'queued className not found',
    );
    assert.equal(container.textContent, 'QUEUED');
  });

  it('should render UNAPPROVED properly', function () {
    const { container } = render(<TransactionStatus status="unapproved" />);

    assert.ok(
      container.querySelector('.transaction-status--unapproved'),
      'unapproved className not found',
    );
    assert.equal(container.textContent, 'UNAPPROVED');
  });
});
