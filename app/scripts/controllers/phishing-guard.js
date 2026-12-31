import log from 'loglevel';

/**
 * Keeps tabs away from sites on the phishing list.
 */
export default class PhishingGuard {
  /**
   * Creates the guard.
   *
   * @param {object} options - What it uses from the wallet.
   * @param {object} options.phishingController - Holds the phishing list.
   * @param {object} options.phishingWarnings - Remembers which tab shows a
   * warning for which site.
   * @param {Function} options.isEnabled - Whether phishing detection is on.
   * @param {object} options.extension - The browser's extension API.
   */
  constructor({ phishingController, phishingWarnings, isEnabled, extension }) {
    this.phishingController = phishingController;
    this.phishingWarnings = phishingWarnings;
    this._isEnabled = isEnabled;
    this._extension = extension;
  }

  /**
   * Checks a page against the phishing list, if phishing detection is on, and
   * sends a flagged page's tab to the warning.
   *
   * @param {object} sender - The page, as the browser reported it
   * @returns {boolean} Whether the page was flagged
   */
  checkForPhishing(sender) {
    const { hostname } = new URL(sender.url);
    if (!this._isEnabled() || !this.phishingController.test(hostname)) {
      return false;
    }
    log.debug('ecf-wallet - showing phishing warning for', hostname);
    this.showPhishingWarning(sender, hostname).catch((error) =>
      log.error('ecf-wallet - unable to show phishing warning', error),
    );
    return true;
  }

  /**
   * Replaces a flagged site with the phishing warning. The background
   * navigates the tab itself, so websites cannot load the warning page, and
   * remembers the site, so the page holds nothing a website could set.
   *
   * @private
   * @param {object} sender - The content script of the flagged site
   * @param {string} hostname - The flagged hostname
   */
  async showPhishingWarning(sender, hostname) {
    const tabId = sender.tab?.id;
    if (tabId === undefined) {
      // Another extension, not a tab: refusing the connection is enough.
      return;
    }
    // A flagged site in a frame takes over the whole tab; continuing reloads
    // the page around it.
    const href =
      sender.frameId === undefined || sender.frameId === 0
        ? sender.url
        : (sender.tab.url ?? sender.url);
    await this.phishingWarnings.set(tabId, { hostname, href });
    await this._extension.tabs.update(tabId, {
      url: this._extension.runtime.getURL('phishing.html'),
    });
  }

  /**
   * Continues from the phishing warning in a tab to the site it was shown
   * for, which stays allowed for the rest of the session.
   *
   * @param {number} tabId - The tab showing the warning
   */
  async continueFromPhishingWarning(tabId) {
    const warning = await this.phishingWarnings.take(tabId);
    if (!warning) {
      return;
    }
    await this.phishingController.bypass(warning.hostname);
    await this._extension.tabs.update(tabId, { url: warning.href });
  }
}
