// Nothing happens while a render waits, so instead of waiting out their delays, timers run one after another once the
// render has nothing else to do.

import { currentFrame, runInFrame } from './async-context.js';
import { onRender } from './renders.js';

/** The pending timers, by ID. */
const timers = new Map();

/** The pending timers, and some cleared ones, as a binary heap with the one that's due first first. */
let queue = [];

let now = 0;
let lastId = 0;

/** Whether a timer is due before another, or at the same time but was set before it. */
function before(a, b) {
    return a.due < b.due || (a.due === b.due && a.id < b.id);
}

function push(timer) {
    let index = queue.push(timer) - 1;

    while (index > 0) {
        const parent = (index - 1) >> 1;

        if (!before(queue[index], queue[parent])) {
            break;
        }

        [queue[index], queue[parent]] = [queue[parent], queue[index]];
        index = parent;
    }
}

function pop() {
    const first = queue[0];
    const last = queue.pop();

    if (queue.length > 0) {
        queue[0] = last;

        for (let index = 0; ; ) {
            const left = 2 * index + 1;
            const right = left + 1;
            let smallest = index;

            if (left < queue.length && before(queue[left], queue[smallest])) {
                smallest = left;
            }

            if (right < queue.length && before(queue[right], queue[smallest])) {
                smallest = right;
            }

            if (smallest === index) {
                break;
            }

            [queue[index], queue[smallest]] = [queue[smallest], queue[index]];
            index = smallest;
        }
    }

    return first;
}

/** Run the timer that's due next. Returns whether there was one. */
export function runTimer() {
    while (queue.length > 0) {
        const timer = pop();

        // Unless it was cleared...
        if (timers.get(timer.id) === timer) {
            timers.delete(timer.id);
            now = timer.due;
            runInFrame(timer.frame, timer.run, undefined, []);

            return true;
        }
    }

    return false;
}

// The last page may have left some, such as when it failed...
onRender(() => {
    timers.clear();
    queue = [];
});

/**
 * Run `run` after `delay` milliseconds, which may be longer than `setTimeout` takes, with the `AsyncLocalStorage`
 * stores of now. Returns the timer's ID.
 */
export function schedule(run, delay) {
    const timer = { id: ++lastId, due: now + delay, run, frame: currentFrame() };

    timers.set(timer.id, timer);
    push(timer);

    return timer.id;
}

function clear(id) {
    timers.delete(id);

    // Mostly cleared ones, such as a debounce's, are dropped...
    if (queue.length > 64 && queue.length > timers.size * 2) {
        queue = [];

        for (const timer of timers.values()) {
            push(timer);
        }
    }
}

// Like in browsers, a delay that isn't a 32-bit integer overflows, and a negative one is none...
globalThis.setTimeout = (callback, delay, ...args) => schedule(() => callback(...args), Math.max(delay | 0, 0));

// Repeats until the visitor leaves, so no render waits for it...
globalThis.setInterval = () => ++lastId;

globalThis.clearTimeout = globalThis.clearInterval = (id) => {
    clear(id);
};
