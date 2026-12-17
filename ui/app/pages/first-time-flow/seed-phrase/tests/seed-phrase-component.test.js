import { fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import SeedPhrase from '../seed-phrase.component';

const SEED =
  'debris dizzy just program just float decrease vacant alarm reduce speak stadium';

function render(props = {}) {
  return renderWithProvider(
    <SeedPhrase requestSeedPhrase={sinon.stub().resolves(SEED)} {...props} />,
    configureMockStore([thunk])({ ecfWallet: {} }),
    { t: (key) => key, pathname: '/' },
  );
}

function submit({ container, getByTestId }, password) {
  fireEvent.change(container.querySelector('#seed-phrase-password'), {
    target: { value: password },
  });
  fireEvent.click(getByTestId('seed-phrase-password-submit'));
}

// The seed phrase routes render RevealSeedPhrase at the base path.
const revealedSeedPhrase = (container) =>
  container.querySelector('.reveal-seed-phrase__secret-words');

describe('SeedPhrase Component', function () {
  it('shows a seed phrase it was given, without asking for the password', function () {
    const requestSeedPhrase = sinon.stub();
    const { container } = render({ seedPhrase: SEED, requestSeedPhrase });
    assert.equal(container.querySelector('#seed-phrase-password'), null);
    assert.equal(revealedSeedPhrase(container).textContent, SEED);
    assert.equal(requestSeedPhrase.called, false);
  });

  it('asks for the password when the seed phrase is not in memory', async function () {
    const requestSeedPhrase = sinon.stub().resolves(SEED);
    const screen = render({ requestSeedPhrase });
    const { container, getByTestId } = screen;
    assert.equal(revealedSeedPhrase(container), null);
    assert.equal(getByTestId('seed-phrase-password-submit').disabled, true);

    submit(screen, 'correct horse battery staple');

    await waitFor(() =>
      assert.equal(revealedSeedPhrase(container)?.textContent, SEED),
    );
    assert.deepEqual(requestSeedPhrase.firstCall.args, [
      'correct horse battery staple',
    ]);
    assert.equal(container.querySelector('#seed-phrase-password'), null);
  });

  it('reports a wrong password and asks again', async function () {
    const requestSeedPhrase = sinon
      .stub()
      .rejects(new Error('Incorrect password'));
    const screen = render({ requestSeedPhrase });
    const { container } = screen;

    submit(screen, 'wrong');

    await waitFor(() =>
      assert.equal(
        container.querySelector('.text-field__helper-text')?.textContent,
        'incorrectPassword',
      ),
    );
    assert.ok(container.querySelector('#seed-phrase-password'));
    assert.equal(revealedSeedPhrase(container), null);
  });
});
