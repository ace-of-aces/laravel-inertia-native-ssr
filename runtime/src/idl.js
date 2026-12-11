// Helpers for the web APIs, to take their arguments like Web IDL does.

/** Make a class or object a global, as the web's interfaces are: writable, configurable and not enumerable. */
export function defineGlobal(name, value) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

/** Name a web API's class, and give its instances their `[object Name]`. */
export function tag(Class, name) {
    Object.defineProperty(Class, 'name', { value: name, configurable: true });
    Object.defineProperty(Class.prototype, Symbol.toStringTag, { value: name, configurable: true });
}

/** A `DOMString`: anything as a string, except symbols. */
export function string(value) {
    return `${value}`;
}

/** A `USVString`: a string, with lone surrogates as U+FFFD. */
export function usvString(value) {
    return `${value}`.toWellFormed();
}

/** A `ByteString`: a string whose characters all fit in a byte. */
export function byteString(value) {
    const result = `${value}`;

    if (/[^\0-\xff]/.test(result)) {
        throw new TypeError(`${JSON.stringify(result)} has characters that don't fit in a byte`);
    }

    return result;
}

/** A dictionary: `undefined` and `null` are empty ones, and anything else has to be an object. */
export function dictionary(value, what) {
    if (value === undefined || value === null) {
        return {};
    }

    if (typeof value !== 'object' && typeof value !== 'function') {
        throw new TypeError(`${what} has to be an object`);
    }

    return value;
}

/** One of an enum's values. */
export function enumValue(value, values, what) {
    const result = string(value);

    if (!values.includes(result)) {
        throw new TypeError(`${what} has to be one of ${values.map((v) => `"${v}"`).join(', ')}, not "${result}"`);
    }

    return result;
}

/** Throw unless enough arguments were passed. */
export function required(count, needed, what) {
    if (count < needed) {
        throw new TypeError(`${what} takes ${needed} argument${needed === 1 ? '' : 's'}, but only ${count} were given`);
    }
}

/** A sequence, from an iterable object, converting each item with `convert` as it comes, as Web IDL does. */
export function sequence(value, what, convert = (item) => item) {
    if ((typeof value !== 'object' && typeof value !== 'function') || value === null) {
        throw new TypeError(`${what} has to be an iterable object`);
    }

    const iterator = value[Symbol.iterator];

    if (typeof iterator !== 'function') {
        throw new TypeError(`${what} has to be iterable`);
    }

    return Array.from({ [Symbol.iterator]: () => iterator.call(value) }, (item) => convert(item));
}

/** Whether a value is an `ArrayBuffer`, a `SharedArrayBuffer` or a view of either: a `BufferSource`. */
export function isBufferSource(value) {
    return (
        ArrayBuffer.isView(value) ||
        value instanceof ArrayBuffer ||
        (typeof SharedArrayBuffer === 'function' && value instanceof SharedArrayBuffer)
    );
}

/** The bytes of a `BufferSource`, without copying them: none for a detached buffer. */
export function bytesOf(source) {
    if (ArrayBuffer.isView(source)) {
        return source.buffer.detached
            ? new Uint8Array(0)
            : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    }

    return source.detached ? new Uint8Array(0) : new Uint8Array(source);
}

/** The bytes of a `BufferSource`, copied. */
export function copyBytes(source) {
    return bytesOf(source).slice();
}

/** For interfaces that can't be constructed by scripts: pass it to their constructors to construct them anyway. */
export const internal = Symbol('internal');

export function illegalConstructor(key) {
    if (key !== internal) {
        throw new TypeError('Illegal constructor');
    }
}

const IteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));

/**
 * Give an interface `entries()`, `keys()`, `values()`, `forEach()` and `[Symbol.iterator]()` over its pairs, as Web
 * IDL's pair iterators: `pairsOf` gives an object's pairs, as they are at each step, and throws for other objects.
 */
export function pairIterable(Class, pairsOf) {
    const states = new WeakMap();
    const prototype = Object.create(IteratorPrototype, {
        next: {
            value: function next() {
                const state = states.get(this);

                if (state === undefined) {
                    throw new TypeError(`next() has to be called on a ${Class.name} Iterator.`);
                }

                const pairs = pairsOf(state.target);

                if (state.index >= pairs.length) {
                    return { value: undefined, done: true };
                }

                const [key, value] = pairs[state.index++];

                return { value: state.kind === 'keys' ? key : state.kind === 'values' ? value : [key, value], done: false };
            },
            writable: true,
            enumerable: true,
            configurable: true,
        },
        [Symbol.toStringTag]: { value: `${Class.name} Iterator`, configurable: true },
    });

    const methods = {
        forEach(callback, thisArg = undefined) {
            pairsOf(this);
            required(arguments.length, 1, 'forEach');

            if (typeof callback !== 'function') {
                throw new TypeError("forEach()'s callback has to be a function.");
            }

            for (let index = 0; index < pairsOf(this).length; index++) {
                const [key, value] = pairsOf(this)[index];
                callback.call(thisArg, value, key, this);
            }
        },
    };

    for (const kind of ['entries', 'keys', 'values']) {
        methods[kind] = {
            [kind]() {
                pairsOf(this);

                const iterator = Object.create(prototype);
                states.set(iterator, { target: this, kind, index: 0 });

                return iterator;
            },
        }[kind];
    }

    for (const [name, method] of Object.entries(methods)) {
        Object.defineProperty(Class.prototype, name, { value: method, writable: true, enumerable: true, configurable: true });
    }

    Object.defineProperty(Class.prototype, Symbol.iterator, {
        value: methods.entries,
        writable: true,
        configurable: true,
    });
}
