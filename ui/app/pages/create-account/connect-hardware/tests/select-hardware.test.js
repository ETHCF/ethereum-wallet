import assert from 'assert';
import React from 'react';

import en from '../../../../../../app/_locales/en/messages.json';
import hu from '../../../../../../app/_locales/hu/messages.json';
import { renderWithProvider } from '../../../../../../test/lib/render-helpers';
import { getMessage } from '../../../../helpers/utils/i18n-helper';
import SelectHardware from '../select-hardware';

function render(messages) {
  return renderWithProvider(
    <SelectHardware
      connectToHardwareWallet={() => undefined}
      browserSupported
    />,
    undefined,
    {
      t: (key, ...args) =>
        getMessage('xx', messages, key, ...args) ||
        getMessage('en', en, key, ...args),
    },
  );
}

describe('SelectHardware', function () {
  // Hungarian once translated the brand names, so the links went missing.
  for (const [name, messages] of [
    ['English', en],
    ['Hungarian', hu],
  ]) {
    it(`links to every hardware wallet store in ${name}`, function () {
      const { container } = render(messages);
      const message = container.querySelector('div.hw-connect__get-hw__msg');
      const links = Array.from(message.querySelectorAll('a'));
      assert.deepEqual(
        links.map((link) => [link.textContent, link.getAttribute('href')]),
        [
          ['Trezor', 'https://shop.trezor.io/'],
          ['Ledger', 'https://shop.ledger.com/'],
          ['Keystone', 'https://keyst.one/'],
        ],
      );
      for (const link of links) {
        assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
      }
      // The links are substituted as elements, not stringified.
      assert.doesNotMatch(message.textContent, /\[object Object\]/u);
    });
  }

  it('renders markup in a translation as text, not as HTML', function () {
    const { container } = render({
      orderOneHere: { message: '<img src="x" onerror="alert(1)">$1 $2 $3' },
    });
    const message = container.querySelector('div.hw-connect__get-hw__msg');
    assert.equal(message.querySelector('img'), null);
    assert.match(
      message.textContent,
      /^\s*<img src="x" onerror="alert\(1\)">/u,
    );
    assert.equal(message.querySelectorAll('a').length, 3);
  });
});
