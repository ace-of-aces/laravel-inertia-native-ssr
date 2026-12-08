// Nothing happens while a render waits, so instead of waiting out their delays, timers run one after another once the
// render has nothing else to do.

const timers = new Map();

let now = 0;
let lastId = 0;

/** Run the timer that's due next. Returns whether there was one. */
export function runTimer() {
    const [next] = [...timers].sort(([, a], [, b]) => a.due - b.due);

    if (!next) {
        return false;
    }

    const [id, { run, due }] = next;

    timers.delete(id);
    now = due;
    run();

    return true;
}

export function clearTimers() {
    timers.clear();
}

globalThis.setTimeout = (callback, delay, ...args) => {
    timers.set(++lastId, {
        run: () => callback(...args),
        // Like in browsers, a delay that isn't a 32-bit integer overflows, and a negative one is none...
        due: now + Math.max(delay | 0, 0),
    });

    return lastId;
};

// Repeats until the visitor leaves, so no render waits for it...
globalThis.setInterval = () => ++lastId;

globalThis.clearTimeout = globalThis.clearInterval = (id) => {
    timers.delete(id);
};
