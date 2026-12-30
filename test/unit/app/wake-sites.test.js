import { strict as assert } from 'assert';
import sinon from 'sinon';

import createSiteWaker, {
  SITE_STATE_CHANGED,
} from '../../../app/scripts/lib/wake-sites';
import { flush } from '../../lib/page-globals';

describe('createSiteWaker', function () {
  it('sends one message to every tab for changes made together', async function () {
    const tabs = {
      query: sinon.stub().resolves([{ id: 1 }, { id: 2 }, { id: 3 }]),
      sendMessage: sinon.stub().resolves(),
    };
    // Such as a browser page, which has no content script.
    tabs.sendMessage.withArgs(1).rejects(new Error('no receiver'));
    const wake = createSiteWaker(tabs);
    wake();
    wake();
    await flush();
    const message = { type: SITE_STATE_CHANGED };
    assert.deepEqual(tabs.sendMessage.args, [
      [1, message],
      [2, message],
      [3, message],
    ]);

    wake();
    await flush();
    assert.equal(tabs.sendMessage.callCount, 6);
  });

  it('survives a failure to list the tabs', async function () {
    const tabs = { query: sinon.stub().rejects(new Error('closing')) };
    const wake = createSiteWaker(tabs);
    wake();
    await flush();
    wake();
    await flush();
    assert.equal(tabs.query.callCount, 2);
  });
});
