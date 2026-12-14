// `Intl`'s formatters, shared between renders. Creating one takes ICU tens of microseconds, under a lock that all
// isolates share, and each holds native memory that V8 doesn't count, so it's only freed when a full GC happens to come
// by. A page that creates its formatters as it renders would otherwise pile up hundreds of megabytes of them, and stall
// for a long time once they're freed. A formatter's options can't be changed, so a page can't tell that it got one that
// it had before, unless it compares them or adds properties to one.

const LIMIT = 512;

for (const name of ['Collator', 'DateTimeFormat', 'ListFormat', 'NumberFormat', 'PluralRules', 'RelativeTimeFormat']) {
    const Formatter = Intl[name];
    const cache = new Map();

    // A function, not a class, as these may be called without `new`...
    function SharedFormatter(locales, options) {
        // A subclass gets its own...
        if (new.target !== undefined && new.target !== SharedFormatter) {
            return Reflect.construct(Formatter, [locales, options], new.target);
        }

        const key = keyOf(locales, options);

        if (key === undefined) {
            return new Formatter(locales, options);
        }

        let formatter = cache.get(key);

        if (formatter === undefined) {
            formatter = new Formatter(locales, options);

            if (cache.size >= LIMIT) {
                cache.clear();
            }

            cache.set(key, formatter);
        }

        return formatter;
    }

    Object.defineProperties(SharedFormatter, {
        name: { value: name },
        length: { value: Formatter.length },
        prototype: { value: Formatter.prototype },
        supportedLocalesOf: { value: Formatter.supportedLocalesOf, writable: true, configurable: true },
    });
    Object.defineProperty(Formatter.prototype, 'constructor', {
        value: SharedFormatter,
        writable: true,
        configurable: true,
    });
    Object.defineProperty(Intl, name, { value: SharedFormatter, writable: true, configurable: true });
}

/**
 * What tells formatters apart, for locales that are strings and options that are plain objects of primitives. Others,
 * such as `Intl.Locale`s, aren't shared.
 */
function keyOf(locales, options) {
    const parts = [];

    if (typeof locales === 'string') {
        parts.push('s', locales);
    } else if (Array.isArray(locales) && locales.every((locale) => typeof locale === 'string')) {
        parts.push('a', locales.length, ...locales);
    } else if (locales !== undefined) {
        return undefined;
    }

    if (options !== undefined) {
        const prototype = options === null ? undefined : Object.getPrototypeOf(options);

        if (prototype !== Object.prototype && prototype !== null) {
            return undefined;
        }

        for (const option of Object.getOwnPropertyNames(options)) {
            const descriptor = Object.getOwnPropertyDescriptor(options, option);
            const type = typeof descriptor.value;

            // A getter may return something else the next time, and copying the options leaves out what isn't
            // enumerable...
            if (!('value' in descriptor) || !descriptor.enumerable) {
                return undefined;
            }

            if (type !== 'string' && type !== 'number' && type !== 'boolean' && type !== 'undefined') {
                return undefined;
            }

            // `String` tells `NaN` from `null`, unlike JSON, and the type tells `1` from `'1'`...
            parts.push(option, type, String(descriptor.value));
        }
    }

    return JSON.stringify(parts);
}

// The methods that format with a locale create a formatter on each call too, so they take the shared ones, when those
// are what the spec has them create. V8 only keeps the last that each made for one locale without options. Dates and
// strings are left to that one, which they find faster than a shared one, but numbers format with a copy of it, which
// ICU sets up anew each time.
const { Collator, DateTimeFormat, NumberFormat } = Intl;
const { localeCompare } = String.prototype;
const DATE = ['year', 'month', 'day'];
const TIME = ['hour', 'minute', 'second'];
const PARTS_OF_TIME = ['dayPeriod', 'fractionalSecondDigits'];

for (const Numeric of [Number, BigInt]) {
    const { valueOf } = Numeric.prototype;

    // Methods, as those can't be constructed either, and with a rest, here and below, for the `length` of V8's...
    Object.assign(Numeric.prototype, {
        toLocaleString(...[locales, options]) {
            // Before the formatter, as what isn't a number fails first...
            const value = valueOf.call(this);

            return NumberFormat(locales, options).format(value);
        },
    });
}

Object.assign(String.prototype, {
    localeCompare(that, ...[locales, options]) {
        if (kept(locales, options) || this === null || this === undefined) {
            return localeCompare.call(this, that, locales, options);
        }

        // Templates, as symbols fail in them, unlike with `String()`, and before the formatter, as that's the order...
        const a = `${this}`;
        const b = `${that}`;

        return Collator(locales, options).compare(a, b);
    },
});

// The fields that each has without options for them, the others that keep it from those, and the style it fails with.
for (const [name, defaults, others, excluded] of [
    ['toLocaleString', [...DATE, ...TIME], ['weekday', ...PARTS_OF_TIME]],
    ['toLocaleDateString', DATE, ['weekday'], 'timeStyle'],
    ['toLocaleTimeString', TIME, PARTS_OF_TIME, 'dateStyle'],
]) {
    const { getTime, [name]: original } = Date.prototype;
    const fields = [...defaults, ...others, 'dateStyle', 'timeStyle'];
    const numeric = Object.fromEntries(defaults.map((field) => [field, 'numeric']));

    Object.assign(Date.prototype, {
        [name](...[locales, options]) {
            // V8 also has the error for the style, and reads the options that aren't shared as the spec does, which
            // copying them wouldn't...
            if (kept(locales, options) || keyOf(locales, options) === undefined || options?.[excluded] !== undefined) {
                return original.call(this, locales, options);
            }

            const time = getTime.call(this);

            if (Number.isNaN(time)) {
                return 'Invalid Date';
            }

            if (fields.every((field) => options?.[field] === undefined)) {
                options = { ...options, ...numeric };
            }

            return DateTimeFormat(locales, options).format(time);
        },
    });
}

/** Whether V8 keeps the formatter for these itself. */
function kept(locales, options) {
    return options === undefined && !Array.isArray(locales);
}
