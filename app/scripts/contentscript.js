import ObjectMultiplex from '@metamask/object-multiplex';
import { WindowPostMessageStream } from '@metamask/post-message-stream';
import pump from 'pump';

import extension from './lib/extension-api';
import { PHISHING_CHECK } from './lib/phishing-warnings';
import ReconnectingPortStream from './lib/reconnecting-port-stream';
import shouldInjectProvider from './lib/should-inject-provider';
import { SITE_STATE_CHANGED } from './lib/wake-sites';

if (shouldInjectProvider()) {
  setupStreams();
} else {
  // The page can make itself skip the provider, through its URL, doctype or
  // path. Connecting is what checks it against the phishing list, so ask for
  // that check on its own.
  Promise.resolve(
    extension.runtime.sendMessage({ type: PHISHING_CHECK }),
  ).catch(() => undefined);
}

/**
 * Sets up two-way communication streams between the
 * browser extension and local per-page browser context.
 *
 */
function setupStreams() {
  // the transport-specific streams for communication between inpage and background
  const pageStream = new WindowPostMessageStream({
    name: 'ecf-wallet-contentscript',
    target: 'ecf-wallet-inpage',
  });
  const extensionStream = new ReconnectingPortStream(() =>
    extension.runtime.connect({ name: 'contentscript' }),
  );

  extension.runtime.onMessage.addListener((message) => {
    if (message?.type === SITE_STATE_CHANGED) {
      extensionStream.reconnect();
    }
  });
  // A page in the back/forward cache is disconnected and gets no messages.
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) {
      extensionStream.reconnect();
    }
  });

  // create and connect channel muxers
  // so we can handle the channels individually
  const pageMux = new ObjectMultiplex();
  pageMux.setMaxListeners(25);
  const extensionMux = new ObjectMultiplex();
  extensionMux.setMaxListeners(25);

  pump(pageMux, pageStream, pageMux, (err) =>
    logStreamDisconnectWarning('ecf-wallet Inpage Multiplex', err),
  );
  pump(extensionMux, extensionStream, extensionMux, (err) =>
    logStreamDisconnectWarning('ecf-wallet Background Multiplex', err),
  );

  // forward communication across inpage-background for this channel only
  forwardTrafficBetweenMuxers('provider', pageMux, extensionMux);
}

function forwardTrafficBetweenMuxers(channelName, muxA, muxB) {
  const channelA = muxA.createStream(channelName);
  const channelB = muxB.createStream(channelName);
  pump(channelA, channelB, channelA, (err) =>
    logStreamDisconnectWarning(
      `ecf-wallet muxed traffic for channel "${channelName}" failed.`,
      err,
    ),
  );
}

/**
 * Error handler for page to extension stream disconnections
 *
 * @param {string} remoteLabel - Remote stream name
 * @param {Error} err - Stream connection error
 */
function logStreamDisconnectWarning(remoteLabel, err) {
  let warningMsg = `EcfWalletContentscript - lost connection to ${remoteLabel}`;
  if (err) {
    warningMsg += `\n${err.stack}`;
  }
  console.warn(warningMsg);
}
