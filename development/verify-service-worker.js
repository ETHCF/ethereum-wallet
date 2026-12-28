#!/usr/bin/env node
// Loads a built extension's service worker scripts in order, as Chrome's
// importScripts does, and fails if any throws while loading. Chrome reports
// that as "Service worker registration failed. Status code: 15". The e2e tests
// use test builds, which skip some production-only startup code.
//
// Usage: node development/verify-service-worker.js [dist/chrome]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Loading the bundles scuttles the global object: LavaMoat makes globals such as
// console and process inaccessible. Keep what is needed to report the result.
const { console, process } = globalThis;

const dir = path.resolve(
  process.argv[2] || path.join(__dirname, '..', 'dist', 'chrome'),
);

// Every extension API is a callable stub: only top-level evaluation is checked.
const stub = () =>
  new Proxy(
    function () {
      return undefined;
    },
    {
      get: (_, key) => (key === 'then' ? undefined : stub()),
      apply: () => stub(),
    },
  );

// The namespaces themselves are plain objects, as in the browser: LavaMoat
// wraps global functions when it copies them for the wallet's own code.
const namespace = () =>
  new Proxy({}, { get: (_, key) => (key === 'then' ? undefined : stub()) });

globalThis.self = globalThis;
globalThis.chrome = namespace();
// The controllers reach for the `browser` global, not `chrome`.
globalThis.browser = namespace();
let loaded = 0;
globalThis.importScripts = (...files) => {
  for (const file of files) {
    vm.runInThisContext(fs.readFileSync(path.join(dir, file), 'utf8'), {
      filename: file,
    });
    loaded += 1;
  }
};
// Initialization continues asynchronously against the stubs; only the
// synchronous evaluation of each script matters here.
process.on('unhandledRejection', () => undefined);

try {
  vm.runInThisContext(
    fs.readFileSync(path.join(dir, 'service-worker.js'), 'utf8'),
    { filename: 'service-worker.js' },
  );
} catch (error) {
  console.error(
    `Service worker failed while loading (after ${loaded} scripts): ${error.name}: ${error.message}`,
  );
  console.error(
    String(error.stack)
      .split('\n')
      .filter((line) => line.trim().startsWith('at '))
      .slice(0, 5)
      .join('\n'),
  );
  process.exit(1);
}
console.log(`Service worker loaded ${loaded} scripts from ${dir}`);
process.exit(0);
