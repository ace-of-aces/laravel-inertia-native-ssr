// `FormData`, without forms to take entries from. `./fetch.js` encodes it as `multipart/form-data`, and parses it.

import { Blob, File } from './blob.js';
import { showAs } from './inspect.js';
import { defineGlobal, pairIterable, required, tag, usvString } from './idl.js';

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

    static {
        pairIterable(FormData, (formData) => formData.#entries);
    }
}

tag(FormData, 'FormData');
showAs(FormData, (formData) => {
    const fields = {};

    for (const [name, value] of formData) {
        fields[name] = Object.hasOwn(fields, name) ? [fields[name], value].flat() : value;
    }

    return fields;
});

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
