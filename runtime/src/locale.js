// `toLocaleString()`, `toLocaleDateString()`, `toLocaleTimeString()` and `localeCompare()` create an `Intl` formatter on
// each call, and creating one takes ICU tens of microseconds, under a lock that all isolates share. V8 only keeps one for
// calls without options, and numbers format with a copy of even that one, which ICU sets up anew. Pages that format as
// they render call these many times, so the methods here keep the formatters that they create, for later calls with the
// same locales and options.
//
// No page can reach those formatters: they're made with the constructors and getters that `Intl` had when the runtime
// loaded, and only their results leave this module. So nothing that a page sets on a formatter, or on `Intl`, reaches
// another request, and patching `Intl` doesn't change these methods, as in Node.

/** How many formatters each method keeps. Each holds native memory that V8 doesn't count. */
const LIMIT = 512;

const { Collator, DateTimeFormat, NumberFormat } = Intl;
const { create, defineProperty, getOwnPropertyDescriptor, getOwnPropertyNames, getPrototypeOf } = Object;
const { isArray } = Array;
const { stringify } = JSON;

const DATE_FIELDS = ['weekday', 'year', 'month', 'day'];
const TIME_FIELDS = ['dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits'];

const formatNumber = formatters(NumberFormat, 'format');

for (const Numeric of [Number, BigInt]) {
    const { toLocaleString, valueOf } = Numeric.prototype;

    replace(Numeric.prototype, {
        toLocaleString(locales, options) {
            const key = keyOf(locales, options);
            let value;

            // The original throws for what isn't a number, before it reads the locales, and words it as V8 does...
            try {
                value = valueOf.call(this);
            } catch {
                return toLocaleString.call(this, locales, options);
            }

            const format = key === undefined ? undefined : formatNumber(key, locales, options);

            return format === undefined ? toLocaleString.call(this, locales, options) : format(value);
        },
    });
}

const compareStrings = formatters(Collator, 'compare');
const { localeCompare } = String.prototype;

replace(String.prototype, {
    localeCompare(that, locales, options) {
        const key = keptByV8(locales, options) || this === null || this === undefined ? undefined : keyOf(locales, options);

        if (key === undefined) {
            return localeCompare.call(this, that, locales, options);
        }

        // Templates, as symbols throw in them, as the spec has them, and both before the collator, in the spec's order...
        const a = `${this}`;
        const b = `${that}`;
        const compare = compareStrings(key, locales, options);

        // With the strings, so that what converts to them doesn't run twice...
        return compare === undefined ? localeCompare.call(a, b, locales, options) : compare(a, b);
    },
});

// The date methods have the spec's defaults: the fields that each shows when the options have none of those it looks
// for, and the style that it rejects.
for (const [name, looks, defaults, rejected] of [
    ['toLocaleString', [...DATE_FIELDS, ...TIME_FIELDS], ['year', 'month', 'day', 'hour', 'minute', 'second']],
    ['toLocaleDateString', DATE_FIELDS, ['year', 'month', 'day'], 'timeStyle'],
    ['toLocaleTimeString', TIME_FIELDS, ['hour', 'minute', 'second'], 'dateStyle'],
]) {
    const { getTime, [name]: original } = Date.prototype;

    const formatDate = formatters(DateTimeFormat, 'format', (options) => {
        if (
            options.dateStyle === undefined &&
            options.timeStyle === undefined &&
            looks.every((field) => options[field] === undefined)
        ) {
            for (const field of defaults) {
                options[field] = 'numeric';
            }
        }
    });

    replace(Date.prototype, {
        [name](locales, options) {
            const key = keptByV8(locales, options) ? undefined : keyOf(locales, options);
            let time;

            try {
                time = getTime.call(this);
            } catch {
                return original.call(this, locales, options);
            }

            // V8 also words the error for the style that the method rejects, which a key's options are plain enough to
            // read without anything else running...
            if (key === undefined || Number.isNaN(time) || (rejected !== undefined && options?.[rejected] !== undefined)) {
                return original.call(this, locales, options);
            }

            const format = formatDate(key, locales, options);

            return format === undefined ? original.call(this, locales, options) : format(time);
        },
    });
}

/**
 * A function that gives the method of a formatter for a key and the locales and options it's of, which it keeps. The
 * formatter is made from copies of those, with the defaults that `withDefaults` adds to the copy of the options. It gives
 * `undefined` for those that V8 rejects, so that the method's own error, which names the method, is thrown.
 */
function formatters(Formatter, method, withDefaults = () => {}) {
    const get = getOwnPropertyDescriptor(Formatter.prototype, method).get;
    const kept = new Map();

    return (key, locales, options) => {
        let formatted = kept.get(key);

        if (formatted === undefined) {
            const copy = create(null);

            // The copy has no prototype, so that what a page adds to `Object.prototype` later can't make a kept
            // formatter differ from a new one...
            for (const option of options === undefined ? [] : getOwnPropertyNames(options)) {
                copy[option] = options[option];
            }

            withDefaults(copy);

            try {
                formatted = get.call(new Formatter(isArray(locales) ? [...locales] : locales, copy));
            } catch {
                return undefined;
            }

            if (kept.size >= LIMIT) {
                kept.clear();
            }

            kept.set(key, formatted);
        }

        return formatted;
    };
}

/**
 * What tells the locales and options apart, if they're strings, and plain objects of primitives without getters: what
 * a formatter made of them depends on alone. Others, such as `Intl.Locale`s, give `undefined`.
 */
function keyOf(locales, options) {
    const parts = [];

    if (typeof locales === 'string') {
        parts.push('s', locales);
    } else if (isArray(locales)) {
        parts.push('a', locales.length);

        for (let index = 0; index < locales.length; index++) {
            const descriptor = getOwnPropertyDescriptor(locales, index);

            if (typeof descriptor?.value !== 'string') {
                return undefined;
            }

            parts.push(descriptor.value);
        }
    } else if (locales !== undefined) {
        return undefined;
    }

    if (options !== undefined) {
        if (options === null || typeof options !== 'object') {
            return undefined;
        }

        const prototype = getPrototypeOf(options);

        if (prototype !== Object.prototype && prototype !== null) {
            return undefined;
        }

        for (const option of getOwnPropertyNames(options)) {
            const descriptor = getOwnPropertyDescriptor(options, option);
            const type = typeof descriptor.value;

            // A getter may give something else next time...
            if (!('value' in descriptor)) {
                return undefined;
            }

            if (type !== 'string' && type !== 'number' && type !== 'boolean' && type !== 'undefined') {
                return undefined;
            }

            // `String` tells `NaN` from `null`, unlike JSON, and the type tells `1` from `'1'`...
            parts.push(option, type, String(descriptor.value));
        }
    }

    return stringify(parts);
}

/** Whether V8 keeps the formatter for a call itself, which is faster than looking one up. */
function keptByV8(locales, options) {
    return options === undefined && !isArray(locales);
}

/**
 * Replace methods of a prototype, which keep their attributes and V8's `length`, and can't be constructed, as V8's
 * can't. They take their arguments as parameters, rather than as a rest that would give that `length`, as a rest costs
 * an array on each call.
 */
function replace(prototype, methods) {
    for (const name of getOwnPropertyNames(methods)) {
        defineProperty(methods[name], 'length', { value: prototype[name].length });
        defineProperty(prototype, name, { value: methods[name] });
    }
}
