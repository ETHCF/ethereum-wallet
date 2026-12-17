import { act, fireEvent, waitFor } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import ConfirmSeedPhrase from '../confirm-seed-phrase/confirm-seed-phrase.component';

const SEED_PHRASE = '鼠 牛 虎 兔 龍 蛇 馬 羊 猴 雞 狗 豬';
const SORTED_WORDS = SEED_PHRASE.split(' ').sort();

function render(props = {}) {
  return renderWithProvider(
    <ConfirmSeedPhrase seedPhrase={SEED_PHRASE} {...props} />,
    undefined,
    { t: (str) => `${str}_t` },
  );
}

const sortedSeeds = (container) =>
  container.querySelectorAll('.confirm-seed-phrase__seed-word--sorted');

const selectedSlots = (container) =>
  container.querySelectorAll(
    '.confirm-seed-phrase__selected-seed-words__selected-seed',
  );

const pendingSlots = (container) =>
  container.querySelectorAll(
    '.confirm-seed-phrase__selected-seed-words__pending-seed',
  );

// The words shown in the pending row; the word being dragged is hidden from
// its old place.
const pendingWords = (container) =>
  Array.from(pendingSlots(container))
    .filter(
      (seed) =>
        !seed.classList.contains('confirm-seed-phrase__seed-word--hidden'),
    )
    .map((seed) => seed.textContent)
    .filter(Boolean);

const selectedWords = (container) =>
  Array.from(selectedSlots(container), (seed) => seed.textContent).filter(
    Boolean,
  );

// Starts dragging a selected word, as the browser does: the component marks
// it as dragging only after the browser has had a chance to snapshot it.
async function dragSelected(container, slot) {
  const clock = sinon.useFakeTimers({ toFake: ['setTimeout'] });
  try {
    fireEvent.dragStart(selectedSlots(container)[slot], {
      dataTransfer: { setData: () => undefined },
    });
    await act(async () => {
      clock.runAll();
    });
  } finally {
    clock.restore();
  }
}

describe('ConfirmSeedPhrase Component', function () {
  it('should render correctly', function () {
    const { container } = render();

    assert.equal(
      sortedSeeds(container).length,
      12,
      'should render 12 seed phrases',
    );
  });

  it('should add/remove selected on click', function () {
    const { container } = render({ navigate: sinon.spy() });

    // Click on 3 seeds to add to selected
    fireEvent.click(sortedSeeds(container)[0]);
    fireEvent.click(sortedSeeds(container)[1]);
    fireEvent.click(sortedSeeds(container)[2]);

    assert.deepEqual(
      selectedWords(container),
      SORTED_WORDS.slice(0, 3),
      'should add seed phrase to selected on click',
    );

    // Click on a selected seed to remove
    fireEvent.click(sortedSeeds(container)[1]);
    assert.deepEqual(
      selectedWords(container),
      [SORTED_WORDS[0], SORTED_WORDS[2]],
      'should remove seed phrase from selected when click again',
    );
  });

  it('should render correctly on hover', async function () {
    const { container } = render({ navigate: sinon.spy() });

    // Click on 3 seeds to add to selected
    fireEvent.click(sortedSeeds(container)[0]);
    fireEvent.click(sortedSeeds(container)[1]);
    fireEvent.click(sortedSeeds(container)[2]);

    // Dragging Seed # 2 to 0 placeth
    await dragSelected(container, 2);
    fireEvent.dragOver(pendingSlots(container)[0]);

    assert.deepEqual(pendingWords(container), [
      SORTED_WORDS[2],
      SORTED_WORDS[0],
      SORTED_WORDS[1],
    ]);
  });

  it('should insert seed in place on drop', async function () {
    const { container } = render({ navigate: sinon.spy() });

    // Click on 3 seeds to add to selected
    fireEvent.click(sortedSeeds(container)[0]);
    fireEvent.click(sortedSeeds(container)[1]);
    fireEvent.click(sortedSeeds(container)[2]);

    // Drop Seed # 2 to 0 placeth
    await dragSelected(container, 2);
    fireEvent.dragOver(pendingSlots(container)[0]);
    // Hovering re-renders the row, so find the slot again.
    fireEvent.drop(pendingSlots(container)[0]);

    const expected = [SORTED_WORDS[2], SORTED_WORDS[0], SORTED_WORDS[1]];
    assert.deepEqual(selectedWords(container), expected);
    assert.deepEqual(pendingWords(container), expected);
  });

  it('should submit correctly', async function () {
    const originalSeed = SEED_PHRASE.split(' ');
    const pushSpy = sinon.spy();
    const { container } = render({
      navigate: pushSpy,
      setSeedPhraseBackedUp: () => Promise.resolve(),
      completeOnboarding: sinon.spy(),
    });

    originalSeed.forEach((seed) => {
      const seedIndex = SORTED_WORDS.findIndex((s) => s === seed);
      fireEvent.click(sortedSeeds(container)[seedIndex]);
    });

    fireEvent.click(container.querySelector('.first-time-flow__button'));

    await waitFor(() => {
      assert.equal(pushSpy.args[0][0], '/initialize/end-of-flow');
    });
  });
});
