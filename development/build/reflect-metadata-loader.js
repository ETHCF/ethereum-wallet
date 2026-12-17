const METADATA_API =
  /\bReflect\.(?:decorate|metadata|defineMetadata|hasMetadata|hasOwnMetadata|getMetadata|getOwnMetadata|getMetadataKeys|getOwnMetadataKeys|deleteMetadata)\b/u;

// Some builds are minified onto one line, so look for an export anywhere.
const ES_MODULE =
  /^\s*import[\s{*"']|\bexport\s*\{|\bexport\s+(?:default|const|let|var|function|async|class)\b/mu;

/**
 * The Ledger Device Management Kit uses inversify, which reads and writes
 * decorator metadata through the global Reflect object. The kit imports the
 * reflect-metadata polyfill to add those methods to Reflect, but SES lockdown
 * has frozen Reflect, so the polyfill throws ("Cannot define property decorate,
 * object is not extensible") and stops the whole bundle from loading.
 *
 * Give each module that uses the metadata API its own Reflect instead: the
 * frozen intrinsic as prototype, plus the methods of reflect-metadata's
 * no-conflict build, which keeps its metadata in that one shared module and
 * never touches the global. The webpack config replaces the global polyfill
 * itself with an empty module.
 *
 * @param {string} source - A module that calls the Reflect metadata API
 * @returns {string} The module with a local Reflect
 */
module.exports = function provideReflectMetadata(source) {
  if (!METADATA_API.test(source)) {
    return source;
  }
  if (
    /\b(?:var|let|const|function|class)\s+Reflect\b|\bReflect\s*=(?!=)/u.test(
      source,
    )
  ) {
    throw new Error(
      `${this.resourcePath} assigns Reflect; update reflect-metadata-loader`,
    );
  }
  const define =
    'const Reflect = Object.freeze(Object.assign(Object.create(globalThis.Reflect), __ecfReflectMetadata));';
  if (ES_MODULE.test(source)) {
    return `import * as __ecfReflectMetadata from "reflect-metadata/no-conflict";\n${define}\n${source}`;
  }
  // Keep a CommonJS "use strict" directive first, where it takes effect.
  const [prologue] = source.match(/^\s*(?:["']use strict["'];?)?/u);
  return `${prologue}\nconst __ecfReflectMetadata = require("reflect-metadata/no-conflict");\n${define}\n${source.slice(prologue.length)}`;
};
