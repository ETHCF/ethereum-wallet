import { act, fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';
import ConfirmDecryptMessage from '../confirm-decrypt-message.component';

const ADDRESS = '0xd8f6a2ffb0fc5952d16c9768b71cfd35b6399aa5';

const store = configureMockStore()({
  ecfWallet: {
    network: '1',
    provider: { type: 'mainnet', ticker: 'ETH' },
    selectedAddress: ADDRESS,
    identities: { [ADDRESS]: { address: ADDRESS, name: 'Account 1' } },
    accounts: { [ADDRESS]: { address: ADDRESS, balance: '0x0' } },
    cachedBalances: {},
  },
  history: { mostRecentOverviewPage: '/' },
});

const flush = () => act(() => new Promise((resolve) => setImmediate(resolve)));

describe('ConfirmDecryptMessage', function () {
  const txData = {
    id: 1,
    msgParams: {
      from: ADDRESS,
      origin: 'https://example.com',
      data: 'ciphertext',
    },
  };

  const renderPage = (decryptMessageInline) =>
    renderWithProvider(
      <ConfirmDecryptMessage
        txData={txData}
        domainMetadata={{
          'https://example.com': { name: 'Example', icon: 'icon.png' },
        }}
        decryptMessage={sinon.stub().resolves()}
        cancelDecryptMessage={sinon.stub().resolves()}
        decryptMessageInline={decryptMessageInline}
      />,
      store,
      { t: (str) => str, pathname: '/' },
    );

  it('shows the encrypted message until it is decrypted inline', async function () {
    const { container } = renderPage(
      sinon.stub().resolves({ rawData: 'plaintext' }),
    );
    const text = () =>
      container.querySelector('.request-decrypt-message__message-text')
        .textContent;

    assert.equal(text(), 'ciphertext');
    assert.equal(
      container.querySelectorAll('.request-decrypt-message__message-copy')
        .length,
      0,
    );

    fireEvent.click(
      container.querySelector('.request-decrypt-message__message-lock'),
    );
    await flush();

    assert.equal(text(), 'plaintext');
    assert.equal(
      container.querySelectorAll('.request-decrypt-message__message-copy')
        .length,
      1,
    );
    assert.equal(
      container.querySelectorAll(
        '.request-decrypt-message__message-lock--pressed',
      ).length,
      2,
    );
  });

  it('shows the error when inline decryption fails', async function () {
    const { container } = renderPage(
      sinon.stub().resolves({ error: 'bad key' }),
    );

    fireEvent.click(
      container.querySelector('.request-decrypt-message__message-lock'),
    );
    await flush();

    assert.equal(
      container.querySelector('.request-decrypt-message__message-text')
        .textContent,
      'decryptInlineError',
    );
    assert.equal(
      container.querySelectorAll('.request-decrypt-message__message-copy')
        .length,
      0,
    );
  });
});
