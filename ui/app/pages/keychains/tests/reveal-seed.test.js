import { act, fireEvent } from '@testing-library/react';
import assert from 'assert';
import PointerEvent from 'jsdom/lib/generated/idl/PointerEvent';
import { fireAnEvent } from 'jsdom/lib/jsdom/living/helpers/events';
import React from 'react';
import configureMockStore from 'redux-mock-store';
import { thunk } from 'redux-thunk';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../test/lib/render-helpers';
import { HOLD_DURATION_MS } from '../../../components/ui/hold-to-reveal-button/hold-to-reveal-button.component';
import RevealSeedPage from '../reveal-seed';

const SEED =
  'debris dizzy just program just float decrease vacant alarm reduce speak stadium';

// Events a test dispatches are untrusted. The button acts only on a real
// press, so dispatch one the way jsdom dispatches the browser's own events.
function trustedPointerDown(element) {
  act(() => {
    fireAnEvent('pointerdown', element, PointerEvent, {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
  });
}

describe('Reveal Seed Page', function () {
  let clock;
  let props;
  let container;
  let getByTestId;

  beforeEach(function () {
    // Fake only the button's hold timer, so React still flushes its work.
    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    props = {
      navigate: sinon.spy(),
      mostRecentOverviewPage: '/',
      requestRevealSeedWords: sinon.stub().resolves(SEED),
    };
    ({ container, getByTestId } = renderWithProvider(
      <RevealSeedPage.WrappedComponent {...props} />,
      configureMockStore([thunk])({}),
      { t: (str) => str },
    ));
  });

  afterEach(function () {
    clock.restore();
  });

  function answer(testId) {
    fireEvent.click(container.querySelector(`button[data-testid="${testId}"]`));
  }

  async function passQuizAndUnlock() {
    answer('srp-quiz-right-answer');
    answer('srp-quiz-continue');
    answer('srp-quiz-right-answer');
    answer('srp-quiz-continue');
    // Let the unlock resolve and re-render before going on.
    await act(async () => {
      fireEvent.submit(container.querySelector('form'));
      await Promise.resolve();
    });
  }

  const holdButton = () => getByTestId('hold-to-reveal-button');
  const seedShown = () => container.textContent.includes(SEED);

  it('asks the security quiz before the password, and repeats a wrongly answered question', function () {
    assert.equal(container.querySelectorAll('form').length, 0);
    answer('srp-quiz-wrong-answer');
    assert.equal(
      container.querySelectorAll('[data-testid="srp-quiz-wrong"]').length,
      1,
    );
    answer('srp-quiz-try-again');
    assert.ok(container.textContent.includes('srpQuizQuestionOne'));

    answer('srp-quiz-right-answer');
    answer('srp-quiz-continue');
    assert.ok(container.textContent.includes('srpQuizQuestionTwo'));
    assert.equal(container.querySelectorAll('form').length, 0);
    answer('srp-quiz-right-answer');
    answer('srp-quiz-continue');
    assert.equal(container.querySelectorAll('form').length, 1);
    assert.equal(props.requestRevealSeedWords.called, false);
  });

  it('reveals the seed phrase only after the button is held down', async function () {
    await passQuizAndUnlock();
    assert(props.requestRevealSeedWords.calledOnce);
    assert.equal(seedShown(), false);

    trustedPointerDown(holdButton());
    act(() => clock.tick(HOLD_DURATION_MS - 1));
    assert.equal(seedShown(), false);
    act(() => clock.tick(1));
    assert.equal(seedShown(), true);
  });

  it('does not reveal on a short press, a click, or a scripted event', async function () {
    await passQuizAndUnlock();

    trustedPointerDown(holdButton());
    act(() => clock.tick(HOLD_DURATION_MS / 2));
    fireEvent.pointerUp(holdButton());
    act(() => clock.tick(HOLD_DURATION_MS * 2));

    fireEvent.click(holdButton());
    fireEvent.pointerDown(holdButton(), { button: 0 });
    act(() => clock.tick(HOLD_DURATION_MS * 2));
    assert.equal(seedShown(), false);
  });
});
