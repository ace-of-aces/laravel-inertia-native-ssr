// The web APIs that Inertia and its adapters need and core-js doesn't have, as far as they need them.

import './timers.js';

globalThis.TextEncoder = class TextEncoder {
    encode(text = '') {
        const bytes = encodeURIComponent(String(text).toWellFormed()).match(/%..|./g) ?? [];

        return Uint8Array.from(bytes, (byte) =>
            byte.length === 1 ? byte.charCodeAt() : Number.parseInt(byte.slice(1), 16),
        );
    }
};

// React sends itself messages to continue later...
globalThis.MessageChannel = class MessageChannel {
    port1 = new MessagePort(() => this.port2);
    port2 = new MessagePort(() => this.port1);
};

class MessagePort {
    onmessage = null;
    #recipient;

    constructor(recipient) {
        this.#recipient = recipient;
    }

    postMessage(data) {
        setTimeout(() => this.#recipient().onmessage?.({ data }));
    }
}

// Inertia checks whether data is one of these...
globalThis.Blob = class Blob {};
globalThis.File = class File extends Blob {};
globalThis.FormData = class FormData {};
