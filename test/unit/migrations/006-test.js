import { strict as assert } from 'assert';

import migration6 from '../../../app/scripts/migrations/006';

describe('migration #6', function () {
  it('keeps the built-in networks on in an existing wallet', async function () {
    const { meta, data } = await migration6.migrate({
      meta: { version: 5 },
      data: { PreferencesController: { theme: 'os' } },
    });
    assert.equal(meta.version, 6);
    assert.deepEqual(data.PreferencesController, {
      theme: 'os',
      useBuiltInNetworks: true,
    });
  });

  it('leaves a new wallet without a choice', async function () {
    const { data } = await migration6.migrate({
      meta: { version: 5 },
      data: {},
    });
    assert.deepEqual(data, {});
  });
});
