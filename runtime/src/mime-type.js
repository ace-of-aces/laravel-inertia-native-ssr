// MIME types, parsed and serialized as the MIME Sniffing Standard does, for the types of bodies.

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const QUOTED_STRING_CHARACTERS = /^[\t\x20-\x7e\x80-\xff]*$/;
const HTTP_WHITESPACE = /[\t\n\r ]/;

/** A MIME type: its type and subtype, lowercase, and its parameters, by lowercase name. */
export class MimeType {
    constructor(type, subtype, parameters = new Map()) {
        this.type = type;
        this.subtype = subtype;
        this.parameters = parameters;
    }

    get essence() {
        return `${this.type}/${this.subtype}`;
    }

    toString() {
        let result = this.essence;

        for (const [name, value] of this.parameters) {
            const quoted = value === '' || !TOKEN.test(value);
            result += `;${name}=${quoted ? `"${value.replace(/["\\]/g, '\\$&')}"` : value}`;
        }

        return result;
    }
}

/** Parse a MIME type, or return `null` if it isn't one. */
export function parseMimeType(input) {
    const text = input.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');
    let position = text.indexOf('/');

    if (position === -1) {
        return null;
    }

    const type = text.slice(0, position);
    const semicolon = text.indexOf(';', position + 1);
    const subtype = text.slice(position + 1, semicolon === -1 ? text.length : semicolon).replace(/[\t\n\r ]+$/, '');

    if (!TOKEN.test(type) || !TOKEN.test(subtype)) {
        return null;
    }

    const mimeType = new MimeType(type.toLowerCase(), subtype.toLowerCase());
    position = semicolon === -1 ? text.length : semicolon;

    while (position < text.length) {
        // Past the `;`, and the whitespace after it...
        position++;

        while (position < text.length && HTTP_WHITESPACE.test(text[position])) {
            position++;
        }

        let end = position;

        while (end < text.length && text[end] !== ';' && text[end] !== '=') {
            end++;
        }

        const name = text.slice(position, end).toLowerCase();
        position = end;

        if (position < text.length) {
            if (text[position] === ';') {
                continue;
            }

            position++;
        }

        if (position >= text.length) {
            break;
        }

        let value;

        if (text[position] === '"') {
            [value, position] = quotedString(text, position, true);

            while (position < text.length && text[position] !== ';') {
                position++;
            }
        } else {
            end = text.indexOf(';', position);
            end = end === -1 ? text.length : end;
            value = text.slice(position, end).replace(/[\t\n\r ]+$/, '');
            position = end;

            if (value === '') {
                continue;
            }
        }

        if (
            name !== '' &&
            TOKEN.test(name) &&
            QUOTED_STRING_CHARACTERS.test(value) &&
            !mimeType.parameters.has(name)
        ) {
            mimeType.parameters.set(name, value);
        }
    }

    return mimeType;
}

/**
 * The MIME type of headers' `Content-Type`, as the Fetch Standard extracts it: the last of its values that parses, with
 * the `charset` of an earlier one with the same essence.
 */
export function extractMimeType(headers) {
    const header = headers.get('Content-Type');

    if (header === null) {
        return null;
    }

    let charset = null;
    let essence = null;
    let mimeType = null;

    for (const value of splitHeaderValue(header)) {
        const parsed = parseMimeType(value);

        if (parsed === null || parsed.essence === '*/*') {
            continue;
        }

        mimeType = parsed;

        if (mimeType.essence !== essence) {
            charset = mimeType.parameters.get('charset') ?? null;
            essence = mimeType.essence;
        } else if (!mimeType.parameters.has('charset') && charset !== null) {
            mimeType.parameters.set('charset', charset);
        }
    }

    return mimeType;
}

/** A header's value split at its commas, but not the commas in quoted strings. */
function splitHeaderValue(input) {
    const values = [];
    let position = 0;
    let value = '';

    while (true) {
        while (position < input.length && input[position] !== '"' && input[position] !== ',') {
            value += input[position++];
        }

        if (position < input.length && input[position] === '"') {
            let quoted;
            [quoted, position] = quotedString(input, position, false);
            value += quoted;

            if (position < input.length) {
                continue;
            }
        }

        values.push(value.replace(/^[\t ]+|[\t ]+$/g, ''));
        value = '';

        if (position >= input.length) {
            return values;
        }

        position++;
    }
}

/** A quoted string from its opening quote, as its value or as written, and the position after it. */
function quotedString(input, start, extractValue) {
    let position = start + 1;
    let value = '';

    while (true) {
        while (position < input.length && input[position] !== '"' && input[position] !== '\\') {
            value += input[position++];
        }

        if (position >= input.length) {
            break;
        }

        const character = input[position++];

        if (character === '\\') {
            if (position >= input.length) {
                value += '\\';
                break;
            }

            value += input[position++];
        } else {
            break;
        }
    }

    return [extractValue ? value : input.slice(start, position), position];
}
