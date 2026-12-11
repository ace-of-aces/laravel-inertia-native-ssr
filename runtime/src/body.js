// The bodies of `Request` and `Response`, in memory, as there are no streams: what they're made from, and how they're
// read, once. `multipart/form-data` is written and parsed here.

import { Blob, File, blobOf, bytesOfBlob } from './blob.js';
import { decodeUtf8, encodeUtf8 } from './encoding.js';
import { FormData } from './form-data.js';
import { copyBytes, isBufferSource, usvString } from './idl.js';
import { extractMimeType } from './mime-type.js';

const SearchParams = globalThis.URLSearchParams;
const formDataEntries = FormData.prototype.entries;
const EMPTY = new Uint8Array(0);

/** A body's bytes, which nothing changes, and whether it's been read. */
export class Body {
    constructor(bytes) {
        this.bytes = bytes;
        this.used = false;
    }
}

/** A body from a `BodyInit`, and the `Content-Type` that it implies, if any. */
export function extractBody(init) {
    if (init instanceof Blob) {
        return [new Body(bytesOfBlob(init)), init.type === '' ? null : init.type];
    }

    if (isBufferSource(init)) {
        return [new Body(copyBytes(init)), null];
    }

    if (init instanceof FormData) {
        const boundary = `----formdata-native-ssr-${randomDigits()}`;

        return [new Body(encodeMultipart(init, boundary)), `multipart/form-data; boundary=${boundary}`];
    }

    if (init instanceof SearchParams) {
        return [new Body(encodeUtf8(init.toString())), 'application/x-www-form-urlencoded;charset=UTF-8'];
    }

    return [new Body(encodeUtf8(usvString(init))), 'text/plain;charset=UTF-8'];
}

/** Add the body's methods and `bodyUsed` to `Request` or `Response`, which keep their bodies in `bodies`. */
export function mixBody(Class, bodies, headersOf) {
    async function consume(object, name, convert) {
        const body = bodies.get(object);

        if (body === undefined && !bodies.has(object)) {
            throw new TypeError(`${name}() has to be called on a ${Class.name}.`);
        }

        if (body?.used) {
            throw new TypeError(`The body has already been read, so ${name}() can't read it again.`);
        }

        if (body) {
            body.used = true;
        }

        return convert(body?.bytes ?? EMPTY, object);
    }

    const methods = {
        arrayBuffer() {
            return consume(this, 'arrayBuffer', (bytes) => bytes.slice().buffer);
        },
        blob() {
            return consume(this, 'blob', (bytes, object) => {
                const mimeType = extractMimeType(headersOf(object));

                return blobOf(bytes, mimeType === null ? '' : `${mimeType}`);
            });
        },
        bytes() {
            return consume(this, 'bytes', (bytes) => bytes.slice());
        },
        formData() {
            return consume(this, 'formData', (bytes, object) => parseFormData(bytes, headersOf(object)));
        },
        json() {
            return consume(this, 'json', (bytes) => JSON.parse(decodeUtf8(bytes)));
        },
        text() {
            return consume(this, 'text', (bytes) => decodeUtf8(bytes));
        },
    };

    for (const [name, method] of Object.entries(methods)) {
        Object.defineProperty(Class.prototype, name, { value: method, writable: true, configurable: true });
    }

    Object.defineProperty(Class.prototype, 'bodyUsed', {
        get() {
            if (!bodies.has(this)) {
                throw new TypeError(`bodyUsed has to be read from a ${Class.name}.`);
            }

            return bodies.get(this)?.used ?? false;
        },
        configurable: true,
    });
}

function parseFormData(bytes, headers) {
    const mimeType = extractMimeType(headers);

    if (mimeType?.essence === 'multipart/form-data' && mimeType.parameters.has('boundary')) {
        return parseMultipart(bytes, mimeType.parameters.get('boundary'));
    }

    if (mimeType?.essence === 'application/x-www-form-urlencoded') {
        const formData = new FormData();

        for (const [name, value] of new SearchParams(decodeUtf8(bytes))) {
            formData.append(name, value);
        }

        return formData;
    }

    throw new TypeError(
        'formData() reads bodies whose Content-Type is multipart/form-data, with a boundary, or ' +
            'application/x-www-form-urlencoded.',
    );
}

function randomDigits() {
    let digits = '';

    for (let i = 0; i < 24; i++) {
        digits += Math.floor(Math.random() * 10);
    }

    return digits;
}

/** Line breaks as CRLF, as they're sent in forms. */
function normalizeLineBreaks(text) {
    return text.replace(/\r(?!\n)|(?<!\r)\n/g, '\r\n');
}

function escapeName(name) {
    return name.replace(/\n/g, '%0A').replace(/\r/g, '%0D').replace(/"/g, '%22');
}

function encodeMultipart(formData, boundary) {
    const chunks = [];
    let length = 0;

    const push = (chunk) => {
        const bytes = typeof chunk === 'string' ? encodeUtf8(chunk) : chunk;
        chunks.push(bytes);
        length += bytes.length;
    };

    for (const [name, value] of formDataEntries.call(formData)) {
        const disposition = `--${boundary}\r\nContent-Disposition: form-data; name="${escapeName(normalizeLineBreaks(name))}"`;

        if (typeof value === 'string') {
            push(`${disposition}\r\n\r\n${normalizeLineBreaks(value)}\r\n`);
        } else {
            const type = value.type === '' ? 'application/octet-stream' : value.type;
            push(`${disposition}; filename="${escapeName(value.name)}"\r\nContent-Type: ${type}\r\n\r\n`);
            push(bytesOfBlob(value));
            push('\r\n');
        }
    }

    push(`--${boundary}--\r\n`);

    const bytes = new Uint8Array(length);
    let offset = 0;

    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    }

    return bytes;
}

function indexOf(bytes, pattern, from) {
    const first = pattern[0];

    for (let index = bytes.indexOf(first, from); index !== -1; index = bytes.indexOf(first, index + 1)) {
        if (index + pattern.length > bytes.length) {
            return -1;
        }

        let found = true;

        for (let offset = 1; offset < pattern.length; offset++) {
            if (bytes[index + offset] !== pattern[offset]) {
                found = false;
                break;
            }
        }

        if (found) {
            return index;
        }
    }

    return -1;
}

function invalidMultipart(why) {
    return new TypeError(`The body isn't valid multipart/form-data: ${why}.`);
}

function unescapeName(name) {
    return name.replace(/%0A/gi, '\n').replace(/%0D/gi, '\r').replace(/%22/g, '"');
}

function parseMultipart(bytes, boundary) {
    const delimiter = encodeUtf8(`--${boundary}`);
    const nextPart = encodeUtf8(`\r\n--${boundary}`);
    const headersEnd = encodeUtf8('\r\n\r\n');
    const formData = new FormData();

    if (indexOf(bytes, delimiter, 0) !== 0) {
        throw invalidMultipart("it doesn't start with its boundary");
    }

    let position = delimiter.length;

    while (true) {
        if (bytes[position] === 0x2d && bytes[position + 1] === 0x2d) {
            return formData;
        }

        if (bytes[position] !== 0x0d || bytes[position + 1] !== 0x0a) {
            throw invalidMultipart('a boundary is followed by neither a line break nor "--"');
        }

        position += 2;

        const end = indexOf(bytes, headersEnd, position);

        if (end === -1) {
            throw invalidMultipart("a part's headers don't end");
        }

        let name = null;
        let filename = null;
        let type = null;

        for (const line of decodeUtf8(bytes.subarray(position, end)).split('\r\n')) {
            const colon = line.indexOf(':');

            if (colon === -1) {
                throw invalidMultipart(`a part has the header line "${line}"`);
            }

            const header = line.slice(0, colon).trim().toLowerCase();
            const value = line.slice(colon + 1).trim();

            if (header === 'content-disposition') {
                if (!/^form-data\s*(;|$)/i.test(value)) {
                    throw invalidMultipart("a part's Content-Disposition isn't form-data");
                }

                for (const [, parameter, quoted, bare] of value.matchAll(
                    /;\s*([^=;\s]+)\s*=\s*(?:"([^"]*)"|([^;]*))/g,
                )) {
                    const parameterValue = unescapeName(quoted ?? bare.trim());

                    if (parameter.toLowerCase() === 'name') {
                        name = parameterValue;
                    } else if (parameter.toLowerCase() === 'filename') {
                        filename = parameterValue;
                    }
                }
            } else if (header === 'content-type') {
                type = value;
            }
        }

        if (name === null) {
            throw invalidMultipart('a part has no name');
        }

        position = end + headersEnd.length;

        const contentEnd = indexOf(bytes, nextPart, position);

        if (contentEnd === -1) {
            throw invalidMultipart("a part doesn't end with the boundary");
        }

        const content = bytes.subarray(position, contentEnd);

        if (filename === null) {
            formData.append(name, decodeUtf8(content));
        } else {
            formData.append(name, new File([content], filename, { type: type ?? 'text/plain' }));
        }

        position = contentEnd + nextPart.length;
    }
}
