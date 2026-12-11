// Nothing happens while a render waits, so instead of waiting out their delays, timers run one after another once the
// render has nothing else to do.

import { currentFrame, runInFrame } from './async-context.js';
import { onRender } from './renders.js';

const timers = new Map();

let now = 0;
let lastId = 0;

/** Run the timer that's due next. Returns whether there was one. */
export function runTimer() {
    const [next] = [...timers].sort(([, a], [, b]) => a.due - b.due);

    if (!next) {
        return false;
    }

    const [id, { run, due, frame }] = next;

    timers.delete(id);
    now = due;
    runInFrame(frame, run, undefined, []);

    return true;
}

// The last page may have left some, such as when it failed...
onRender(() => timers.clear());

/**
 * Run `run` after `delay` milliseconds, which may be longer than `setTimeout` takes, with the `AsyncLocalStorage`
 * stores of now. Returns the timer's ID.
 */
export function schedule(run, delay) {
    timers.set(++lastId, { run, due: now + delay, frame: currentFrame() });

    return lastId;
}

// Like in browsers, a delay that isn't a 32-bit integer overflows, and a negative one is none...
globalThis.setTimeout = (callback, delay, ...args) => schedule(() => callback(...args), Math.max(delay | 0, 0));

// Repeats until the visitor leaves, so no render waits for it...
globalThis.setInterval = () => ++lastId;

globalThis.clearTimeout = globalThis.clearInterval = (id) => {
    timers.delete(id);
};
