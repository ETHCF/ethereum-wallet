import assert from 'assert';
import { createServer } from 'http';
import nock from 'nock';

import fetchWithTimeout from '../../../app/scripts/lib/fetch-with-timeout';

describe('fetchWithTimeout', function () {
  it('fetches a url', async function () {
    nock('https://api.infura.io').get('/money').reply(200, '{"hodl": false}');

    const fetch = fetchWithTimeout();
    const response = await (await fetch('https://api.infura.io/money')).json();
    assert.deepEqual(response, {
      hodl: false,
    });
  });

  it('throws when the request hits a custom timeout', async function () {
    nock('https://api.infura.io')
      .get('/moon')
      // nock 15's .delay() holds back only the body, so the headers
      // would arrive at once; wait in the reply to hold back the response.
      .reply(200, async () => {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return '{"moon": "2012-12-21T11:11:11Z"}';
      });

    const fetch = fetchWithTimeout({
      timeout: 123,
    });

    await assert.rejects(async () => {
      await fetch('https://api.infura.io/moon').then((r) => r.json());
    });
  });

  it('stops waiting for a body that stalls after the headers', async function () {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.write('start');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    nock.enableNetConnect('127.0.0.1');
    try {
      const fetch = fetchWithTimeout({ timeout: 200 });
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/`,
      );
      assert.equal(response.status, 200);
      await assert.rejects(response.text(), { name: 'AbortError' });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it('should abort the request when the custom timeout is hit', async function () {
    nock('https://api.infura.io')
      .get('/moon')
      // nock 15's .delay() holds back only the body, so the headers
      // would arrive at once; wait in the reply to hold back the response.
      .reply(200, async () => {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return '{"moon": "2012-12-21T11:11:11Z"}';
      });

    const fetch = fetchWithTimeout({
      timeout: 123,
    });

    await assert.rejects(
      async () => {
        await fetch('https://api.infura.io/moon').then((r) => r.json());
      },
      // Each fetch words the message its own way; the name is standard.
      { name: 'AbortError' },
    );
  });
});
