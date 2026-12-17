import { screen } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import TransactionListItemDetails from '../transaction-list-item-details.component';

const TX_PARAMS = {
  from: '0x1',
  gas: '0x5208',
  gasPrice: '0x3b9aca00',
  nonce: '0xa4',
  to: '0x2',
  value: '0x2386f26fc10000',
};

const store = configureMockStore()({
  ecfWallet: {
    network: '1',
    provider: { type: 'mainnet', ticker: 'ETH' },
    nativeCurrency: 'ETH',
    currentCurrency: 'usd',
    conversionRate: 1000,
    preferences: { useNativeCurrencyAsPrimaryCurrency: true },
  },
});

function render({ hash, ...groupProps } = {}, props = {}) {
  const transaction = {
    // Its creation, which the activity log lists.
    history: [{ id: 1, time: 1600000000000, txParams: TX_PARAMS }],
    id: 1,
    status: 'confirmed',
    hash,
    txParams: TX_PARAMS,
  };
  const transactionGroup = {
    transactions: [transaction],
    primaryTransaction: transaction,
    initialTransaction: transaction,
    ...groupProps,
  };

  return renderWithProvider(
    <TransactionListItemDetails
      title="Test Transaction Details"
      onClose={() => undefined}
      recipientAddress="0x1"
      senderAddress="0x2"
      tryReverseResolveAddress={() => undefined}
      transactionGroup={transactionGroup}
      senderNickname="sender-nickname"
      recipientNickname="recipient-nickname"
      {...props}
    />,
    store,
    { t: (str1, str2) => (str2 ? str1 + str2 : str1) },
  );
}

// The details show in a popover, which is portalled out of the render
// container, so the queries below look through the whole document.
const headerButtons = (page) => [
  ...page.querySelectorAll(
    '.transaction-list-item-details__header-buttons button',
  ),
];

// The copy button shows an icon, the block explorer button an image.
const copyTxIdButton = (page) =>
  headerButtons(page).find((button) => button.querySelector('svg'));
const explorerButton = (page) =>
  headerButtons(page).find((button) =>
    button.querySelector('img[src="/images/arrow-popout.svg"]'),
  );

describe('TransactionListItemDetails Component', function () {
  it('should render properly', function () {
    const { baseElement: page } = render();
    const details = page.querySelector('.transaction-list-item-details');

    assert.ok(details);
    assert.equal(headerButtons(page).length, 2);
    assert.ok(copyTxIdButton(page));
    assert.ok(explorerButton(page));
    assert.equal(details.querySelectorAll('.sender-to-recipient').length, 1);
    assert.equal(
      details.querySelectorAll(
        '.transaction-breakdown.transaction-list-item-details__transaction-breakdown',
      ).length,
      1,
    );
    assert.equal(
      details.querySelectorAll(
        '.transaction-activity-log.transaction-list-item-details__transaction-activity-log',
      ).length,
      1,
    );
  });

  it('should render a retry button', function () {
    const { baseElement: page } = render(
      { nonce: '0xa4', hasRetried: false, hasCancelled: false },
      { showSpeedUp: true },
    );

    assert.ok(page.querySelector('.transaction-list-item-details'));
    assert.equal(headerButtons(page).length, 3);
    assert.ok(screen.getByText('speedUp').closest('button'));
    assert.ok(copyTxIdButton(page));
  });

  it('should disable the Copy Tx ID and View In Etherscan buttons when tx hash is missing', function () {
    const { baseElement: page } = render();

    assert.ok(page.querySelector('.transaction-list-item-details'));
    assert.strictEqual(copyTxIdButton(page).disabled, true);
    assert.strictEqual(explorerButton(page).disabled, true);
  });

  it('should render functional Copy Tx ID and View In Etherscan buttons when tx hash exists', function () {
    const { baseElement: page } = render({ hash: '0xaa' });

    assert.ok(page.querySelector('.transaction-list-item-details'));
    assert.strictEqual(copyTxIdButton(page).disabled, false);
    assert.strictEqual(explorerButton(page).disabled, false);
  });
});
