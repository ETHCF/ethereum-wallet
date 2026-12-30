import log from 'loglevel';

/**
 * The message that tells content scripts the chain, or the accounts sites may
 * see, changed. It says nothing about the change: a site learns its own state
 * by connecting, which applies its permissions.
 */
export const SITE_STATE_CHANGED = 'ecf-wallet-site-state-changed';

/**
 * Creates a function that has every open page connect to the background again
 * if it is not connected. A page loses its connection when the background
 * worker suspends, and would otherwise miss changes until its next request.
 * Connected pages ignore the message, as they are notified directly.
 *
 * @param {object} tabs - The extension tabs API.
 * @returns {Function} Wakes the sites. Calls made together send one message.
 */
export default function createSiteWaker(tabs) {
  let queued = false;

  const wake = async () => {
    // Let every change made along with this one queue first.
    await undefined;
    queued = false;
    const openTabs = await tabs.query({});
    await Promise.all(
      openTabs.map(async ({ id }) => {
        try {
          await tabs.sendMessage(id, { type: SITE_STATE_CHANGED });
        } catch {
          // The tab has no content script, or is not loaded.
        }
      }),
    );
  };

  return () => {
    if (queued) {
      return;
    }
    queued = true;
    wake().catch((error) =>
      log.warn('ecf-wallet - unable to reach open tabs', error),
    );
  };
}
