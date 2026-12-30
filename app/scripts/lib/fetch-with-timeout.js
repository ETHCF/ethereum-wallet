import browserGlobal from './browser-global';

/**
 * Creates a fetch that gives up after a time limit. The limit covers reading
 * the body too, as a host can send its headers and then stall.
 *
 * @param {object} [options] - Options.
 * @param {number} [options.timeout] - The limit for the whole request, in ms.
 * @returns {Function} The fetch function.
 */
const fetchWithTimeout = ({ timeout = 120000 } = {}) => {
  return async function _fetch(url, opts) {
    const abortController = new browserGlobal.AbortController();
    const abortSignal = abortController.signal;
    const f = browserGlobal.fetch(url, {
      ...opts,
      signal: abortSignal,
    });

    const timer = setTimeout(() => abortController.abort(), timeout);

    try {
      // The timer is left running for the body. Aborting a request that has
      // finished does nothing.
      return await f;
    } catch (e) {
      clearTimeout(timer);
      throw e;
    }
  };
};

export default fetchWithTimeout;
