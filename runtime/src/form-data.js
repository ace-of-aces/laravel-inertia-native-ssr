// `FormData`, without forms to take entries from. `./fetch.js` encodes it as `multipart/form-data`, and parses it.

import { Blob, File } from './blob.js';
import { defineGlobal, required, tag, usvString } from './idl.js';

export class FormData {
    #entries = [];

    constructor(form = undefined, submitter = undefined) {
        if (form !== undefined || submitter !== undefined) {
            throw new TypeError("There are no forms on the server to take a FormData's entries from.");
        }
    }

    append(name, value, filename = undefined) {
        required(arguments.length, 2, 'append');
        this.#entries.push(entry(arguments.length, name, value, filename));
    }

    delete(name) {
        required(arguments.length, 1, 'delete');

        const key = usvString(name);
        this.#entries = this.#entries.filter(([entryName]) => entryName !== key);
    }

    get(name) {
        required(arguments.length, 1, 'get');

        const key = usvString(name);

        return this.#entries.find(([entryName]) => entryName === key)?.[1] ?? null;
    }

    getAll(name) {
        required(arguments.length, 1, 'getAll');

        const key = usvString(name);

        return this.#entries.filter(([entryName]) => entryName === key).map(([, value]) => value);
    }

    has(name) {
        required(arguments.length, 1, 'has');

        const key = usvString(name);

        return this.#entries.some(([entryName]) => entryName === key);
    }

    set(name, value, filename = undefined) {
        required(arguments.length, 2, 'set');

        const replacement = entry(arguments.length, name, value, filename);
        const index = this.#entries.findIndex(([entryName]) => entryName === replacement[0]);

        if (index === -1) {
            this.#entries.push(replacement);
        } else {
            this.#entries[index] = replacement;
            this.#entries = this.#entries.filter(([entryName], i) => i <= index || entryName !== replacement[0]);
        }
    }

    forEach(callback, thisArg = undefined) {
        required(arguments.length, 1, 'forEach');

        if (typeof callback !== 'function') {
            throw new TypeError("forEach()'s callback has to be a function.");
        }

        for (let index = 0; index < this.#entries.length; index++) {
            const [name, value] = this.#entries[index];
            callback.call(thisArg, value, name, this);
        }
    }

    *entries() {
        // Each step looks at the entries as they are then, as Web IDL's iterators do...
        for (let index = 0; index < this.#entries.length; index++) {
            yield [...this.#entries[index]];
        }
    }

    *keys() {
        for (const [name] of this.entries()) {
            yield name;
        }
    }

    *values() {
        for (const [, value] of this.entries()) {
            yield value;
        }
    }

    [Symbol.iterator]() {
        return this.entries();
    }
}

tag(FormData, 'FormData');

/** An entry, as `append()` and `set()` take it: a string, or a file named `filename` or `blob`. */
function entry(count, name, value, filename) {
    const key = usvString(name);

    if (count > 2 && !(value instanceof Blob)) {
        throw new TypeError('Only a Blob can have a filename.');
    }

    if (!(value instanceof Blob)) {
        return [key, usvString(value)];
    }

    if (value instanceof File && filename === undefined) {
        return [key, value];
    }

    const options = value instanceof File ? { type: value.type, lastModified: value.lastModified } : { type: value.type };

    return [key, new File([value], filename === undefined ? 'blob' : usvString(filename), options)];
}

defineGlobal('FormData', FormData);
