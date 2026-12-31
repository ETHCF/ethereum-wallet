import { ObservableStore } from '@metamask/obs-store';
import { strict as assert } from 'assert';
import log from 'loglevel';
import sinon from 'sinon';

import persistStore from '../../../app/scripts/lib/persist-store';

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('persistStore', function () {
  let writes, write;

  beforeEach(function () {
    writes = [];
    write = sinon.spy(
      (state) =>
        new Promise((resolve, reject) => {
          writes.push({ state, resolve, reject });
        }),
    );
  });

  afterEach(function () {
    sinon.restore();
  });

  it('saves the current state, and a change at once when nothing is being saved', async function () {
    const store = new ObservableStore({ count: 0 });
    persistStore(store, write);
    assert.deepEqual(writes[0].state, { count: 0 });
    writes[0].resolve();
    await flush();
    store.updateState({ count: 1 });
    // Before anything else runs: the worker may stop at any time.
    assert.deepEqual(writes[1].state, { count: 1 });
  });

  it('saves a burst of changes once, as the latest state', async function () {
    const store = new ObservableStore({ count: 0 });
    persistStore(store, write);
    for (let count = 1; count <= 50; count++) {
      store.updateState({ count });
    }
    assert.equal(writes.length, 1, 'one write at a time');
    writes[0].resolve();
    await flush();
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[1].state, { count: 50 });
    writes[1].resolve();
    await flush();
    assert.equal(writes.length, 2);
  });

  it('keeps saving after a write fails', async function () {
    const error = sinon.stub(log, 'error');
    const store = new ObservableStore({ count: 0 });
    persistStore(store, write);
    store.updateState({ count: 1 });
    writes[0].reject(new Error('disk full'));
    await flush();
    assert.equal(error.callCount, 1);
    assert.deepEqual(writes[1].state, { count: 1 });
    writes[1].reject(new Error('disk full'));
    await flush();
    store.updateState({ count: 2 });
    assert.deepEqual(writes[2].state, { count: 2 });
  });
});
