// `MessageChannel` and `MessagePort`, within the isolate, as React sends itself messages to continue later. Each message
// is a task of its own, like a timer that's due at once.

import { defineEventHandler, EventTarget, MessageEvent } from './dom.js';
import { defineGlobal, dictionary, illegalConstructor, internal, required, sequence, tag } from './idl.js';
import { onRender } from './renders.js';

/** The ports with messages to deliver, whose messages a new render drops, as it drops the timers they wait for. */
const pending = new Set();

export class MessagePort extends EventTarget {
    #other = null;
    #queue = [];
    #started = false;
    #closed = false;
    #scheduled = false;

    constructor(key = undefined) {
        illegalConstructor(key);
        super();
    }

    postMessage(message, transfer = undefined) {
        required(arguments.length, 1, 'postMessage');

        const transferList =
            transfer !== undefined && typeof transfer === 'object' && transfer !== null && Symbol.iterator in transfer
                ? sequence(transfer, 'The transfer list')
                : sequence(dictionary(transfer, 'The options').transfer ?? [], 'The transfer list');
        const ports = transferList.filter((value) => value instanceof MessagePort);

        for (const port of ports) {
            if (port === this || port.#closed) {
                throw new DOMException("A port can't be transferred once it's closed, or to itself.", 'DataCloneError');
            }
        }

        const data = structuredClone(message, {
            transfer: transferList.filter((value) => !(value instanceof MessagePort)),
        });
        const target = this.#other;

        if (this.#closed || target === null) {
            return;
        }

        target.#queue.push({ data, ports });
        target.#schedule();
    }

    start() {
        this.#started = true;
        this.#schedule();
    }

    close() {
        this.#closed = true;

        if (this.#other) {
            this.#other.#other = null;
            this.#other = null;
        }
    }

    #schedule() {
        if (this.#started && !this.#scheduled && this.#queue.length > 0) {
            this.#scheduled = true;
            pending.add(this);
            setTimeout(() => this.#deliver());
        }
    }

    #deliver() {
        this.#scheduled = false;
        pending.delete(this);

        const message = this.#queue.shift();

        if (message) {
            this.dispatchEvent(new MessageEvent('message', { data: message.data, ports: message.ports }));
            this.#schedule();
        }
    }

    static entangle(port1, port2) {
        port1.#other = port2;
        port2.#other = port1;
    }

    static drop(port) {
        port.#queue = [];
        port.#scheduled = false;
    }
}

const { entangle, drop } = MessagePort;
delete MessagePort.entangle;
delete MessagePort.drop;

onRender(() => {
    for (const port of pending) {
        drop(port);
    }

    pending.clear();
});

// Setting `onmessage` starts the port, as `start()` does...
defineEventHandler(MessagePort.prototype, 'message', (port) => port.start());
defineEventHandler(MessagePort.prototype, 'messageerror');
tag(MessagePort, 'MessagePort');

export class MessageChannel {
    #port1 = new MessagePort(internal);
    #port2 = new MessagePort(internal);

    constructor() {
        entangle(this.#port1, this.#port2);
    }

    get port1() {
        return this.#port1;
    }

    get port2() {
        return this.#port2;
    }
}

tag(MessageChannel, 'MessageChannel');

defineGlobal('MessageChannel', MessageChannel);
defineGlobal('MessagePort', MessagePort);
