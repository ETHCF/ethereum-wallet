/**
 * The origin of another extension that connects to the wallet.
 *
 * @param {object} sender - The connecting extension's MessageSender.
 * @returns {string} Its origin, such as chrome-extension://<id>.
 */
export function externalExtensionOrigin(sender) {
  if (sender.origin && /^[a-z-]+-extension:\/\//u.test(sender.origin)) {
    return sender.origin;
  }
  return `chrome-extension://${sender.id}`;
}

/**
 * The security origin of the page or frame behind a connection.
 *
 * sender.url is only the frame's URL. A sandboxed frame, or a page served with
 * a sandbox CSP, keeps its site's URL but runs in an opaque origin, which
 * sender.origin reports as "null". Such a page does not act for the site, so
 * it has no origin here. The URL is used only where the browser does not
 * report sender.origin.
 *
 * @param {object} sender - The connecting page's MessageSender.
 * @returns {string|undefined} Its origin, or undefined if it is opaque.
 */
export function pageOrigin(sender) {
  let { origin } = sender;
  if (origin === undefined && sender.url) {
    origin = new URL(sender.url).origin;
  }
  return origin && origin !== 'null' ? origin : undefined;
}
