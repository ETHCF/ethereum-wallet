import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';
import { UnconnectedRestoreVaultPage as RestoreVaultPage } from '../restore-vault';

// How React writes SECRET_INPUT_PROPS to the DOM.
const SECRET = {
  spellcheck: 'false',
  autocomplete: 'off',
  autocorrect: 'off',
  autocapitalize: 'off',
};

function assertSecretField(field) {
  for (const [name, value] of Object.entries(SECRET)) {
    assert.equal(field.getAttribute(name), value, name);
  }
}

describe('RestoreVaultPage', function () {
  it('masks the seed phrase until asked, and never spell checks or autocompletes it', function () {
    const { container } = renderWithProvider(
      <RestoreVaultPage
        createNewVaultAndRestore={() => undefined}
        navigate={() => undefined}
      />,
      undefined,
      { t: (key) => key },
    );

    const masked = container.querySelector('input#seed-phrase');
    assert.equal(masked.getAttribute('type'), 'password');
    assertSecretField(masked);
    assert.equal(container.querySelectorAll('textarea').length, 0);

    fireEvent.click(
      container.querySelector('.first-time-flow__checkbox-container'),
    );
    assert.equal(container.querySelector('#seed-phrase'), null);
    assertSecretField(container.querySelector('textarea'));
  });

  describe('restoring', function () {
    const VALID = `${'abandon '.repeat(11)}about`;

    const fill = (seedPhrase, createNewVaultAndRestore) => {
      const navigate = sinon.spy();
      const result = renderWithProvider(
        <RestoreVaultPage
          createNewVaultAndRestore={createNewVaultAndRestore}
          leaveImportSeedScreenState={() => undefined}
          navigate={navigate}
        />,
        undefined,
        { t: (key) => key },
      );
      const type = (id, value) =>
        fireEvent.change(result.container.querySelector(id), {
          target: { value },
        });
      type('#seed-phrase', seedPhrase);
      type('#password', 'long-password');
      type('#confirm-password', 'long-password');
      return { ...result, navigate, restore: result.getByText('restore') };
    };

    it('refuses a phrase whose checksum is wrong', function () {
      const { getByText, restore } = fill('abandon '.repeat(12), sinon.spy());
      getByText('invalidSeedPhrase');
      assert.equal(restore.disabled, true);
    });

    it('says why it failed, and can be tried again', async function () {
      const create = sinon.stub().rejects(new Error('disk full'));
      const { findByText, queryByText, navigate, restore } = fill(
        VALID,
        create,
      );
      fireEvent.click(restore);
      await findByText('disk full');
      assert.equal(navigate.callCount, 0);
      assert.equal(restore.disabled, false);

      create.resolves();
      fireEvent.click(restore);
      await waitFor(() => assert.equal(navigate.callCount, 1));
      assert.equal(queryByText('disk full'), null);
    });
  });
});
