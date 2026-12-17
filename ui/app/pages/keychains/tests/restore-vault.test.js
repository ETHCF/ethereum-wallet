import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';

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
});
