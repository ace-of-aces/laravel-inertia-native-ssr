// How the console shows values, like Node's `util.inspect()` and `util.format()`, but always on one line, as each call
// is one line of the log. Objects can show themselves with Node's `util.inspect.custom` symbol.

export const custom = Symbol.for('nodejs.util.inspect.custom');

/** Show the objects of a web API's class as Node does: the class's name, and what `fields` gives for an object. */
export function showAs(Class, fields) {
    const name = Class.name;

    Object.defineProperty(Class.prototype, custom, {
        value(depth) {
            return depth < 0 ? `[${name}]` : `${name} ${inspect(fields(this), { depth })}`;
        },
        writable: true,
        configurable: true,
    });
}

const MAX_ITEMS = 100;
const MAX_STRING = 10_000;

/** How many items an array may have for its other properties to be shown. */
const MAX_LISTED_KEYS = 10_000;

const BOXES = [
    [String, 'String'],
    [Number, 'Number'],
    [Boolean, 'Boolean'],
    [BigInt, 'BigInt'],
    [Symbol, 'Symbol'],
];

/**
 * A value as text: strings quoted, objects to `depth` levels deep.
 *
 * @param {unknown} value
 * @param {{ depth?: number | null }} [options]
 */
export function inspect(value, options = {}) {
    const depth = options.depth === null ? Number.POSITIVE_INFINITY : (options.depth ?? 2);

    return formatValue(value, depth, [], true);
}

/** The arguments of a console method as text, with `printf`-like placeholders in the first: `%s %d %i %f %j %o %O %c`. */
export function format(...args) {
    const parts = [];
    let next = 0;

    if (typeof args[0] === 'string') {
        next = 1;

        parts.push(
            args[0].replace(/%([sdifjoOc%])/g, (placeholder, type) => {
                if (type === '%') {
                    return '%';
                }

                if (next >= args.length) {
                    return placeholder;
                }

                return formatPlaceholder(type, args[next++]);
            }),
        );
    }

    for (; next < args.length; next++) {
        parts.push(typeof args[next] === 'string' ? args[next] : inspect(args[next]));
    }

    return parts.join(' ');
}

function formatPlaceholder(type, value) {
    switch (type) {
        case 's':
            if (typeof value === 'bigint') {
                return `${value}n`;
            }

            if (typeof value === 'symbol') {
                return value.toString();
            }

            if (typeof value === 'object' && value !== null && !hasOwnToString(value)) {
                return inspect(value, { depth: 0 });
            }

            return Object.is(value, -0) ? '-0' : String(value);
        case 'd':
        case 'i':
            if (typeof value === 'bigint') {
                return `${value}n`;
            }

            if (typeof value === 'symbol' || (typeof value === 'object' && value !== null)) {
                return 'NaN';
            }

            return type === 'd' ? formatNumber(Number(value)) : formatNumber(Number.parseInt(value, 10));
        case 'f':
            return typeof value === 'symbol' ? 'NaN' : formatNumber(Number.parseFloat(value));
        case 'j':
            try {
                return JSON.stringify(value) ?? 'undefined';
            } catch {
                return '[Circular]';
            }
        case 'o':
            return inspect(value, { depth: 4 });
        case 'O':
            return inspect(value);
        default:
            // `%c` takes CSS, which the log has no use for...
            return '';
    }
}

function hasOwnToString(object) {
    for (let prototype = object; prototype !== null; prototype = Object.getPrototypeOf(prototype)) {
        if (prototype === Object.prototype || prototype === Array.prototype) {
            return false;
        }

        if (Object.hasOwn(prototype, 'toString')) {
            return true;
        }
    }

    return false;
}

function formatNumber(number) {
    return Object.is(number, -0) ? '-0' : String(number);
}

function formatValue(value, depth, seen, quote) {
    switch (typeof value) {
        case 'string':
            return quote ? quoteString(value) : value;
        case 'number':
            return formatNumber(value);
        case 'bigint':
            return `${value}n`;
        case 'symbol':
            return value.toString();
        case 'undefined':
            return 'undefined';
        case 'boolean':
            return String(value);
        case 'function':
            return formatFunction(value, depth, seen);
        default:
            return value === null ? 'null' : formatObject(value, depth, seen);
    }
}

function quoteString(string) {
    const text = string.length > MAX_STRING ? string.slice(0, MAX_STRING) : string;
    const quote = !text.includes("'") ? "'" : !text.includes('"') ? '"' : !text.includes('`') ? '`' : "'";
    const escaped = text.replace(/[\\\n\r\t\b\f\v\0-\x1f\x7f]/g, (character) => {
        return (
            { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f', '\v': '\\v' }[character] ??
            `\\x${character.charCodeAt(0).toString(16).padStart(2, '0')}`
        );
    });
    const quoted = quote === "'" && text.includes("'") ? escaped.replaceAll("'", "\\'") : escaped;
    const more = string.length - text.length;

    return `${quote}${quoted}${quote}${more > 0 ? `... ${more} more characters` : ''}`;
}

function formatFunction(fn, depth, seen) {
    let source = '';

    try {
        source = Function.prototype.toString.call(fn);
    } catch {}

    const kind = source.startsWith('class')
        ? 'class'
        : (Object.getPrototypeOf(fn)?.constructor?.name ?? 'Function').replace(/^Function$/, 'Function');
    const name = typeof fn.name === 'string' && fn.name ? fn.name : '';
    const label =
        kind === 'class' ? `[class ${name || '(anonymous)'}]` : `[${kind}${name ? `: ${name}` : ' (anonymous)'}]`;
    const keys = ownKeys(fn).filter((key) => key !== 'prototype');

    return keys.length ? `${label} ${formatProperties(fn, keys, [], depth, seen, '{', '}')}` : label;
}

function formatObject(object, depth, seen) {
    if (seen.includes(object)) {
        return '[Circular]';
    }

    if (typeof object[custom] === 'function') {
        const shown = object[custom](depth, { depth }, inspect);

        // An object that shows itself is shown as any other...
        if (shown !== object) {
            return typeof shown === 'string' ? shown : formatValue(shown, depth, [...seen, object], true);
        }
    }

    if (isError(object)) {
        return formatError(object, depth, seen);
    }

    if (object instanceof Date) {
        return Number.isNaN(object.getTime()) ? 'Invalid Date' : object.toISOString();
    }

    if (object instanceof RegExp) {
        return String(object);
    }

    const prefix = prefixOf(object);

    // Too deep, unless there's nothing to show...
    if (depth < 0) {
        if (Array.isArray(object)) {
            return object.length === 0 ? '[]' : '[Array]';
        }

        if (ownKeys(object).length === 0 && (prefix === '' || prefix.startsWith('['))) {
            return prefix ? `${prefix} {}` : '{}';
        }

        return prefix.startsWith('[') ? prefix : `[${prefix || 'Object'}]`;
    }

    seen.push(object);

    try {
        return formatContents(object, prefix, depth, seen);
    } finally {
        seen.pop();
    }
}

function formatContents(object, prefix, depth, seen) {
    const items = [];

    if (Array.isArray(object) || ArrayBuffer.isView(object)) {
        if (object instanceof DataView) {
            return `DataView { byteLength: ${object.byteLength}, byteOffset: ${object.byteOffset} }`;
        }

        const length = object.length;

        for (let index = 0; index < Math.min(length, MAX_ITEMS); index++) {
            items.push(formatValue(object[index], depth - 1, seen, true));
        }

        if (length > MAX_ITEMS) {
            items.push(`... ${length - MAX_ITEMS} more item${length - MAX_ITEMS === 1 ? '' : 's'}`);
        }

        // Other properties than the items, which would take long to find among many of them...
        const keys =
            ArrayBuffer.isView(object) || length > MAX_LISTED_KEYS
                ? []
                : ownKeys(object).filter((key) => typeof key === 'symbol' || !/^(0|[1-9]\d*)$/.test(key));
        const label = ArrayBuffer.isView(object) ? `${prefix}(${length}) ` : prefix === 'Array' ? '' : `${prefix}(${length}) `;

        return formatProperties(object, keys, items, depth, seen, `${label}[`, ']');
    }

    let keys = ownKeys(object);

    if (object instanceof Map) {
        for (const [key, value] of object) {
            if (items.length === MAX_ITEMS) {
                break;
            }

            items.push(`${formatValue(key, depth - 1, seen, true)} => ${formatValue(value, depth - 1, seen, true)}`);
        }

        return formatProperties(object, keys, limited(items, object.size), depth, seen, `${prefix}(${object.size}) {`, '}');
    }

    if (object instanceof Set) {
        for (const value of object) {
            if (items.length === MAX_ITEMS) {
                break;
            }

            items.push(formatValue(value, depth - 1, seen, true));
        }

        return formatProperties(object, keys, limited(items, object.size), depth, seen, `${prefix}(${object.size}) {`, '}');
    }

    if (object instanceof WeakMap || object instanceof WeakSet) {
        return `${prefix} { <items unknown> }`;
    }

    if (object instanceof Promise) {
        return formatProperties(object, keys, ['<unknown>'], depth, seen, `${prefix} {`, '}');
    }

    if (object instanceof ArrayBuffer || (typeof SharedArrayBuffer === 'function' && object instanceof SharedArrayBuffer)) {
        return `${prefix} { byteLength: ${object.byteLength} }`;
    }

    for (const [Box, name] of BOXES) {
        // Only what may be a boxed primitive is tried, as trying throws for anything else...
        if (!(object instanceof Box)) {
            continue;
        }

        try {
            const primitive = Box.prototype.valueOf.call(object);
            const label = `[${name}: ${formatValue(primitive, depth, seen, true)}]`;

            if (name === 'String') {
                keys = keys.filter((key) => typeof key === 'symbol' || !/^(0|[1-9]\d*)$/.test(key) && key !== 'length');
            }

            return keys.length ? formatProperties(object, keys, [], depth, seen, `${label} {`, '}') : label;
        } catch {}
    }

    return formatProperties(object, keys, [], depth, seen, prefix ? `${prefix} {` : '{', '}');
}

/** The items of a collection of `size`, of which the first are shown. */
function limited(items, size) {
    return size > items.length ? [...items, `... ${size - items.length} more item${size - items.length === 1 ? '' : 's'}`] : items;
}

function formatProperties(object, keys, items, depth, seen, open, close) {
    const entries = [...items];

    for (const key of keys.slice(0, MAX_ITEMS)) {
        entries.push(`${formatKey(key)}: ${formatProperty(object, key, depth, seen)}`);
    }

    if (keys.length > MAX_ITEMS) {
        entries.push(`... ${keys.length - MAX_ITEMS} more properties`);
    }

    if (entries.length === 0) {
        return `${open}${close}`;
    }

    return `${open} ${entries.join(', ')} ${close}`;
}

function formatProperty(object, key, depth, seen) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);

    if (descriptor && !('value' in descriptor)) {
        return descriptor.get && descriptor.set ? '[Getter/Setter]' : descriptor.get ? '[Getter]' : '[Setter]';
    }

    return formatValue(descriptor ? descriptor.value : object[key], depth - 1, seen, true);
}

function formatKey(key) {
    if (typeof key === 'symbol') {
        return `[${key.toString()}]`;
    }

    return /^[A-Za-z_$][\w$]*$/.test(key) ? key : quoteString(key);
}

function ownKeys(object) {
    return Reflect.ownKeys(object).filter((key) => Object.getOwnPropertyDescriptor(object, key)?.enumerable);
}

/** What goes before an object's braces: its class's name, or its `Symbol.toStringTag`. */
function prefixOf(object) {
    const prototype = Object.getPrototypeOf(object);

    if (prototype === null) {
        return '[Object: null prototype]';
    }

    let name = '';

    try {
        name = prototype.constructor?.name ?? '';
    } catch {}

    let tag;

    try {
        tag = object[Symbol.toStringTag];
    } catch {}

    if (typeof tag === 'string' && tag && tag !== name) {
        name = name && name !== 'Object' ? `${name} [${tag}]` : `Object [${tag}]`;
    }

    return name === 'Object' ? '' : name;
}

function isError(object) {
    return typeof Error.isError === 'function' ? Error.isError(object) : object instanceof Error;
}

function formatError(error, depth, seen) {
    let text;

    try {
        text = typeof error.stack === 'string' && error.stack ? error.stack : `${error.name}: ${error.message}`;
    } catch {
        text = Object.prototype.toString.call(error);
    }

    const keys = ownKeys(error).filter((key) => key !== 'stack' && key !== 'message');
    const extras = keys.map((key) => `${formatKey(key)}: ${formatProperty(error, key, depth, [...seen, error])}`);

    if (Object.hasOwn(error, 'cause') && !Object.getOwnPropertyDescriptor(error, 'cause').enumerable) {
        extras.push(`[cause]: ${formatValue(error.cause, depth - 1, [...seen, error], true)}`);
    }

    return extras.length ? `${text} { ${extras.join(', ')} }` : text;
}
