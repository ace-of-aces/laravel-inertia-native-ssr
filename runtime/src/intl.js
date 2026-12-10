// `Intl`'s formatters, shared between renders. Creating one takes ICU tens of microseconds, under a lock that all
// isolates share, and each holds native memory that V8 doesn't count, so it's only freed when a full GC happens to come
// by. A page that creates its formatters as it renders would otherwise pile up hundreds of megabytes of them, and stall
// for a long time once they're freed. Formatters can't be changed, so a page can't tell that it got one that it had
// before, unless it compares them.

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

        for (const option in options) {
            const value = options[option];
            const type = typeof value;

            if (type !== 'string' && type !== 'number' && type !== 'boolean' && type !== 'undefined') {
                return undefined;
            }

            // `String` tells `NaN` from `null`, unlike JSON, and the type tells `1` from `'1'`...
            parts.push(option, type, String(value));
        }
    }

    return JSON.stringify(parts);
}
