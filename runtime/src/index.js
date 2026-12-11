// What an isolate runs before the SSR bundle: the web APIs that V8 doesn't have. Some come from core-js, such as
// `structuredClone` and `DOMException`, but it goes first, as it takes a native `structuredClone` from
// `PerformanceMark`, which would take its own. A few call Rust, through `./native.js`. `./intl.js` shares `Intl`'s
// formatters between renders. `AsyncLocalStorage` and `AsyncResource` are exported, for `node:async_hooks`, rather
// than globals, as in Node, and `inspect`, which Rust describes what pages throw with. Build it with `pnpm run build:runtime`.

import './native.js';
import './webassembly.js';
import './timers.js';
import 'core-js/web';
import './url.js';
import './intl.js';
import './console.js';
import './dom.js';
import './messaging.js';
import './encoding.js';
import './blob.js';
import './form-data.js';
import './headers.js';
import './fetch.js';
import './crypto.js';
import './performance.js';

export { AsyncLocalStorage, AsyncResource } from './async-context.js';
export { inspect } from './inspect.js';
export { render } from './render.js';
export { runTimer } from './timers.js';
