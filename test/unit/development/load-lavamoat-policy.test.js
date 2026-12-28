import { strict as assert } from 'assert';
import path from 'path';

import loadLavaMoatPolicy from '../../../development/build/load-lavamoat-policy';

// The copy @lavamoat/webpack uses, which is not a dependency of our own.
/* eslint-disable import-x/no-dynamic-require, n/no-extraneous-require */
const { endowmentsToolkit } = require(
  require.resolve('lavamoat-core', {
    paths: [path.dirname(require.resolve('@lavamoat/webpack'))],
  }),
);
/* eslint-enable import-x/no-dynamic-require, n/no-extraneous-require */

describe('LavaMoat policy', function () {
  const { resources } = loadLavaMoatPolicy(
    path.resolve(__dirname, '../../../lavamoat/webpack/extension'),
  );

  it('gives Trezor Connect the extension APIs it uses, and no others', function () {
    const noop = () => undefined;
    const chrome = {
      permissions: { getAll: noop, request: noop },
      runtime: {
        connect: noop,
        id: 'extension-id',
        onConnect: { addListener: noop },
        sendMessage: noop,
      },
      storage: { local: {}, session: {} },
      tabs: {
        create: noop,
        get: noop,
        query: noop,
        remove: noop,
        sendMessage: noop,
        update: noop,
      },
      windows: { create: noop, getCurrent: noop, update: noop },
    };
    const granted = endowmentsToolkit().getEndowmentsForConfig(
      { chrome },
      resources['@metamask/eth-trezor-keyring>@trezor/connect-web'],
    ).chrome;

    assert.deepEqual(
      Object.fromEntries(
        Object.entries(granted).map(([api, members]) => [
          api,
          Object.keys(members).sort(),
        ]),
      ),
      {
        permissions: ['getAll'],
        runtime: ['id', 'onConnect'],
        tabs: ['create', 'get', 'query', 'remove', 'update'],
        windows: ['create', 'getCurrent'],
      },
    );
    assert.equal(granted.runtime.id, 'extension-id');
  });

  it('denies the document to packages that only probe for it', function () {
    for (const name of [
      'debug',
      'util>which-typed-array>for-each>is-callable',
    ]) {
      assert.notEqual(resources[name].globals.document, true);
    }
  });
});
