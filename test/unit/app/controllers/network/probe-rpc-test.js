import assert from 'assert';

import probeRpc from '../../../../../app/scripts/controllers/network/probe-rpc';

const RESULTS = {
  eth_chainId: '0x539',
  net_version: '1337',
  eth_blockNumber: '0x10',
  web3_clientVersion: 'anvil/v1.7.1',
};

const reply = (body, status = 200) => ({
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

// A node answering with `results`; an Error value is a JSON-RPC error.
function node(results = {}) {
  const requests = [];
  const fetch = async (url, options) => {
    const { method } = JSON.parse(options.body);
    requests.push({ url, method, headers: options.headers });
    const result = { ...RESULTS, ...results }[method];
    return reply(
      result instanceof Error
        ? { id: 1, error: { code: -32601, message: result.message } }
        : { id: 1, result },
    );
  };
  return { fetch, requests };
}

describe('probeRpc', function () {
  it('reports what the node serves', async function () {
    assert.deepEqual(await probeRpc('http://localhost:8545', node()), {
      ok: true,
      chainId: '0x539',
      networkId: '1337',
      blockNumber: '0x10',
      clientVersion: 'anvil/v1.7.1',
    });
  });

  it('does not need web3_clientVersion', async function () {
    const result = await probeRpc(
      'http://localhost:8545',
      node({ web3_clientVersion: new Error('no such method') }),
    );
    assert.equal(result.ok, true);
    assert.equal(result.clientVersion, undefined);
  });

  it('sends credentials in a header rather than the URL', async function () {
    const { fetch, requests } = node();
    await probeRpc('https://user:pass@node.test/rpc', { fetch });
    assert.equal(requests.length, 4);
    for (const { url, headers } of requests) {
      assert.equal(url, 'https://node.test/rpc');
      assert.equal(headers.Authorization, `Basic ${btoa('user:pass')}`);
    }
  });

  it('contacts no one for a URL that is not http(s)', async function () {
    for (const url of ['', 'localhost:8545', 'ws://localhost:8545', 'x']) {
      const { fetch, requests } = node();
      const { ok, code } = await probeRpc(url, { fetch });
      assert.deepEqual({ ok, code }, { ok: false, code: 'invalidUrl' });
      assert.equal(requests.length, 0);
    }
  });

  const failures = {
    unreachable: async () => {
      throw new TypeError('Failed to fetch');
    },
    httpStatus: async () => reply('invalid host specified', 403),
    notJsonRpc: async () => reply('<html></html>'),
    rpcError: node({ eth_chainId: new Error('denied') }).fetch,
    chainId: node({ eth_chainId: '0x0' }).fetch,
  };
  for (const [code, fetch] of Object.entries(failures)) {
    it(`reports ${code}`, async function () {
      const result = await probeRpc('http://localhost:8545', { fetch });
      assert.equal(result.ok, false);
      assert.equal(result.code, code);
    });
  }

  it('says which status the node answered with', async function () {
    const { detail } = await probeRpc('http://localhost:8545', {
      fetch: failures.httpStatus,
    });
    assert.equal(detail, '403');
  });

  it('needs net_version, which selecting the network needs', async function () {
    const { code, detail } = await probeRpc(
      'http://localhost:8545',
      node({ net_version: new Error('no such method') }),
    );
    assert.equal(code, 'rpcError');
    assert.match(detail, /^net_version/u);
  });

  it('gives up on a node that stops answering, even within the body', async function () {
    const hang = (signal) =>
      new Promise((_resolve, reject) => {
        // Keeps Node running, as the timeout signal alone does not.
        const timer = setTimeout(() => undefined, 1000);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(signal.reason);
        });
      });
    for (const fetch of [
      (_url, { signal }) => hang(signal),
      async (_url, { signal }) => ({ status: 200, text: () => hang(signal) }),
    ]) {
      const { code } = await probeRpc('http://localhost:8545', {
        fetch,
        timeoutMs: 10,
      });
      assert.equal(code, 'timeout');
    }
  });
});
