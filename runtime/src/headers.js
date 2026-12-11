// `Headers`, as `Request` and `Response` have them. There's no `fetch()` to send them with, so they aren't filtered
// for what a browser keeps scripts from sending or seeing, as they aren't in Node either.

import { showAs } from './inspect.js';
import { byteString, defineGlobal, pairIterable, required, sequence, tag } from './idl.js';

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const INVALID_VALUE = /[\0\n\r]/;
const SURROUNDING_WHITESPACE = /^[\t\n\r ]+|[\t\n\r ]+$/g;

/** Make headers immutable, as a `Response.error()`'s are, and tell whether they are. */
let freeze;
let isFrozen;

/** Fill headers with a `HeadersInit`: pairs, or a record of names and values. */
let fill;

export class Headers {
    /** The headers, by lowercase name, in the order they were added. */
    #list = [];
    #immutable = false;

    /** The headers sorted by name, with the values of each but `set-cookie` combined, until they change. */
    #sorted = null;

    constructor(init = undefined) {
        if (init !== undefined) {
            fill(this, init);
        }
    }

    append(name, value) {
        required(arguments.length, 2, 'append');

        const [key, normalized] = this.#header(name, value);
        this.#list.push([key, normalized]);
        this.#sorted = null;
    }

    delete(name) {
        required(arguments.length, 1, 'delete');

        const key = this.#name(name);

        if (this.#immutable) {
            throw new TypeError("The headers can't be changed.");
        }

        this.#list = this.#list.filter(([header]) => header !== key);
        this.#sorted = null;
    }

    get(name) {
        required(arguments.length, 1, 'get');

        const key = this.#name(name);
        const values = this.#list.filter(([header]) => header === key).map(([, value]) => value);

        return values.length ? values.join(', ') : null;
    }

    getSetCookie() {
        return this.#list.filter(([header]) => header === 'set-cookie').map(([, value]) => value);
    }

    has(name) {
        required(arguments.length, 1, 'has');

        const key = this.#name(name);

        return this.#list.some(([header]) => header === key);
    }

    set(name, value) {
        required(arguments.length, 2, 'set');

        const [key, normalized] = this.#header(name, value);
        const index = this.#list.findIndex(([header]) => header === key);

        if (index === -1) {
            this.#list.push([key, normalized]);
        } else {
            this.#list = this.#list.filter(([header], i) => i <= index || header !== key);
            this.#list[index] = [key, normalized];
        }

        this.#sorted = null;
    }

    #name(name) {
        const key = byteString(name);

        if (!TOKEN.test(key)) {
            throw new TypeError(`"${key}" isn't a valid header name.`);
        }

        return key.toLowerCase();
    }

    #header(name, value) {
        const key = this.#name(name);
        const normalized = byteString(value).replace(SURROUNDING_WHITESPACE, '');

        if (INVALID_VALUE.test(normalized)) {
            throw new TypeError(`The value of the header "${key}" has a null byte or a line break.`);
        }

        if (this.#immutable) {
            throw new TypeError("The headers can't be changed.");
        }

        return [key, normalized];
    }

    #pairs() {
        if (this.#sorted === null) {
            const names = [...new Set(this.#list.map(([name]) => name))].sort();

            this.#sorted = names.flatMap((name) =>
                name === 'set-cookie'
                    ? this.getSetCookie().map((value) => [name, value])
                    : [[name, this.get(name)]],
            );
        }

        return this.#sorted;
    }

    static {
        pairIterable(Headers, (headers) => headers.#pairs());

        freeze = (headers) => {
            headers.#immutable = true;
        };
        isFrozen = (headers) => headers.#immutable;

        fill = (headers, init) => {
            if ((typeof init !== 'object' && typeof init !== 'function') || init === null) {
                throw new TypeError('Headers are given as pairs of names and values, or an object of them.');
            }

            const iterator = init[Symbol.iterator];

            if (iterator !== undefined && iterator !== null) {
                const pairs = sequence(init, 'The headers', (pair) => sequence(pair, 'Each header', byteString));

                for (const pair of pairs) {
                    if (pair.length !== 2) {
                        throw new TypeError('Each header has to be a pair of a name and a value.');
                    }

                    headers.append(pair[0], pair[1]);
                }

                return;
            }

            // A record: the own enumerable properties, in order, converted as they're read...
            const record = [];

            for (const key of Reflect.ownKeys(init)) {
                const descriptor = Reflect.getOwnPropertyDescriptor(init, key);

                if (descriptor?.enumerable) {
                    if (typeof key === 'symbol') {
                        throw new TypeError("A header's name can't be a symbol.");
                    }

                    record.push([byteString(key), byteString(init[key])]);
                }
            }

            for (const [name, value] of record) {
                headers.append(name, value);
            }
        };
    }
}

tag(Headers, 'Headers');
showAs(Headers, (headers) => Object.fromEntries(headers));

export { fill, freeze, isFrozen };

defineGlobal('Headers', Headers);
