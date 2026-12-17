import assert from 'assert';
import React from 'react';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import SelectedAccount from '../selected-account.component';

describe('SelectedAccount Component', function () {
  it('should render checksummed address', function () {
    const { container } = renderWithProvider(
      <SelectedAccount
        selectedIdentity={{
          name: 'testName',
          address: '0x1b82543566f41a7db9a9a75fc933c340ffb55c9d',
        }}
      />,
      undefined,
      { t: () => undefined },
    );
    // Checksummed version of address is displayed
    assert.equal(
      container.querySelector('.selected-account__address').textContent,
      '0x1B82543566F41A7dB9a9a75fC933C340FFb55C9D',
    );
    assert.equal(
      container.querySelector('.selected-account__name').textContent,
      'testName',
    );
  });
});
