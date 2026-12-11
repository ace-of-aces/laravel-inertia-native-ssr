// `performance`: a monotonic clock, from Rust, and marks and measures, which each render starts without, as it does
// without observers of them.

import { EventTarget, reportError } from './dom.js';
import { defineGlobal, dictionary, illegalConstructor, internal, required, sequence, string, tag } from './idl.js';
import { native as natives } from './native.js';
import { onRender } from './renders.js';
import { schedule } from './timers.js';

const native = natives.time;
const DOMExceptionClass = globalThis.DOMException;
const clone = globalThis.structuredClone;

/** The marks and measures, in the order they were made. */
let entries = [];

/** The observers that observe some types of entries. */
const observers = new Set();

/** Tell the observers of an entry's type about it. */
let observe;

/** Forget an observer, as a new render does. */
let disconnect;

onRender(() => {
    entries = [];

    for (const observer of observers) {
        disconnect(observer);
    }
});

/** Add an entry, for `getEntries()` and observers. */
function add(entry) {
    entries.push(entry);

    for (const observer of observers) {
        observe(observer, entry);
    }
}

/** A `DOMHighResTimeStamp`, from an option: a finite number of milliseconds. */
function timestamp(value, what) {
    const number = Number(value);

    if (!Number.isFinite(number)) {
        throw new TypeError(`${what} has to be a finite number of milliseconds.`);
    }

    return number;
}

export class PerformanceEntry {
    #name;
    #entryType;
    #startTime;
    #duration;

    constructor(key = undefined, name = '', entryType = '', startTime = 0, duration = 0) {
        illegalConstructor(key);

        this.#name = name;
        this.#entryType = entryType;
        this.#startTime = startTime;
        this.#duration = duration;
    }

    get name() {
        return this.#name;
    }

    get entryType() {
        return this.#entryType;
    }

    get startTime() {
        return this.#startTime;
    }

    get duration() {
        return this.#duration;
    }

    toJSON() {
        return { name: this.name, entryType: this.entryType, startTime: this.startTime, duration: this.duration };
    }
}

tag(PerformanceEntry, 'PerformanceEntry');

export class PerformanceMark extends PerformanceEntry {
    #detail;

    constructor(markName, markOptions = undefined) {
        required(arguments.length, 1, 'PerformanceMark');

        const name = string(markName);
        const options = dictionary(markOptions, "The mark's options");
        const detail = options.detail;
        const startTime = options.startTime === undefined ? native.now() : timestamp(options.startTime, 'startTime');

        if (startTime < 0) {
            throw new TypeError(`A mark's startTime can't be negative, as ${startTime} is.`);
        }

        super(internal, name, 'mark', startTime, 0);
        this.#detail = detail === undefined || detail === null ? null : clone(detail);
    }

    get detail() {
        return this.#detail;
    }

    toJSON() {
        return { ...super.toJSON(), detail: this.#detail };
    }
}

tag(PerformanceMark, 'PerformanceMark');

let createMeasure;

export class PerformanceMeasure extends PerformanceEntry {
    #detail = null;

    constructor(key = undefined, name = '', startTime = 0, duration = 0) {
        super(key, name, 'measure', startTime, duration);
    }

    get detail() {
        return this.#detail;
    }

    toJSON() {
        return { ...super.toJSON(), detail: this.#detail };
    }

    static {
        createMeasure = (name, startTime, duration, detail) => {
            const measure = new PerformanceMeasure(internal, name, startTime, duration);
            measure.#detail = detail;

            return measure;
        };
    }
}

tag(PerformanceMeasure, 'PerformanceMeasure');

/** The time of a mark, by its name, or a time as it is. */
function markTime(mark) {
    if (typeof mark === 'number') {
        if (mark < 0) {
            throw new TypeError(`A measure can't start or end at a negative time, as ${mark} is.`);
        }

        return mark;
    }

    const name = string(mark);
    const found = entries.findLast((entry) => entry.entryType === 'mark' && entry.name === name);

    if (found === undefined) {
        throw new DOMExceptionClass(`There's no mark named "${name}".`, 'SyntaxError');
    }

    return found.startTime;
}

function sorted(list) {
    return list.toSorted((a, b) => a.startTime - b.startTime);
}

export class Performance extends EventTarget {
    constructor(key = undefined) {
        illegalConstructor(key);
        super();
    }

    get timeOrigin() {
        return native.origin;
    }

    now() {
        return native.now();
    }

    toJSON() {
        return { timeOrigin: this.timeOrigin };
    }

    mark(markName, markOptions = undefined) {
        required(arguments.length, 1, 'mark');

        const mark = new PerformanceMark(markName, markOptions);
        add(mark);

        return mark;
    }

    measure(measureName, startOrMeasureOptions = undefined, endMark = undefined) {
        required(arguments.length, 1, 'measure');

        const name = string(measureName);
        // Web IDL takes `null` as empty options, rather than as a mark's name...
        const isOptions =
            startOrMeasureOptions === null ||
            typeof startOrMeasureOptions === 'object' ||
            typeof startOrMeasureOptions === 'function';
        const options = isOptions ? (startOrMeasureOptions ?? {}) : {};
        const { detail, duration, end, start } = options;
        const given = isOptions && [detail, duration, end, start].some((value) => value !== undefined);

        if (given) {
            if (endMark !== undefined) {
                throw new TypeError("A measure's end can't be given as both an option and an argument.");
            }

            if (start === undefined && end === undefined) {
                throw new TypeError('A measure with options needs a start or an end.');
            }

            if (start !== undefined && duration !== undefined && end !== undefined) {
                throw new TypeError("A measure can't have a start, a duration and an end.");
            }
        }

        const time = (value) => markTime(typeof value === 'number' ? value : string(value));
        const durationTime = duration === undefined ? undefined : timestamp(duration, 'duration');

        let endTime;

        if (endMark !== undefined) {
            endTime = time(endMark);
        } else if (given && end !== undefined) {
            endTime = time(end);
        } else if (given && start !== undefined && durationTime !== undefined) {
            endTime = time(start) + durationTime;
        } else {
            endTime = native.now();
        }

        let startTime;

        if (given && start !== undefined) {
            startTime = time(start);
        } else if (given && durationTime !== undefined && end !== undefined) {
            startTime = endTime - durationTime;
        } else if (!isOptions && startOrMeasureOptions !== undefined) {
            startTime = time(startOrMeasureOptions);
        } else {
            startTime = 0;
        }

        const measure = createMeasure(
            name,
            startTime,
            endTime - startTime,
            given && detail !== undefined && detail !== null ? clone(detail) : null,
        );
        add(measure);

        return measure;
    }

    getEntries() {
        return sorted(entries);
    }

    getEntriesByType(type) {
        required(arguments.length, 1, 'getEntriesByType');

        const entryType = string(type);

        return sorted(entries.filter((entry) => entry.entryType === entryType));
    }

    getEntriesByName(name, type = undefined) {
        required(arguments.length, 1, 'getEntriesByName');

        const entryName = string(name);
        const entryType = type === undefined ? undefined : string(type);

        return sorted(
            entries.filter(
                (entry) => entry.name === entryName && (entryType === undefined || entry.entryType === entryType),
            ),
        );
    }

    clearMarks(markName = undefined) {
        this.#clear('mark', markName);
    }

    clearMeasures(measureName = undefined) {
        this.#clear('measure', measureName);
    }

    #clear(entryType, name) {
        const entryName = name === undefined ? undefined : string(name);

        entries = entries.filter(
            (entry) => entry.entryType !== entryType || (entryName !== undefined && entry.name !== entryName),
        );
    }
}

tag(Performance, 'Performance');

const SUPPORTED_ENTRY_TYPES = Object.freeze(['mark', 'measure']);

export class PerformanceObserverEntryList {
    #entries;

    constructor(key = undefined, list = []) {
        illegalConstructor(key);
        this.#entries = sorted(list);
    }

    getEntries() {
        return [...this.#entries];
    }

    getEntriesByType(type) {
        required(arguments.length, 1, 'getEntriesByType');

        const entryType = string(type);

        return this.#entries.filter((entry) => entry.entryType === entryType);
    }

    getEntriesByName(name, type = undefined) {
        required(arguments.length, 1, 'getEntriesByName');

        const entryName = string(name);
        const entryType = type === undefined ? undefined : string(type);

        return this.#entries.filter(
            (entry) => entry.name === entryName && (entryType === undefined || entry.entryType === entryType),
        );
    }
}

tag(PerformanceObserverEntryList, 'PerformanceObserverEntryList');

export class PerformanceObserver {
    #callback;
    #types = new Set();
    #mode = null;
    #buffer = [];
    #queued = false;

    constructor(callback) {
        required(arguments.length, 1, 'PerformanceObserver');

        if (typeof callback !== 'function') {
            throw new TypeError("A PerformanceObserver's callback has to be a function.");
        }

        this.#callback = callback;
    }

    static get supportedEntryTypes() {
        return SUPPORTED_ENTRY_TYPES;
    }

    observe(options = undefined) {
        const { buffered, entryTypes, type } = dictionary(options, "The observer's options");

        if (entryTypes === undefined && type === undefined) {
            throw new TypeError('observe() needs a type or entryTypes.');
        }

        if (entryTypes !== undefined && (type !== undefined || buffered !== undefined)) {
            throw new TypeError("observe() can't have entryTypes with a type or buffered.");
        }

        const mode = entryTypes === undefined ? 'single' : 'multiple';

        if (this.#mode !== null && this.#mode !== mode) {
            throw new DOMExceptionClass(
                "An observer can't observe with both a type and entryTypes.",
                'InvalidModificationError',
            );
        }

        if (mode === 'multiple') {
            const types = sequence(entryTypes, 'entryTypes', string).filter((t) => SUPPORTED_ENTRY_TYPES.includes(t));

            if (types.length === 0) {
                return;
            }

            this.#types = new Set(types);
        } else {
            const entryType = string(type);

            if (!SUPPORTED_ENTRY_TYPES.includes(entryType)) {
                return;
            }

            this.#types.add(entryType);

            if (buffered) {
                for (const entry of entries) {
                    if (entry.entryType === entryType) {
                        observe(this, entry);
                    }
                }
            }
        }

        this.#mode = mode;
        observers.add(this);
    }

    disconnect() {
        disconnect(this);
    }

    takeRecords() {
        const records = this.#buffer;
        this.#buffer = [];

        return records;
    }

    static {
        observe = (observer, entry) => {
            if (!observer.#types.has(entry.entryType)) {
                return;
            }

            observer.#buffer.push(entry);

            if (!observer.#queued) {
                observer.#queued = true;

                schedule(() => {
                    observer.#queued = false;

                    if (observer.#buffer.length === 0) {
                        return;
                    }

                    const list = new PerformanceObserverEntryList(internal, observer.takeRecords());

                    try {
                        observer.#callback.call(observer, list, observer);
                    } catch (error) {
                        reportError(error);
                    }
                }, 0);
            }
        };

        disconnect = (observer) => {
            observers.delete(observer);
            observer.#types.clear();
            observer.#mode = null;
            observer.#buffer = [];
            // Its notification may never come, as a new render drops timers...
            observer.#queued = false;
        };
    }
}

tag(PerformanceObserver, 'PerformanceObserver');

defineGlobal('Performance', Performance);
defineGlobal('PerformanceEntry', PerformanceEntry);
defineGlobal('PerformanceMark', PerformanceMark);
defineGlobal('PerformanceMeasure', PerformanceMeasure);
defineGlobal('PerformanceObserver', PerformanceObserver);
defineGlobal('PerformanceObserverEntryList', PerformanceObserverEntryList);
Object.defineProperty(globalThis, 'performance', {
    value: new Performance(internal),
    writable: true,
    enumerable: true,
    configurable: true,
});
