// `Blob` and `File`, with their bytes in memory. There's no `stream()`, as there are no streams.

import { decodeUtf8, encodeUtf8 } from './encoding.js';
import { showAs } from './inspect.js';
import { bytesOf, defineGlobal, dictionary, enumValue, isBufferSource, required, sequence, tag, usvString } from './idl.js';

/** The bytes of a blob, which it never gives out, as blobs can't change. */
let bytesOfBlob;

/** A blob of bytes that nothing else has, without copying them. */
let blobOf;

export class Blob {
    #bytes;
    #type;

    constructor(blobParts = undefined, options = undefined) {
        const parts = blobParts === undefined ? [] : sequence(blobParts, "Blob's parts", convertPart);
        const { endings, type } = dictionary(options, "The blob's options");
        const lineEndings = endings === undefined ? 'transparent' : enumValue(endings, ['transparent', 'native'], 'endings');

        this.#bytes = concatParts(parts, lineEndings);
        this.#type = mimeType(type === undefined ? '' : type);
    }

    get size() {
        return this.#bytes.length;
    }

    get type() {
        return this.#type;
    }

    slice(start = undefined, end = undefined, contentType = undefined) {
        const size = this.#bytes.length;
        const from = relative(start === undefined ? 0 : clamp(start), size);
        const to = relative(end === undefined ? size : clamp(end), size);
        const blob = new Blob();

        blob.#bytes = this.#bytes.subarray(from, Math.max(from, to));
        blob.#type = contentType === undefined ? '' : mimeType(contentType);

        return blob;
    }

    text() {
        return Promise.resolve(decodeUtf8(this.#bytes));
    }

    arrayBuffer() {
        return Promise.resolve(this.#bytes.slice().buffer);
    }

    bytes() {
        return Promise.resolve(this.#bytes.slice());
    }

    static {
        bytesOfBlob = (blob) => blob.#bytes;
        blobOf = (bytes, type) => {
            const blob = new Blob();
            blob.#bytes = bytes;
            blob.#type = mimeType(type);

            return blob;
        };
    }
}

tag(Blob, 'Blob');
showAs(Blob, ({ size, type }) => ({ size, type }));

export { blobOf, bytesOfBlob };

function convertPart(part) {
    if (part instanceof Blob) {
        return bytesOfBlob(part);
    }

    if (isBufferSource(part)) {
        return bytesOf(part).slice();
    }

    return usvString(part);
}

function concatParts(parts, endings) {
    const chunks = parts.map((part) => {
        if (typeof part !== 'string') {
            return part;
        }

        // There's no other platform than Unix here...
        return encodeUtf8(endings === 'native' ? part.replace(/\r\n|\r/g, '\n') : part);
    });
    const bytes = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
    let offset = 0;

    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }

    return bytes;
}

/** A blob's type: lowercase when it's all printable ASCII, and empty otherwise. */
function mimeType(type) {
    const text = `${type}`;

    return /^[\x20-\x7e]*$/.test(text) ? text.toLowerCase() : '';
}

/** A `[Clamp] long long`. */
function clamp(value) {
    const number = Number(value);

    if (Number.isNaN(number)) {
        return 0;
    }

    const clamped = Math.min(Math.max(number, -(2 ** 63)), 2 ** 63 - 1);
    const rounded = Math.round(clamped);

    // Halfway between two integers, the even one...
    return Math.abs(clamped % 1) === 0.5 && rounded % 2 !== 0 ? rounded - 1 : rounded;
}

function relative(position, size) {
    return position < 0 ? Math.max(size + position, 0) : Math.min(position, size);
}

export class File extends Blob {
    #name;
    #lastModified;

    constructor(fileBits, fileName, options = undefined) {
        required(arguments.length, 2, "File's constructor");
        super(fileBits, options);

        this.#name = usvString(fileName);

        const { lastModified } = dictionary(options, "The file's options");
        const time = lastModified === undefined ? Date.now() : Number(lastModified);

        this.#lastModified = Number.isFinite(time) ? Math.trunc(time) : 0;
    }

    get name() {
        return this.#name;
    }

    get lastModified() {
        return this.#lastModified;
    }

    get webkitRelativePath() {
        return '';
    }
}

tag(File, 'File');
showAs(File, ({ size, type, name, lastModified }) => ({ size, type, name, lastModified }));

defineGlobal('Blob', Blob);
defineGlobal('File', File);
