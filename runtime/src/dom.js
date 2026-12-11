// The DOM Standard's events, without a DOM: `Event` and `EventTarget`, whose events have no tree to go through, and
// `AbortController` and `AbortSignal`. Also `CustomEvent`, `ErrorEvent` and `MessageEvent`, and `reportError()`.

import { console } from './console.js';
import { showAs } from './inspect.js';
import { defineGlobal, dictionary, illegalConstructor, internal, required, sequence, string, tag } from './idl.js';
import { native } from './native.js';
import { schedule } from './timers.js';

const NONE = 0;
const CAPTURING_PHASE = 1;
const AT_TARGET = 2;
const BUBBLING_PHASE = 3;

/** The events that the runtime fires itself, such as a signal's `abort`. */
const trusted = new WeakSet();

// The same getter for all events, as `isTrusted` is an own property of each...
const { get: isTrusted } = Object.getOwnPropertyDescriptor(
    {
        get isTrusted() {
            return trusted.has(this);
        },
    },
    'isTrusted',
);

/** What `EventTarget` does to events while it dispatches them. */
let dispatching;

export class Event {
    #type;
    #bubbles;
    #cancelable;
    #composed;
    #timeStamp = native.time.now();
    #target = null;
    #currentTarget = null;
    #phase = NONE;
    #stopped = false;
    #stoppedImmediately = false;
    #canceled = false;
    #inPassiveListener = false;
    #dispatching = false;

    constructor(type, eventInitDict = undefined) {
        required(arguments.length, 1, "Event's constructor");

        this.#type = string(type);

        const init = dictionary(eventInitDict, "The event's options");
        this.#bubbles = Boolean(init.bubbles);
        this.#cancelable = Boolean(init.cancelable);
        this.#composed = Boolean(init.composed);

        Object.defineProperty(this, 'isTrusted', { get: isTrusted, enumerable: true });
    }

    get type() {
        return this.#type;
    }

    get target() {
        return this.#target;
    }

    get srcElement() {
        return this.#target;
    }

    get currentTarget() {
        return this.#currentTarget;
    }

    composedPath() {
        return this.#currentTarget === null ? [] : [this.#currentTarget];
    }

    get eventPhase() {
        return this.#phase;
    }

    stopPropagation() {
        this.#stopped = true;
    }

    get cancelBubble() {
        return this.#stopped;
    }

    set cancelBubble(value) {
        if (value) {
            this.#stopped = true;
        }
    }

    stopImmediatePropagation() {
        this.#stopped = true;
        this.#stoppedImmediately = true;
    }

    get bubbles() {
        return this.#bubbles;
    }

    get cancelable() {
        return this.#cancelable;
    }

    get returnValue() {
        return !this.#canceled;
    }

    set returnValue(value) {
        if (!value) {
            this.preventDefault();
        }
    }

    preventDefault() {
        if (this.#cancelable && !this.#inPassiveListener) {
            this.#canceled = true;
        }
    }

    get defaultPrevented() {
        return this.#canceled;
    }

    get composed() {
        return this.#composed;
    }

    get timeStamp() {
        return this.#timeStamp;
    }

    initEvent(type, bubbles = false, cancelable = false) {
        required(arguments.length, 1, 'initEvent');

        if (this.#dispatching) {
            return;
        }

        trusted.delete(this);
        this.#stopped = false;
        this.#stoppedImmediately = false;
        this.#canceled = false;
        this.#target = null;
        this.#type = string(type);
        this.#bubbles = Boolean(bubbles);
        this.#cancelable = Boolean(cancelable);
    }

    static {
        dispatching = {
            start(event, target) {
                if (event.#dispatching) {
                    throw new DOMException('The event is already being dispatched.', 'InvalidStateError');
                }

                event.#dispatching = true;
                event.#target = target;
                event.#currentTarget = target;
                event.#phase = AT_TARGET;
            },
            isStopped: (event) => event.#stopped,
            isStoppedImmediately: (event) => event.#stoppedImmediately,
            setInPassiveListener(event, passive) {
                event.#inPassiveListener = passive;
            },
            end(event) {
                event.#dispatching = false;
                event.#phase = NONE;
                event.#currentTarget = null;
                event.#stopped = false;
                event.#stoppedImmediately = false;

                return !event.#canceled;
            },
        };
    }
}

for (const [name, value] of Object.entries({ NONE, CAPTURING_PHASE, AT_TARGET, BUBBLING_PHASE })) {
    const descriptor = { value, enumerable: true };
    Object.defineProperty(Event, name, descriptor);
    Object.defineProperty(Event.prototype, name, descriptor);
}

tag(Event, 'Event');

/** Fire an event that the runtime made, whose `isTrusted` is true. */
export function fire(target, event) {
    trusted.add(event);

    return target.dispatchEvent(event);
}

/** Abort signals' `addAbortAlgorithm` and `removeAbortAlgorithm`, as `EventTarget` needs them. */
let signals;

export class EventTarget {
    /** The listeners by the type of the event that they listen to. */
    #listeners = new Map();

    addEventListener(type, callback, options = undefined) {
        required(arguments.length, 2, 'addEventListener');

        const eventType = string(type);
        const { capture, once, passive, signal } = listenerOptions(options);

        if (callback === null || callback === undefined) {
            return;
        }

        if (typeof callback !== 'function' && typeof callback !== 'object') {
            throw new TypeError('The listener has to be a function, or an object with a `handleEvent` method.');
        }

        if (signal?.aborted) {
            return;
        }

        let listeners = this.#listeners.get(eventType);

        if (!listeners) {
            listeners = [];
            this.#listeners.set(eventType, listeners);
        }

        if (listeners.some((listener) => listener.callback === callback && listener.capture === capture)) {
            return;
        }

        const listener = { callback, capture, once, passive, removed: false, signal, abortAlgorithm: null };
        listeners.push(listener);

        if (signal) {
            // The signal may outlive the target by far, so it doesn't keep it, or the listener...
            const target = new WeakRef(this);
            const added = new WeakRef(listener);

            listener.abortAlgorithm = Object.assign(
                () => {
                    const listening = added.deref();

                    if (listening) {
                        target.deref()?.#remove(eventType, listening);
                    }
                },
                { isStale: () => added.deref() === undefined },
            );
            signals.addAbortAlgorithm(signal, listener.abortAlgorithm);
        }

        if (eventType === 'abort') {
            signals.listened(this);
        }
    }

    removeEventListener(type, callback, options = undefined) {
        required(arguments.length, 2, 'removeEventListener');

        const eventType = string(type);
        const capture = typeof options === 'boolean' ? options : Boolean(dictionary(options, 'The options').capture);
        const listener = this.#listeners
            .get(eventType)
            ?.find((listener) => listener.callback === callback && listener.capture === capture);

        if (listener) {
            this.#remove(eventType, listener);
        }
    }

    dispatchEvent(event) {
        required(arguments.length, 1, 'dispatchEvent');

        if (!(event instanceof Event)) {
            throw new TypeError('Only an `Event` can be dispatched.');
        }

        dispatching.start(event, this);

        let notCanceled;

        try {
            // A copy, as the listeners may add others, which don't get this event...
            const listeners = [...(this.#listeners.get(event.type) ?? [])];

            // At the target, the listeners for the capturing phase go first...
            this.#invoke(event, listeners, true);

            if (!dispatching.isStopped(event)) {
                this.#invoke(event, listeners, false);
            }
        } finally {
            notCanceled = dispatching.end(event);
        }

        return notCanceled;
    }

    #invoke(event, listeners, capture) {
        for (const listener of listeners) {
            if (listener.removed || listener.capture !== capture) {
                continue;
            }

            if (listener.once) {
                this.#remove(event.type, listener);
            }

            dispatching.setInPassiveListener(event, listener.passive);

            try {
                const { callback } = listener;

                if (typeof callback === 'function') {
                    callback.call(this, event);
                } else {
                    const { handleEvent } = callback;

                    if (typeof handleEvent !== 'function') {
                        throw new TypeError("The listener's `handleEvent` isn't a function.");
                    }

                    handleEvent.call(callback, event);
                }
            } catch (error) {
                reportError(error);
            }

            dispatching.setInPassiveListener(event, false);

            if (dispatching.isStoppedImmediately(event)) {
                return;
            }
        }
    }

    #remove(type, listener) {
        const listeners = this.#listeners.get(type);
        const index = listeners?.indexOf(listener) ?? -1;

        listener.removed = true;

        if (listener.signal) {
            signals.removeAbortAlgorithm(listener.signal, listener.abortAlgorithm);
        }

        if (index !== -1) {
            listeners.splice(index, 1);
        }
    }
}

tag(EventTarget, 'EventTarget');

function listenerOptions(options) {
    if (typeof options === 'boolean') {
        return { capture: options, once: false, passive: false, signal: undefined };
    }

    const { capture, once, passive, signal } = dictionary(options, 'The options');

    if (signal !== undefined && !(signal instanceof AbortSignal)) {
        throw new TypeError('The `signal` option has to be an `AbortSignal`.');
    }

    return { capture: Boolean(capture), once: Boolean(once), passive: Boolean(passive), signal };
}

/**
 * Give a prototype an event handler attribute, such as `onabort`, which adds a listener when it's first set. `started`
 * is called with the target each time a handler is set.
 */
export function defineEventHandler(prototype, type, started = undefined) {
    const handlers = new WeakMap();

    Object.defineProperty(prototype, `on${type}`, {
        get() {
            return handlers.get(this)?.handler ?? null;
        },
        set(value) {
            const handler = typeof value === 'function' || (typeof value === 'object' && value !== null) ? value : null;
            let entry = handlers.get(this);

            if (handler === null) {
                if (entry) {
                    this.removeEventListener(type, entry.listener);
                    handlers.delete(this);
                }

                return;
            }

            if (!entry) {
                const target = this;

                entry = {
                    handler,
                    listener(event) {
                        if (typeof entry.handler === 'function' && entry.handler.call(target, event) === false) {
                            event.preventDefault();
                        }
                    },
                };
                handlers.set(this, entry);
                this.addEventListener(type, entry.listener);
            }

            entry.handler = handler;
            started?.(this);
        },
        enumerable: true,
        configurable: true,
    });
}

export class CustomEvent extends Event {
    #detail;

    constructor(type, eventInitDict = undefined) {
        required(arguments.length, 1, "CustomEvent's constructor");
        super(type, eventInitDict);

        this.#detail = dictionary(eventInitDict, "The event's options").detail ?? null;
    }

    get detail() {
        return this.#detail;
    }

    initCustomEvent(type, bubbles = false, cancelable = false, detail = null) {
        required(arguments.length, 1, 'initCustomEvent');

        if (this.eventPhase !== NONE) {
            return;
        }

        this.initEvent(type, bubbles, cancelable);
        this.#detail = detail;
    }
}

tag(CustomEvent, 'CustomEvent');

export class ErrorEvent extends Event {
    #message;
    #filename;
    #lineno;
    #colno;
    #error;

    constructor(type, eventInitDict = undefined) {
        required(arguments.length, 1, "ErrorEvent's constructor");
        super(type, eventInitDict);

        const init = dictionary(eventInitDict, "The event's options");
        this.#colno = (init.colno ?? 0) >>> 0;
        this.#error = init.error;
        this.#filename = usv(init.filename ?? '');
        this.#lineno = (init.lineno ?? 0) >>> 0;
        this.#message = string(init.message ?? '');
    }

    get message() {
        return this.#message;
    }

    get filename() {
        return this.#filename;
    }

    get lineno() {
        return this.#lineno;
    }

    get colno() {
        return this.#colno;
    }

    get error() {
        return this.#error;
    }
}

tag(ErrorEvent, 'ErrorEvent');

export class MessageEvent extends Event {
    #data;
    #origin;
    #lastEventId;
    #source;
    #ports;

    constructor(type, eventInitDict = undefined) {
        required(arguments.length, 1, "MessageEvent's constructor");
        super(type, eventInitDict);

        const init = dictionary(eventInitDict, "The event's options");
        this.#data = init.data ?? null;
        this.#lastEventId = string(init.lastEventId ?? '');
        this.#origin = usv(init.origin ?? '');
        this.#ports = Object.freeze(init.ports === undefined ? [] : sequence(init.ports, 'The ports'));
        this.#source = init.source ?? null;
    }

    get data() {
        return this.#data;
    }

    get origin() {
        return this.#origin;
    }

    get lastEventId() {
        return this.#lastEventId;
    }

    get source() {
        return this.#source;
    }

    get ports() {
        return this.#ports;
    }

    initMessageEvent(type, bubbles = false, cancelable = false, data = null, origin = '', lastEventId = '') {
        required(arguments.length, 1, 'initMessageEvent');

        if (this.eventPhase !== NONE) {
            return;
        }

        this.initEvent(type, bubbles, cancelable);
        this.#data = data;
        this.#origin = usv(origin);
        this.#lastEventId = string(lastEventId);
    }
}

tag(MessageEvent, 'MessageEvent');

function usv(value) {
    return string(value).toWellFormed();
}

function abortError() {
    return new DOMException('This operation was aborted', 'AbortError');
}

export class AbortSignal extends EventTarget {
    #aborted = false;
    #reason = undefined;
    /** What to do when it's aborted, such as remove a listener, before its `abort` event. */
    #algorithms = new Set();
    /** Whether it was made by `AbortSignal.any()`, to follow other signals. */
    #dependent = false;
    #sources = new Set();
    /** The signals that follow this one, weakly, as it may outlive them by far. */
    #dependents = new Set();
    #pruneAt = 32;
    /** Those that it keeps, until it's aborted, as something listens for their `abort` event. */
    #retained = new Set();
    #algorithmsPruneAt = 32;

    constructor(key = undefined) {
        illegalConstructor(key);
        super();
    }

    static abort(reason = undefined) {
        const signal = new AbortSignal(internal);
        signal.#aborted = true;
        signal.#reason = reason === undefined ? abortError() : reason;

        return signal;
    }

    static timeout(milliseconds) {
        required(arguments.length, 1, 'AbortSignal.timeout');

        const delay = Number(milliseconds);

        if (!Number.isFinite(delay) || Math.trunc(delay) < 0 || Math.trunc(delay) > Number.MAX_SAFE_INTEGER) {
            throw new TypeError(`${milliseconds} isn't a number of milliseconds.`);
        }

        const signal = new AbortSignal(internal);

        schedule(() => AbortSignal.#abort(signal, new DOMException('The signal timed out.', 'TimeoutError')), Math.trunc(delay));

        return signal;
    }

    static any(signals) {
        required(arguments.length, 1, 'AbortSignal.any');

        const sources = sequence(signals, 'The signals').map((signal) => {
            if (!(signal instanceof AbortSignal)) {
                throw new TypeError('AbortSignal.any() takes `AbortSignal`s.');
            }

            return signal;
        });
        const result = new AbortSignal(internal);

        for (const source of sources) {
            if (source.#aborted) {
                result.#aborted = true;
                result.#reason = source.#reason;

                return result;
            }
        }

        result.#dependent = true;

        for (const source of sources) {
            for (const followed of source.#dependent ? source.#sources : [source]) {
                if (!result.#sources.has(followed)) {
                    result.#sources.add(followed);
                    followed.#follow(result);
                }
            }
        }

        return result;
    }

    get aborted() {
        return this.#aborted;
    }

    get reason() {
        return this.#reason;
    }

    throwIfAborted() {
        if (this.#aborted) {
            throw this.#reason;
        }
    }

    #follow(dependent) {
        this.#dependents.add(new WeakRef(dependent));

        if (this.#dependents.size >= this.#pruneAt) {
            for (const reference of this.#dependents) {
                if (reference.deref() === undefined) {
                    this.#dependents.delete(reference);
                }
            }

            this.#pruneAt = Math.max(32, this.#dependents.size * 2);
        }
    }

    /**
     * Keep a signal that follows others while it can still abort, as something listens for it to, unlike one that
     * nothing would notice being aborted.
     */
    static #retain(signal) {
        if (signal.#dependent && !signal.#aborted) {
            for (const source of signal.#sources) {
                source.#retained.add(signal);
            }
        }
    }

    static #abort(signal, reason) {
        if (signal.#aborted) {
            return;
        }

        signal.#aborted = true;
        signal.#reason = reason === undefined ? abortError() : reason;

        const dependents = [];

        for (const reference of signal.#dependents) {
            const dependent = reference.deref();

            if (dependent && !dependent.#aborted) {
                dependent.#aborted = true;
                dependent.#reason = signal.#reason;
                dependents.push(dependent);
            }
        }

        signal.#dependents.clear();
        signal.#retained.clear();

        // The other signals that dependents follow don't need to keep them anymore...
        for (const dependent of dependents) {
            for (const source of dependent.#sources) {
                source.#retained.delete(dependent);
            }
        }

        for (const aborted of [signal, ...dependents]) {
            for (const algorithm of aborted.#algorithms) {
                algorithm();
            }

            aborted.#algorithms.clear();
            fire(aborted, new Event('abort'));
        }
    }

    static {
        signals = {
            addAbortAlgorithm(signal, algorithm) {
                if (signal.#aborted) {
                    return;
                }

                signal.#algorithms.add(algorithm);
                AbortSignal.#retain(signal);

                // Those of listeners whose targets are gone...
                if (signal.#algorithms.size >= signal.#algorithmsPruneAt) {
                    for (const added of signal.#algorithms) {
                        if (added.isStale?.()) {
                            signal.#algorithms.delete(added);
                        }
                    }

                    signal.#algorithmsPruneAt = Math.max(32, signal.#algorithms.size * 2);
                }
            },
            listened(target) {
                if (target instanceof AbortSignal) {
                    AbortSignal.#retain(target);
                }
            },
            removeAbortAlgorithm(signal, algorithm) {
                signal.#algorithms.delete(algorithm);
            },
            abort: (signal, reason) => AbortSignal.#abort(signal, reason),
            create: () => new AbortSignal(internal),
        };
    }
}

defineEventHandler(AbortSignal.prototype, 'abort');
tag(AbortSignal, 'AbortSignal');
showAs(AbortSignal, ({ aborted }) => ({ aborted }));

/** For other APIs: `addAbortAlgorithm`, `removeAbortAlgorithm`, `abort` and `create`, and `listened` for targets. */
export { signals };

export class AbortController {
    #signal = signals.create();

    get signal() {
        return this.#signal;
    }

    abort(reason = undefined) {
        signals.abort(this.#signal, reason);
    }
}

tag(AbortController, 'AbortController');

/** Report an error that nothing caught, such as one in an event listener, to the log. It doesn't fail the render. */
export function reportError(error) {
    required(arguments.length, 1, 'reportError');

    console.error('Uncaught', error);
}

const resolved = Promise.resolve();

/**
 * Run a callback once the current task is done, reporting what it throws. This replaces core-js's, which runs callbacks
 * in batches, in a single promise reaction, so that they'd all have the `AsyncLocalStorage` stores of the first.
 */
export function queueMicrotask(callback) {
    required(arguments.length, 1, 'queueMicrotask');

    if (typeof callback !== 'function') {
        throw new TypeError("queueMicrotask()'s callback has to be a function.");
    }

    resolved.then(() => {
        try {
            callback();
        } catch (error) {
            reportError(error);
        }
    });
}

for (const [name, value] of Object.entries({
    AbortController,
    AbortSignal,
    CustomEvent,
    ErrorEvent,
    Event,
    EventTarget,
    MessageEvent,
    queueMicrotask,
    reportError,
})) {
    defineGlobal(name, value);
}
