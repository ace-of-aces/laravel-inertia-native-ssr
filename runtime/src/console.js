// The console, which writes to the application's log through Rust, with the levels of Node's console. What it shows is
// formatted like Node does, by `./inspect.js`, on one line per call (but for `console.table()` and `console.trace()`).

import { defineGlobal } from './idl.js';
import { format, inspect } from './inspect.js';
import { native } from './native.js';
import { onRender } from './renders.js';

const DEBUG = 0;
const INFO = 1;
const WARN = 2;
const ERROR = 3;

// Inertia's SSR server announces itself while the bundle loads, which isn't news here, so the console only writes
// once pages render...
let writing = false;
let indentation = '';
let counts = new Map();
let timers = new Map();

onRender(() => {
    writing = true;
    indentation = '';
    counts = new Map();
    timers = new Map();
});

/**
 * Write what `message()` returns, unless the log leaves out the level, so that what isn't written isn't formatted. Like
 * the browser's, the console doesn't throw what formatting throws, such as for a revoked proxy.
 */
function write(level, message) {
    if (!writing || !native.console.enabled(level)) {
        return;
    }

    let text;

    try {
        text = message();
    } catch (error) {
        text = `[The console couldn't show this, as showing it threw: ${describe(error)}]`;
    }

    native.console.log(level, indentation ? text.replace(/^/gm, indentation) : text);
}

function describe(error) {
    try {
        return String(error instanceof Error ? `${error.name}: ${error.message}` : error);
    } catch {
        return "an error that can't be shown either";
    }
}

function label(value) {
    return `${value}`;
}

function elapsed(start) {
    const milliseconds = native.time.now() - start;

    return milliseconds < 1000 ? `${milliseconds.toFixed(3)}ms` : `${(milliseconds / 1000).toFixed(3)}s`;
}

const methods = {
    log(...data) {
        write(INFO, () => format(...data));
    },
    info(...data) {
        write(INFO, () => format(...data));
    },
    debug(...data) {
        write(DEBUG, () => format(...data));
    },
    warn(...data) {
        write(WARN, () => format(...data));
    },
    error(...data) {
        write(ERROR, () => format(...data));
    },
    trace(...data) {
        write(DEBUG, () => {
            const stack = (new Error().stack ?? '').split('\n').slice(4).join('\n');

            return `Trace${data.length ? `: ${format(...data)}` : ''}${stack ? `\n${stack}` : ''}`;
        });
    },
    assert(condition = false, ...data) {
        if (condition) {
            return;
        }

        if (typeof data[0] === 'string') {
            data[0] = `Assertion failed: ${data[0]}`;
        } else {
            data.unshift('Assertion failed');
        }

        write(WARN, () => format(...data));
    },
    dir(item = undefined, options = undefined) {
        write(INFO, () => inspect(item, { depth: options?.depth }));
    },
    dirxml(...data) {
        write(INFO, () => format(...data));
    },
    table(tabularData = undefined, properties = undefined) {
        write(INFO, () => table(tabularData, properties));
    },
    group(...data) {
        if (data.length) {
            write(INFO, () => format(...data));
        }

        indentation += '  ';
    },
    groupCollapsed(...data) {
        methods.group(...data);
    },
    groupEnd() {
        indentation = indentation.slice(2);
    },
    count(name = 'default') {
        const key = label(name);
        const count = (counts.get(key) ?? 0) + 1;

        counts.set(key, count);
        write(INFO, () => `${key}: ${count}`);
    },
    countReset(name = 'default') {
        const key = label(name);

        if (counts.has(key)) {
            counts.set(key, 0);
        } else {
            write(WARN, () => `Count for '${key}' does not exist`);
        }
    },
    time(name = 'default') {
        const key = label(name);

        if (timers.has(key)) {
            write(WARN, () => `Label '${key}' already exists for console.time()`);
        } else {
            timers.set(key, native.time.now());
        }
    },
    timeLog(name = 'default', ...data) {
        const key = label(name);

        if (!timers.has(key)) {
            write(WARN, () => `No such label '${key}' for console.timeLog()`);
        } else {
            write(INFO, () => format(`${key}: ${elapsed(timers.get(key))}`, ...data));
        }
    },
    timeEnd(name = 'default') {
        const key = label(name);

        if (!timers.has(key)) {
            write(WARN, () => `No such label '${key}' for console.timeEnd()`);
        } else {
            write(INFO, () => `${key}: ${elapsed(timers.get(key))}`);
            timers.delete(key);
        }
    },
    // What only a browser's developer tools do...
    clear() {},
    profile() {},
    profileEnd() {},
    timeStamp() {},
};

/** Tabular data as a table, like Node draws it. */
function table(data, properties) {
    if (typeof data !== 'object' || data === null) {
        return format(data);
    }

    const cell = (value) => inspect(value, { depth: 1 });
    const columns = [];
    const rows = [];
    let hasValues = false;
    const isMap = data instanceof Map;
    const entries = isMap
        ? [...data].map(([key, value], index) => [String(index), value, key])
        : data instanceof Set
          ? [...data].map((value, index) => [String(index), value])
          : Object.entries(data);

    for (const [index, value, key] of entries) {
        const row = { '(index)': index };

        if (isMap) {
            row.Key = cell(key);
        }

        if (typeof value === 'object' && value !== null && !isMap) {
            for (const column of properties ?? Object.keys(value)) {
                if (!columns.includes(column)) {
                    columns.push(column);
                }

                if (Object.hasOwn(value, column)) {
                    row[column] = cell(value[column]);
                }
            }
        } else {
            row.Values = cell(value);
            hasValues = true;
        }

        rows.push(row);
    }

    const header = ['(index)', ...(isMap ? ['Key'] : []), ...columns, ...(hasValues ? ['Values'] : [])];
    const widths = header.map(
        (column) => rows.reduce((width, row) => Math.max(width, (row[column] ?? '').length), column.length) + 2,
    );
    const line = (left, middle, right) => left + widths.map((width) => '─'.repeat(width)).join(middle) + right;
    const cells = (values) => `│${values.map((value, i) => ` ${value.padEnd(widths[i] - 1)}`).join('│')}│`;

    return [
        line('┌', '┬', '┐'),
        cells(header),
        line('├', '┼', '┤'),
        ...rows.map((row) => cells(header.map((column) => row[column] ?? ''))),
        line('└', '┴', '┘'),
    ].join('\n');
}

/** The console namespace: an object whose prototype is an empty object, as Web IDL has it. */
export const console = Object.create(Object.create(Object.prototype));

for (const [name, method] of Object.entries(methods)) {
    Object.defineProperty(console, name, { value: method, writable: true, enumerable: true, configurable: true });
}

Object.defineProperty(console, Symbol.toStringTag, { value: 'console', configurable: true });

defineGlobal('console', console);
