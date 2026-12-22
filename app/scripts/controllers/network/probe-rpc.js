import { normalizeChainId } from './chain-utils';
import { prepareTarget } from './rpc-service';

const TIMEOUT_MS = 10000;
// Longer client versions and errors would not fit the form showing them.
const MAX_TEXT_LENGTH = 200;

export const PROBE_ERRORS = Object.freeze({
  INVALID_URL: 'invalidUrl',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  HTTP_STATUS: 'httpStatus',
  NOT_JSON_RPC: 'notJsonRpc',
  RPC_ERROR: 'rpcError',
  CHAIN_ID: 'chainId',
});

class ProbeError extends Error {
  constructor(code, detail) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

const isHexQuantity = (value) =>
  typeof value === 'string' && /^0x[0-9a-f]+$/iu.test(value);

function parseTarget(rpcUrl) {
  try {
    const { protocol } = new URL(rpcUrl);
    if (protocol === 'http:' || protocol === 'https:') {
      return prepareTarget(rpcUrl);
    }
  } catch (_) {
    // Reported below.
  }
  throw new ProbeError(PROBE_ERRORS.INVALID_URL);
}

/**
 * Connects to an RPC endpoint the user entered and asks what it serves. Each
 * request is tried once, so that a form can show the result quickly. The
 * outcome is returned rather than thrown, for the UI to describe.
 *
 * @param {string} rpcUrl - The endpoint, which may carry credentials.
 * @param {object} [options] - Options.
 * @param {Function} [options.fetch] - The fetch implementation.
 * @param {number} [options.timeoutMs] - How long each request may take.
 * @returns {Promise<object>} { ok: true, chainId, networkId, blockNumber,
 * clientVersion }, with chainId in hex and clientVersion undefined if the node
 * does not say, or { ok: false, code, detail }, with a code from PROBE_ERRORS.
 */
export default async function probeRpc(
  rpcUrl,
  {
    fetch = (...args) => globalThis.fetch(...args),
    timeoutMs = TIMEOUT_MS,
  } = {},
) {
  async function request(target, method) {
    let status;
    let text;
    try {
      const response = await fetch(target.endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(target.authorization && { Authorization: target.authorization }),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        // Covers the body as well as the headers.
        signal: AbortSignal.timeout(timeoutMs),
      });
      ({ status } = response);
      text = await response.text();
    } catch (error) {
      throw new ProbeError(
        error?.name === 'TimeoutError' || error?.name === 'AbortError'
          ? PROBE_ERRORS.TIMEOUT
          : PROBE_ERRORS.UNREACHABLE,
      );
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch (_) {
      // Reported below.
    }
    if (body?.error) {
      throw new ProbeError(
        PROBE_ERRORS.RPC_ERROR,
        `${method}: ${String(body.error.message ?? body.error.code)}`.slice(
          0,
          MAX_TEXT_LENGTH,
        ),
      );
    }
    if (status !== 200) {
      throw new ProbeError(PROBE_ERRORS.HTTP_STATUS, String(status));
    }
    if (!body || body.result === undefined) {
      throw new ProbeError(PROBE_ERRORS.NOT_JSON_RPC);
    }
    return body.result;
  }

  try {
    const target = parseTarget(rpcUrl);
    const rawChainId = await request(target, 'eth_chainId');
    const chainId = isHexQuantity(rawChainId)
      ? normalizeChainId(rawChainId)
      : undefined;
    if (!chainId) {
      throw new ProbeError(
        PROBE_ERRORS.CHAIN_ID,
        String(rawChainId).slice(0, MAX_TEXT_LENGTH),
      );
    }
    const [networkId, blockNumber, clientVersion] = await Promise.all([
      // The wallet needs net_version to use a network at all.
      request(target, 'net_version'),
      request(target, 'eth_blockNumber'),
      request(target, 'web3_clientVersion').catch(() => undefined),
    ]);
    if (!/^[0-9]+$/u.test(String(networkId)) || !isHexQuantity(blockNumber)) {
      throw new ProbeError(PROBE_ERRORS.NOT_JSON_RPC);
    }
    return {
      ok: true,
      chainId,
      networkId: String(networkId),
      blockNumber,
      clientVersion:
        typeof clientVersion === 'string'
          ? clientVersion.slice(0, MAX_TEXT_LENGTH)
          : undefined,
    };
  } catch (error) {
    if (error instanceof ProbeError) {
      return { ok: false, code: error.code, detail: error.detail };
    }
    throw error;
  }
}
