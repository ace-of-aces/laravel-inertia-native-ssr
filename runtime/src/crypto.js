// `crypto`: random values and UUIDs, from the operating system, and `crypto.subtle.digest()`, which Svelte uses to
// hash, through Rust. The rest of `crypto.subtle` rejects, as keys and ciphers have little to do on a page's server.

import { bytesOf, copyBytes, defineGlobal, dictionary, illegalConstructor, internal, isBufferSource, required, string, tag } from './idl.js';
import { native as natives } from './native.js';

const native = natives.crypto;
const DOMExceptionClass = globalThis.DOMException;

const typedArrayName = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Int8Array.prototype),
    Symbol.toStringTag,
).get;

const INTEGER_ARRAYS = new Set([
    'Int8Array',
    'Uint8Array',
    'Uint8ClampedArray',
    'Int16Array',
    'Uint16Array',
    'Int32Array',
    'Uint32Array',
    'BigInt64Array',
    'BigUint64Array',
]);

const DIGESTS = new Map(['SHA-1', 'SHA-256', 'SHA-384', 'SHA-512'].map((name) => [name.toLowerCase(), name]));

/** The error that `getRandomValues()` throws for more than 65536 bytes, as browsers and Node have it. */
export class QuotaExceededError extends DOMExceptionClass {
    #quota;
    #requested;

    constructor(message = '', options = undefined) {
        super(message, 'QuotaExceededError');

        const { quota, requested } = dictionary(options, "The error's options");
        this.#quota = quota === undefined ? null : finite(quota, 'quota');
        this.#requested = requested === undefined ? null : finite(requested, 'requested');

        if (this.#quota !== null && this.#requested !== null && this.#requested < this.#quota) {
            throw new RangeError("What's requested can't be less than the quota that it exceeds.");
        }
    }

    get quota() {
        return this.#quota;
    }

    get requested() {
        return this.#requested;
    }
}

tag(QuotaExceededError, 'QuotaExceededError');

function finite(value, what) {
    const number = Number(value);

    if (!Number.isFinite(number) || number < 0) {
        throw new RangeError(`The ${what} has to be a finite number that isn't negative.`);
    }

    return number;
}

export class CryptoKey {
    constructor(key = undefined) {
        illegalConstructor(key);
    }
}

tag(CryptoKey, 'CryptoKey');

export class SubtleCrypto {
    constructor(key = undefined) {
        illegalConstructor(key);
    }

    async digest(algorithm, data) {
        required(arguments.length, 2, 'digest');

        const name = algorithmName(algorithm);

        if (!isBufferSource(data)) {
            throw new TypeError('digest() hashes an ArrayBuffer, or a view of one.');
        }

        const digest = DIGESTS.get(name.toLowerCase());

        if (digest === undefined) {
            throw new DOMExceptionClass(
                `digest() hashes with SHA-1, SHA-256, SHA-384 or SHA-512, not ${name}.`,
                'NotSupportedError',
            );
        }

        // The data is copied before the promise resolves, as it would be in a browser, though it's hashed right away...
        return native.digest(digest, copyBytes(data));
    }
}

for (const method of [
    'encrypt',
    'decrypt',
    'sign',
    'verify',
    'generateKey',
    'deriveKey',
    'deriveBits',
    'importKey',
    'exportKey',
    'wrapKey',
    'unwrapKey',
]) {
    Object.defineProperty(SubtleCrypto.prototype, method, {
        value: {
            async [method]() {
                throw new DOMExceptionClass(
                    `crypto.subtle.${method}() isn't available when rendering on the server; only digest() is.`,
                    'NotSupportedError',
                );
            },
        }[method],
        writable: true,
        enumerable: true,
        configurable: true,
    });
}

tag(SubtleCrypto, 'SubtleCrypto');

/** An `AlgorithmIdentifier`'s name. */
function algorithmName(algorithm) {
    if ((typeof algorithm === 'object' && algorithm !== null) || typeof algorithm === 'function') {
        if (algorithm.name === undefined) {
            throw new TypeError("The algorithm has no name.");
        }

        return string(algorithm.name);
    }

    return string(algorithm);
}

const subtle = new SubtleCrypto(internal);

export class Crypto {
    constructor(key = undefined) {
        illegalConstructor(key);
    }

    get subtle() {
        return subtle;
    }

    getRandomValues(array) {
        required(arguments.length, 1, 'getRandomValues');

        if (!ArrayBuffer.isView(array)) {
            throw new TypeError('getRandomValues() fills a typed array.');
        }

        if (!INTEGER_ARRAYS.has(typedArrayName.call(array))) {
            throw new DOMExceptionClass('getRandomValues() fills a typed array of integers.', 'TypeMismatchError');
        }

        if (array.byteLength > 65536) {
            throw new QuotaExceededError(`getRandomValues() fills up to 65536 bytes, not ${array.byteLength}.`);
        }

        native.fillRandom(bytesOf(array));

        return array;
    }

    randomUUID() {
        const bytes = new Uint8Array(16);
        native.fillRandom(bytes);

        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;

        const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
}

tag(Crypto, 'Crypto');

defineGlobal('Crypto', Crypto);
defineGlobal('CryptoKey', CryptoKey);
defineGlobal('SubtleCrypto', SubtleCrypto);
defineGlobal('QuotaExceededError', QuotaExceededError);
Object.defineProperty(globalThis, 'crypto', { value: new Crypto(internal), writable: true, configurable: true });
