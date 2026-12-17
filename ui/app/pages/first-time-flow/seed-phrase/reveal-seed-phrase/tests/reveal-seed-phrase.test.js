import { fireEvent } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import RevealSeedPhrase from '..';
import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';

describe('Reveal Seed Phrase', function () {
  let container;

  const TEST_SEED =
    'debris dizzy just program just float decrease vacant alarm reduce speak stadium';

  const props = {
    navigate: sinon.spy(),
    seedPhrase: TEST_SEED,
    setSeedPhraseBackedUp: sinon.spy(),
    setCompletedOnboarding: sinon.spy(),
  };

  beforeEach(function () {
    ({ container } = renderWithProvider(
      <RevealSeedPhrase.WrappedComponent {...props} />,
      undefined,
      { t: (str) => str },
    ));
  });

  it('seed phrase', function () {
    const seedPhrase = container.querySelectorAll(
      '.reveal-seed-phrase__secret-words--hidden',
    );
    assert.equal(seedPhrase.length, 1);
    assert.equal(seedPhrase[0].textContent, TEST_SEED);
  });

  it('clicks to reveal', function () {
    const nextButton = () =>
      container.querySelector('.btn-primary.first-time-flow__button');

    assert.equal(nextButton().disabled, true);
    fireEvent.click(
      container.querySelector('.reveal-seed-phrase__secret-blocker'),
    );

    assert.equal(
      container.querySelector('.reveal-seed-phrase__secret-words--hidden'),
      null,
    );
    assert.equal(
      container.querySelector('.reveal-seed-phrase__secret-blocker'),
      null,
    );
    const showSeed = container.querySelectorAll(
      '.reveal-seed-phrase__secret-words',
    );
    assert.equal(showSeed.length, 1);
    assert.equal(showSeed[0].textContent, TEST_SEED);
    assert.equal(nextButton().disabled, false);
  });
});
