import { fireEvent, screen } from '@testing-library/react';
import assert from 'assert';
import React from 'react';
import sinon from 'sinon';

import { renderWithProvider } from '../../../../../../../test/lib/render-helpers';
import ImportWithSeedPhrase from '../import-with-seed-phrase.component';

function render(props = {}) {
  const ref = React.createRef();
  const result = renderWithProvider(
    <ImportWithSeedPhrase ref={ref} {...props} />,
    undefined,
    { t: (str) => `${str}_t` },
  );
  return { ...result, instance: ref.current };
}

describe('ImportWithSeedPhrase Component', function () {
  it('never spell checks or autocompletes the seed phrase, shown or masked', function () {
    const { container } = render({ onSubmit: sinon.spy() });
    const fields = () =>
      container.querySelectorAll(
        'textarea, .first-time-flow__seedphrase input',
      );

    for (const showSeedPhrase of [false, true]) {
      if (showSeedPhrase) {
        fireEvent.click(screen.getByText('showSeedPhrase_t'));
      }
      assert.equal(fields().length, 1);
      const [field] = fields();
      assert.equal(
        field.tagName,
        showSeedPhrase ? 'TEXTAREA' : 'INPUT',
        `showSeedPhrase: ${showSeedPhrase}`,
      );
      assert.equal(field.getAttribute('spellcheck'), 'false');
      assert.equal(field.getAttribute('autocomplete'), 'off');
      assert.equal(field.getAttribute('autocorrect'), 'off');
      assert.equal(field.getAttribute('autocapitalize'), 'off');
    }
  });

  // The parser is called directly, to cover its edge cases one by one.
  describe('parseSeedPhrase', function () {
    it('should handle a regular seed phrase', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase('foo bar baz'), 'foo bar baz');
    });

    it('should handle a mixed-case seed phrase', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase('FOO bAr baZ'), 'foo bar baz');
    });

    it('should handle an upper-case seed phrase', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase('FOO BAR BAZ'), 'foo bar baz');
    });

    it('should trim extraneous whitespace from the given seed phrase', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase('  foo   bar   baz  '), 'foo bar baz');
    });

    it('should return an empty string when given a whitespace-only string', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase('   '), '');
    });

    it('should return an empty string when given a string with only symbols', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase('$'), '');
    });

    it('should return an empty string for both null and undefined', function () {
      const { parseSeedPhrase } = render({ onSubmit: sinon.spy() }).instance;

      assert.deepEqual(parseSeedPhrase(undefined), '');
      assert.deepEqual(parseSeedPhrase(null), '');
    });
  });
});
