// ES module dependencies, such as @metamask/utils, import the CommonJS debug
// module. With @babel/register's loader hook in place, Node gives that
// module's own require calls ES namespaces when an ES module loads it first, so
// debug would export an object. Load it through require before anything imports it.
require('debug');
// Babel compiles the project, and upstream packages that only a bundler can
// load: NftController's @metamask/assets-controllers loads
// @metamask/phishing-controller, an ES module that imports a named export
// from CommonJS punycode, which Node's loader cannot provide. Compiled to
// CommonJS, as webpack does, the import works.
// @ledgerhq/device-transport-kit-web-hid exports only an ES module entry, and
// that module imports directories, so it is compiled too and resolved by path.
require('@babel/register').default({
  ignore: [
    /node_modules\/(?!@metamask\/(?:assets-controllers|phishing-controller)\/|@ledgerhq\/device-transport-kit-web-hid\/)/u,
  ],
});

const Module = require('module');
const path = require('path');

const ledgerWebHid = '@ledgerhq/device-transport-kit-web-hid';
const ledgerWebHidEntry = path.join(
  __dirname,
  '../node_modules',
  ledgerWebHid,
  'lib/esm/index.js',
);
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  return resolveFilename.call(
    this,
    request === ledgerWebHid ? ledgerWebHidEntry : request,
    ...args,
  );
};

require('./helper');

// react-redux 9 exports read-only getters, which sinon cannot stub. Tests stub
// its hooks, so every importer gets a plain copy of the exports instead. The
// copy keeps the ES module flag so Babel's imports share it rather than wrap it.
require('react-redux');

const reactReduxModule = require.cache[require.resolve('react-redux')];
reactReduxModule.exports = Object.defineProperty(
  { ...reactReduxModule.exports },
  '__esModule',
  { value: true },
);

window.SVGPathElement = window.SVGPathElement || { prototype: {} };
global.indexedDB = {};
