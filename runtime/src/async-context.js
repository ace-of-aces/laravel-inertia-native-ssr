// `AsyncLocalStorage` and `AsyncResource`, for `node:async_hooks`, which Svelte's async rendering needs. The stores are
// in a frame, a map from storage to store, that V8 keeps with each promise reaction made while it's current, as Node's
// does; timers keep it here. Each render starts without one.

import { native as natives } from './native.js';
import { onRender } from './renders.js';

const native = natives.asyncContext;

/** The current frame: `undefined`, or a map of each storage to its store, which never changes once it's current. */
export const currentFrame = () => native.get();

/** Run `fn` in a frame, and go back to the one before. */
export function runInFrame(frame, fn, thisArg, args) {
    const previous = native.get();
    native.set(frame);

    try {
        return Reflect.apply(fn, thisArg, args);
    } finally {
        native.set(previous);
    }
}

onRender(() => native.set(undefined));

/** A frame like the current one, but with a storage's store changed, or removed if `store` is `removed`. */
function frameWith(storage, store) {
    const frame = new Map(native.get());

    if (store === removed) {
        frame.delete(storage);
    } else {
        frame.set(storage, store);
    }

    return frame.size === 0 ? undefined : frame;
}

const removed = Symbol('removed');

let lastAsyncId = 0;

export class AsyncLocalStorage {
    #name;

    constructor(options = undefined) {
        this.#name = options?.name === undefined ? '' : `${options.name}`;
    }

    get name() {
        return this.#name;
    }

    static bind(fn) {
        return AsyncResource.bind(fn);
    }

    static snapshot() {
        const frame = native.get();

        return function runInSnapshot(fn, ...args) {
            return runInFrame(frame, fn, this, args);
        };
    }

    getStore() {
        return native.get()?.get(this);
    }

    run(store, callback, ...args) {
        return runInFrame(frameWith(this, store), callback, undefined, args);
    }

    exit(callback, ...args) {
        return runInFrame(frameWith(this, removed), callback, undefined, args);
    }

    enterWith(store) {
        native.set(frameWith(this, store));
    }

    disable() {
        native.set(frameWith(this, removed));
    }
}

export class AsyncResource {
    #type;
    #frame = native.get();
    #asyncId = ++lastAsyncId;
    #triggerAsyncId;

    constructor(type, options = undefined) {
        if (typeof type !== 'string') {
            throw new TypeError(`An AsyncResource's type has to be a string, not ${typeof type}.`);
        }

        this.#type = type;
        this.#triggerAsyncId = (typeof options === 'number' ? options : options?.triggerAsyncId) ?? 0;
    }

    static bind(fn, type = undefined, thisArg = undefined) {
        return new AsyncResource(type ?? (fn.name || 'bound-anonymous-fn')).bind(fn, thisArg);
    }

    get type() {
        return this.#type;
    }

    runInAsyncScope(fn, thisArg = undefined, ...args) {
        return runInFrame(this.#frame, fn, thisArg, args);
    }

    bind(fn, thisArg = undefined) {
        if (typeof fn !== 'function') {
            throw new TypeError('bind() takes a function.');
        }

        const resource = this;

        const bound = function (...args) {
            return resource.runInAsyncScope(fn, thisArg === undefined ? this : thisArg, ...args);
        };

        Object.defineProperties(bound, {
            length: { value: fn.length, configurable: true },
            asyncResource: { value: this, configurable: true, writable: true, enumerable: true },
        });

        return bound;
    }

    emitDestroy() {
        return this;
    }

    asyncId() {
        return this.#asyncId;
    }

    triggerAsyncId() {
        return this.#triggerAsyncId;
    }
}
