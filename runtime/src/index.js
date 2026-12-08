// What an isolate runs before the SSR bundle: the web APIs that V8 doesn't have. They come from core-js, and the few
// that it doesn't have from `./web.js`. Build it with `pnpm run build:runtime`.

import './web.js';
import 'core-js/web';

export { render } from './render.js';
export { runTimer } from './timers.js';
