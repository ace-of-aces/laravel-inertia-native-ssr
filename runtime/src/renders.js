// What the runtime keeps between renders, which each page starts without, so that what one page leaves behind, such as
// a timer or a console group, doesn't reach the next.

const resets = [];

/** Run `reset` before each render. */
export function onRender(reset) {
    resets.push(reset);
}

export function startRender() {
    for (const reset of resets) {
        reset();
    }
}
