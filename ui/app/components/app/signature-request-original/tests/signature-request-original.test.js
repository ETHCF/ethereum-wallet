import { act, fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import sinon from 'sinon';

import SignatureRequestOriginal from '..';
import { MESSAGE_TYPE } from '../../../../../../app/scripts/lib/enums';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import { describePersonalMessage } from '../signature-request-original.component';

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

describe('SignatureRequestOriginal', function () {
  let handlers;

  const renderRequest = (type, msgParams) =>
    renderWithProvider(
      <SignatureRequestOriginal
        txData={{ id: 1, type, msgParams: { from: ADDRESS, ...msgParams } }}
        {...handlers}
      />,
      store,
      { t: (str) => str, pathname: '/' },
    );

  beforeEach(function () {
    handlers = {
      signPersonalMessage: sinon.stub().resolves(),
      signTypedMessage: sinon.stub().resolves(),
      cancelPersonalMessage: sinon.stub().resolves(),
      cancelTypedMessage: sinon.stub().resolves(),
    };
  });

  it('shows a personal message as text and signs it', async function () {
    const { container, getByTestId } = renderRequest(
      MESSAGE_TYPE.PERSONAL_SIGN,
      { data: '0x68656c6c6f' },
    );
    assert.equal(
      container.querySelector('.request-signature__row-value').textContent,
      'hello',
    );

    fireEvent.click(getByTestId('request-signature__sign'));
    await flush();
    assert(handlers.signPersonalMessage.calledOnce);
    assert(handlers.signTypedMessage.notCalled);
  });

  it('shows typed data rows and cancels with the typed handler', async function () {
    const { container } = renderRequest(MESSAGE_TYPE.ETH_SIGN_TYPED_DATA, {
      data: [
        { name: 'Greeting', value: 'hi' },
        { name: 'Flag', value: true },
      ],
    });
    const values = container.querySelectorAll('.request-signature__row-value');
    assert.deepEqual(
      Array.from(values, (value) => value.textContent),
      ['hi', 'true'],
    );

    fireEvent.click(
      container.querySelector(
        'button.request-signature__footer__cancel-button',
      ),
    );
    await flush();
    assert(handlers.cancelTypedMessage.calledOnce);
    assert(handlers.cancelPersonalMessage.notCalled);
  });

  it('blocks signing a Sign-In with Ethereum message that has errors', function () {
    const { getByRole, getByTestId } = renderRequest(
      MESSAGE_TYPE.PERSONAL_SIGN,
      {
        data: '0x68656c6c6f',
        origin: 'https://example.com',
        siwe: { errors: ['Domain mismatch'] },
      },
    );
    assert.equal(getByRole('alert').textContent, 'Domain mismatch');
    const signButton = getByTestId('request-signature__sign');
    assert.equal(signButton.tagName, 'BUTTON');
    assert.equal(signButton.disabled, true);
  });

  it('shows bytes that are not UTF-8 text as hex, with a warning', function () {
    // 0xff is not valid UTF-8 and would decode to a replacement character.
    assert.deepEqual(describePersonalMessage('0x68ff69'), {
      text: '0x68ff69',
      alerts: [{ id: 'alertPersonalSignNotText', severity: 'warning' }],
    });
    assert.deepEqual(describePersonalMessage('0x68656c6c6f'), {
      text: 'hello',
      alerts: [],
    });
  });

  it('escapes invisible and bidi characters but keeps line breaks', function () {
    const hex = `0x${Buffer.from('pay\u202Eevil\u200B\nok', 'utf8').toString('hex')}`;
    assert.deepEqual(describePersonalMessage(hex), {
      text: 'pay\\u{202E}evil\\u{200B}\nok',
      alerts: [
        { id: 'alertPersonalSignHiddenCharacters', severity: 'warning' },
      ],
    });
  });

  it('warns that a 32-byte message looks like a hash', function () {
    const hash = `0x${'ab'.repeat(32)}`;
    const { container, getAllByTestId } = renderRequest(
      MESSAGE_TYPE.PERSONAL_SIGN,
      { data: hash },
    );
    assert.equal(
      container.querySelector('.request-signature__row-value').textContent,
      hash,
    );
    assert.equal(
      getAllByTestId('security-alert-alertPersonalSignHash').length,
      1,
    );
  });
});
