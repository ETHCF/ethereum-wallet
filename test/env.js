process.env.ECF_WALLET_ENV = 'test';

// The DOM must exist before anything loads react-dom: react-dom checks for one
// once, as it loads, and without it falls back to IE9 input-event handling, in
// which a change event never reaches onChange. Mocha requires this file first,
// and as CommonJS it runs in order, unlike the hoisted imports of helper.js.
const { JSDOM } = require('jsdom');

// A URL gives the page an origin, and so a working localStorage.
const jsdom = new JSDOM('', { url: 'http://localhost/' });
global.window = jsdom.window;

// required by `dom-helpers` and various other libraries
global.document = window.document;
global.Element = window.Element;
// required by `react-popper`
global.HTMLElement = window.HTMLElement;
