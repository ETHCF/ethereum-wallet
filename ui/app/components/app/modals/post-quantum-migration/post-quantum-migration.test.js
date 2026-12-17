import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import PostQuantumMigrationModal from '.';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import {
  canMigrateSelectedAccountToPostQuantum,
  getPostQuantumAddresses,
  getSelectedPostQuantumAccount,
  isPostQuantumMigrationAvailable,
  isPostQuantumNetwork,
} from '../../../../selectors';
import * as actions from '../../../../store/actions';
import AccountOptionsMenu from '../../menu-bar/account-options-menu';
import { displayedProgress } from './post-quantum-migration.component';

const ACCOUNT = '0x0dcd5d886577d5081b0c52e242ef29e70be3e7bc';
const KEY_HASH = `0x${'ab'.repeat(32)}`;

function walletState(overrides = {}) {
  return {
    ecfWallet: {
      network: '705632405',
      provider: { type: 'hegota-devnet-0' },
      useHegotaPostQuantum: true,
      selectedAddress: ACCOUNT,
      identities: { [ACCOUNT]: { address: ACCOUNT, name: 'Account 1' } },
      keyrings: [{ type: 'HD Key Tree', accounts: [ACCOUNT] }],
      frequentRpcListDetail: [],
      postQuantumAccounts: {},
      postQuantumMigration: {},
      ...overrides,
    },
  };
}

const info = (progress) => ({
  address: ACCOUNT,
  accountCode: 'eoa',
  keyHash: KEY_HASH,
  fingerprint: 'aa1ad82d',
  hbkd: { source: 'mnemonic', account: 0 },
  progress,
});

describe('Post-quantum migration', function () {
  describe('availability', function () {
    it('is offered only for mnemonic-backed accounts on the Hegota devnet with the setting on', function () {
      assert.equal(canMigrateSelectedAccountToPostQuantum(walletState()), true);
      assert.equal(
        canMigrateSelectedAccountToPostQuantum(
          walletState({
            keyrings: [{ type: 'Simple Key Pair', accounts: [ACCOUNT] }],
          }),
        ),
        false,
      );
    });

    it('is not offered with the setting off, on another network, for hardware accounts or once migrated', function () {
      const cases = [
        { useHegotaPostQuantum: false },
        { provider: { type: 'sepolia' } },
        { keyrings: [{ type: 'Ledger Hardware', accounts: [ACCOUNT] }] },
        {
          postQuantumAccounts: {
            '0x2a0f1895': { [ACCOUNT]: { migratedAt: 1, keyHash: KEY_HASH } },
          },
        },
      ];
      for (const overrides of cases) {
        assert.equal(
          canMigrateSelectedAccountToPostQuantum(walletState(overrides)),
          false,
          JSON.stringify(overrides),
        );
      }
    });

    it('finds the record of a migrated account on the post-quantum network, with or without the setting', function () {
      const record = { migratedAt: 1, keyHash: KEY_HASH };
      const migrated = {
        postQuantumAccounts: { '0x2a0f1895': { [ACCOUNT]: record } },
      };
      assert.deepEqual(
        getSelectedPostQuantumAccount(walletState(migrated)),
        record,
      );
      assert.deepEqual(
        getSelectedPostQuantumAccount(
          walletState({ ...migrated, useHegotaPostQuantum: false }),
        ),
        record,
      );
      assert.equal(
        getSelectedPostQuantumAccount(
          walletState({ ...migrated, provider: { type: 'sepolia' } }),
        ),
        undefined,
      );
      assert.equal(
        isPostQuantumNetwork(walletState({ provider: { type: 'mainnet' } })),
        false,
      );
      assert.equal(
        isPostQuantumNetwork(walletState({ useHegotaPostQuantum: false })),
        true,
      );
      assert.equal(
        isPostQuantumMigrationAvailable(
          walletState({ useHegotaPostQuantum: false }),
        ),
        false,
      );
    });

    it('lists the migrated accounts on the post-quantum network only', function () {
      const other = '0x2222222222222222222222222222222222222222';
      const accounts = {
        postQuantumAccounts: {
          '0x2a0f1895': {
            [ACCOUNT]: { migratedAt: 1, keyHash: KEY_HASH },
            [other]: { signatures: 3 },
          },
        },
      };
      assert.deepEqual(getPostQuantumAddresses(walletState(accounts)), [
        ACCOUNT,
      ]);
      assert.deepEqual(
        getPostQuantumAddresses(
          walletState({ ...accounts, provider: { type: 'sepolia' } }),
        ),
        [],
      );
    });

    it('adds a menu item that opens the migration', function () {
      const store = configureMockStore([thunk])(walletState());
      const { getByTestId } = renderWithProvider(
        <MemoryRouter>
          <AccountOptionsMenu
            anchorElement={document.body}
            onClose={() => undefined}
          />
        </MemoryRouter>,
        store,
      );
      fireEvent.click(getByTestId('account-options-menu__post-quantum'));
      assert.deepEqual(store.getActions()[0].payload, {
        name: 'POST_QUANTUM_MIGRATION',
      });
    });
  });

  describe('the modal', function () {
    let background;

    beforeEach(function () {
      background = {
        getPostQuantumMigrationInfo: sinon
          .stub()
          .callsFake((_address, cb) => cb(null, info())),
        preparePostQuantumMigration: sinon
          .stub()
          .callsFake((_address, cb) =>
            cb(null, info({ step: 'confirm', ready: true, keyHash: KEY_HASH })),
          ),
        completePostQuantumMigration: sinon
          .stub()
          .callsFake((_address, cb) => cb(null, { keyHash: KEY_HASH })),
        getState: sinon.stub().callsFake((cb) => cb(null, {})),
      };
      actions._setBackgroundConnection(background);
    });

    const render = (overrides) =>
      renderWithProvider(
        <PostQuantumMigrationModal />,
        configureMockStore([thunk])(walletState(overrides)),
      );

    it('shows the key and runs the safety checks first', async function () {
      const { findByTestId, getByText } = render();
      assert.equal(
        (await findByTestId('post-quantum-key-hash')).getAttribute('title'),
        KEY_HASH,
      );
      fireEvent.click(getByText('[postQuantumRunChecks]'));
      await waitFor(() =>
        assert.ok(background.preparePostQuantumMigration.calledOnce),
      );
      assert.equal(
        background.preparePostQuantumMigration.firstCall.args[0],
        ACCOUNT,
      );
      assert.equal(background.completePostQuantumMigration.called, false);
    });

    it('lists the canary step when the setting is on', async function () {
      const { findByTestId, getByTestId } = render({
        usePostQuantumCanary: true,
      });
      await findByTestId('post-quantum-key-hash');
      assert.equal(getByTestId('post-quantum-step-canary').tagName, 'LI');
    });

    it('migrates only after the checks passed and the account name is typed', async function () {
      const { findByTestId, getByTestId, queryByTestId, container } = render({
        postQuantumMigration: {
          [ACCOUNT]: { step: 'confirm', ready: true, keyHash: KEY_HASH },
        },
      });
      await findByTestId('post-quantum-key-hash');
      assert.equal(
        getByTestId('post-quantum-step-contracts').getAttribute('data-state'),
        'done',
      );
      // The canary setting is off and these checks ran without one.
      assert.equal(queryByTestId('post-quantum-step-canary'), null);
      const migrateButton = () =>
        [
          ...container.querySelectorAll(
            'button.modal-container__footer-button',
          ),
        ].pop();
      const type = (value) =>
        fireEvent.change(getByTestId('post-quantum-confirmation'), {
          target: { value },
        });

      assert.equal(migrateButton().textContent, '[postQuantumMigrateNow]');
      assert.equal(migrateButton().disabled, true);
      type('Account 2');
      assert.equal(migrateButton().disabled, true);
      type('Account 1');
      assert.equal(migrateButton().disabled, false);

      fireEvent.click(migrateButton());
      await waitFor(() =>
        assert.ok(background.completePostQuantumMigration.calledOnce),
      );
      assert.equal(
        background.completePostQuantumMigration.firstCall.args[0],
        ACCOUNT,
      );
    });

    it('shows the checks running, with a status line, as soon as they are started', async function () {
      // The background answers only when the checks end.
      background.preparePostQuantumMigration = sinon.stub();
      const { findByTestId, getByText, getByTestId } = render();
      await findByTestId('post-quantum-key-hash');
      fireEvent.click(getByText('[postQuantumRunChecks]'));
      await findByTestId('post-quantum-status');
      assert.equal(
        getByTestId('post-quantum-step-preflight').getAttribute('data-state'),
        'running',
      );
      assert.ok(getByText('[postQuantumDetailCheckingKey]'));
      assert.ok(getByText('[postQuantumTakesTime]'));
      const button = getByText('[postQuantumRunningChecks]').closest('button');
      assert.equal(button.disabled, true);
    });

    it('shows what the background is doing within a step', async function () {
      const { findByTestId, getByTestId, getByText } = render({
        postQuantumMigration: {
          [ACCOUNT]: {
            step: 'canary',
            running: true,
            detail: 'confirmingCanary',
          },
        },
      });
      await findByTestId('post-quantum-key-hash');
      assert.equal(
        getByTestId('post-quantum-step-preflight').getAttribute('data-state'),
        'done',
      );
      assert.equal(
        getByTestId('post-quantum-step-canary').getAttribute('data-state'),
        'running',
      );
      assert.ok(
        getByTestId('post-quantum-step-canary').querySelector('.spinner'),
      );
      assert.ok(getByText('[postQuantumDetailConfirmingCanary]'));
    });

    it('shows the migration running, not the safety checks again, after Migrate is clicked', async function () {
      // The background answers only when the migration ends.
      background.completePostQuantumMigration = sinon.stub();
      const { findByTestId, getByTestId, queryByTestId, container } = render({
        postQuantumMigration: {
          [ACCOUNT]: { step: 'confirm', ready: true, keyHash: KEY_HASH },
        },
      });
      await findByTestId('post-quantum-key-hash');
      fireEvent.change(getByTestId('post-quantum-confirmation'), {
        target: { value: 'Account 1' },
      });
      const button = () =>
        [
          ...container.querySelectorAll(
            'button.modal-container__footer-button',
          ),
        ].pop();
      fireEvent.click(button());
      await waitFor(() =>
        assert.equal(button().textContent, '[postQuantumMigrating]'),
      );
      assert.equal(button().disabled, true);
      assert.ok(getByTestId('post-quantum-status'));
      assert.equal(
        container.textContent.includes('[postQuantumRunChecks]'),
        false,
      );
      assert.equal(queryByTestId('post-quantum-confirmation'), null);

      // As the background reports the migration step, it stays "Migrating".
      const progress = displayedProgress(
        {
          step: 'migrate',
          running: true,
          detail: 'sendingMigration',
        },
        'complete',
      );
      assert.equal(progress.step, 'migrate');
      assert.equal(progress.detail, 'sendingMigration');
    });

    it('says when it is waiting for the user to approve a transaction', async function () {
      const { findByTestId, getByText } = render({
        postQuantumMigration: {
          [ACCOUNT]: {
            step: 'canary',
            running: true,
            detail: 'fundingCanary',
            awaitingApproval: {
              id: 3,
              purpose: 'postQuantumPurposeFundCanary',
            },
          },
        },
      });
      await findByTestId('post-quantum-status');
      assert.ok(getByText('[postQuantumAwaitingApproval]'));
    });

    it('shows where a failed step stopped', async function () {
      const { findByTestId, getByTestId, getByText } = render({
        postQuantumMigration: {
          [ACCOUNT]: {
            step: 'canary',
            error: 'The chain did not accept a transaction',
          },
        },
      });
      await findByTestId('post-quantum-key-hash');
      assert.equal(
        getByTestId('post-quantum-step-canary').getAttribute('data-state'),
        'failed',
      );
      assert.ok(getByText('The chain did not accept a transaction'));
      assert.ok(getByText('[postQuantumRunChecks]'));
    });
  });
});
