// `TextEncoder` and `TextDecoder`. UTF-8 goes through Rust; UTF-16 and windows-1252 (which `latin1` and `ascii` are
// labels of) are decoded here. Other encodings throw a `RangeError`, as unknown ones do: pages that need them are rare.

import { bytesOf, defineGlobal, dictionary, isBufferSource, required, string, tag } from './idl.js';
import { native } from './native.js';

const LABELS = new Map();

for (const [encoding, labels] of Object.entries({
    'utf-8': ['unicode-1-1-utf-8', 'unicode11utf8', 'unicode20utf8', 'utf-8', 'utf8', 'x-unicode20utf8'],
    'utf-16be': ['unicodefffe', 'utf-16be'],
    'utf-16le': ['csunicode', 'iso-10646-ucs-2', 'ucs-2', 'unicode', 'unicodefeff', 'utf-16', 'utf-16le'],
    'windows-1252': [
        'ansi_x3.4-1968',
        'ascii',
        'cp1252',
        'cp819',
        'csisolatin1',
        'ibm819',
        'iso-8859-1',
        'iso-ir-100',
        'iso8859-1',
        'iso88591',
        'iso_8859-1',
        'iso_8859-1:1987',
        'l1',
        'latin1',
        'us-ascii',
        'windows-1252',
        'x-cp1252',
    ],
})) {
    for (const label of labels) {
        LABELS.set(label, encoding);
    }
}

/** The characters of windows-1252's bytes 0x80 to 0x9F, which aren't the same as their code points. */
const WINDOWS_1252 = [
    0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
    0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

const EMPTY = new Uint8Array(0);

/**
 * The decoders, by encoding: each decodes as much of the bytes as it can, and returns the text and the bytes that it
 * left for the next call, as they may be the start of a character, when `stream` is true.
 */
const DECODERS = {
    'utf-8'(bytes, fatal, stream) {
        const held = stream ? incompleteUtf8(bytes) : 0;
        const text = native.encoding.decode(held ? bytes.subarray(0, bytes.length - held) : bytes, fatal);

        if (text === null) {
            throw new TypeError('The data is not valid UTF-8.');
        }

        return [text, held ? bytes.slice(bytes.length - held) : EMPTY];
    },
    'utf-16le': (bytes, fatal, stream) => decodeUtf16(bytes, fatal, stream, true),
    'utf-16be': (bytes, fatal, stream) => decodeUtf16(bytes, fatal, stream, false),
    'windows-1252'(bytes) {
        let text = '';

        for (let start = 0; start < bytes.length; start += 8192) {
            const codes = Array.from(bytes.subarray(start, start + 8192), (byte) =>
                byte >= 0x80 && byte <= 0x9f ? WINDOWS_1252[byte - 0x80] : byte,
            );
            text += String.fromCharCode(...codes);
        }

        return [text, EMPTY];
    },
};

/** How many bytes at the end start a UTF-8 sequence that more bytes could complete. */
function incompleteUtf8(bytes) {
    const end = bytes.length;

    for (let back = 1; back <= Math.min(3, end); back++) {
        const lead = bytes[end - back];

        // A continuation byte, of a lead byte further back...
        if (lead >= 0x80 && lead <= 0xbf) {
            continue;
        }

        const length = lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 : lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;

        if (length <= back) {
            return 0;
        }

        // The second byte's range depends on the lead's, so that a sequence can't be too long or a surrogate...
        if (back >= 2) {
            const second = bytes[end - back + 1];
            const [low, high] =
                lead === 0xe0 ? [0xa0, 0xbf] : lead === 0xed ? [0x80, 0x9f] : lead === 0xf0 ? [0x90, 0xbf] : lead === 0xf4 ? [0x80, 0x8f] : [0x80, 0xbf];

            if (second < low || second > high) {
                return 0;
            }
        }

        return back;
    }

    return 0;
}

function decodeUtf16(bytes, fatal, stream, littleEndian) {
    let end = bytes.length - (bytes.length % 2);

    // A high surrogate at the end may get its low one with the next bytes...
    if (stream && end >= 2) {
        const last = littleEndian ? bytes[end - 2] | (bytes[end - 1] << 8) : (bytes[end - 2] << 8) | bytes[end - 1];

        if (last >= 0xd800 && last <= 0xdbff) {
            end -= 2;
        }
    }

    const units = [];
    let text = '';

    for (let index = 0; index < end; index += 2) {
        units.push(littleEndian ? bytes[index] | (bytes[index + 1] << 8) : (bytes[index] << 8) | bytes[index + 1]);

        if (units.length === 8192) {
            text += String.fromCharCode(...units);
            units.length = 0;
        }
    }

    text += String.fromCharCode(...units);

    const odd = !stream && bytes.length % 2 === 1;

    if (fatal && (odd || !text.isWellFormed())) {
        throw new TypeError(`The data is not valid ${littleEndian ? 'UTF-16LE' : 'UTF-16BE'}.`);
    }

    return [text.toWellFormed() + (odd ? '�' : ''), stream ? bytes.slice(end) : EMPTY];
}

export class TextDecoder {
    #encoding;
    #fatal;
    #ignoreBOM;
    #pending = EMPTY;
    #bomSeen = false;
    #streaming = false;

    constructor(label = 'utf-8', options = undefined) {
        const name = string(label)
            .replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '')
            .toLowerCase();
        const encoding = LABELS.get(name);
        const { fatal, ignoreBOM } = dictionary(options, "The decoder's options");

        if (!encoding) {
            throw new RangeError(`The encoding "${label}" isn't supported.`);
        }

        this.#encoding = encoding;
        this.#fatal = Boolean(fatal);
        this.#ignoreBOM = Boolean(ignoreBOM);
    }

    get encoding() {
        return this.#encoding;
    }

    get fatal() {
        return this.#fatal;
    }

    get ignoreBOM() {
        return this.#ignoreBOM;
    }

    decode(input = undefined, options = undefined) {
        if (input !== undefined && !isBufferSource(input)) {
            throw new TypeError('decode() takes an ArrayBuffer, or a view of one.');
        }

        const stream = Boolean(dictionary(options, 'The options').stream);

        if (!this.#streaming) {
            this.#pending = EMPTY;
            this.#bomSeen = false;
        }

        this.#streaming = stream;

        const bytes = input === undefined ? EMPTY : bytesOf(input);
        const all = this.#pending.length ? concat(this.#pending, bytes) : bytes;
        let text;

        try {
            [text, this.#pending] = DECODERS[this.#encoding](all, this.#fatal, stream);
        } catch (error) {
            this.#pending = EMPTY;
            this.#streaming = false;

            throw error;
        }

        if (!this.#bomSeen && text.length > 0) {
            this.#bomSeen = true;

            if (!this.#ignoreBOM && text.charCodeAt(0) === 0xfeff && this.#encoding !== 'windows-1252') {
                return text.slice(1);
            }
        }

        return text;
    }
}

tag(TextDecoder, 'TextDecoder');

function concat(first, second) {
    const bytes = new Uint8Array(first.length + second.length);
    bytes.set(first);
    bytes.set(second, first.length);

    return bytes;
}

export class TextEncoder {
    get encoding() {
        return 'utf-8';
    }

    encode(input = '') {
        return native.encoding.encode(string(input));
    }

    encodeInto(source, destination) {
        required(arguments.length, 2, 'encodeInto');

        const text = string(source);

        if (!(destination instanceof Uint8Array)) {
            throw new TypeError('encodeInto() writes into a Uint8Array.');
        }

        const [read, written] = native.encoding.encodeInto(text, destination);

        return { read, written };
    }
}

tag(TextEncoder, 'TextEncoder');

/** Decode UTF-8, as the Encoding Standard's "UTF-8 decode" does: with invalid bytes as U+FFFD, and without a BOM. */
export function decodeUtf8(bytes) {
    const text = native.encoding.decode(bytes, false);

    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Encode text as UTF-8. */
export function encodeUtf8(text) {
    return native.encoding.encode(text);
}

defineGlobal('TextDecoder', TextDecoder);
defineGlobal('TextEncoder', TextEncoder);
