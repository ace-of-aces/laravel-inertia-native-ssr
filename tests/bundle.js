// An SSR bundle like the one Vite builds: a module that starts Inertia's SSR server and exports a function to render
// pages with.

import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'http';
import cluster from 'node:cluster';
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import * as process from 'process';

function wait(duration) {
    for (const start = Date.now(); Date.now() - start < duration; ) {}
}

let visits = 0;

const remembered = new AsyncLocalStorage();

const pages = {
    Dashboard: ({ props }) => `Hello, ${props.name}`,

    Delayed: async () => {
        const order = [];

        setTimeout(() => order.push('a minute'), 60_000);
        setTimeout((text) => order.push(text), 1000, 'a second');
        clearTimeout(setTimeout(() => order.push('never')));
        setTimeout(() => order.push('at once'), Infinity);
        setInterval(() => order.push('always'));
        await new Promise((resolve) => setTimeout(resolve, 3_600_000));

        return order.join(', ');
    },

    Web: ({ props }) => {
        const url = new URL('/search?q=caf%C3%A9#results', 'https://example.com');
        url.searchParams.append('page', '2');

        return [
            url.href,
            url.searchParams.get('q'),
            structuredClone(new Map([['key', 'value']])).get('key'),
            new TextEncoder().encode('é%🙂').join(' '),
            (1234.5).toLocaleString('de-DE'),
            typeof props.id,
            props.id,
        ].join(' | ');
    },

    Intl: () => {
        const format = (options) => new Intl.NumberFormat('de-DE', options);
        class Euros extends Intl.NumberFormat {}

        return [
            format({ maximumFractionDigits: 1 }) === format({ maximumFractionDigits: 1 }),
            format({ maximumFractionDigits: 1 }).format(1234.56),
            format({ maximumFractionDigits: 0 }).format(1234.56),
            new Euros('de-DE', { style: 'currency', currency: 'EUR' }) instanceof Euros,
            new Intl.NumberFormat(new Intl.Locale('en-US')).format(1234.5),
            format({}).format(1234.56),
            format(Object.defineProperty({}, 'maximumFractionDigits', { value: 0 })).format(1234.56),
        ].join(' | ');
    },

    IntlMethods: () => {
        const date = new Date(Date.UTC(2026, 0, 15, 13, 45, 30));

        // How many formatters two calls take, of how many times that they take one. V8's own methods take none that a
        // page can see.
        const formatters = (Formatter, method, call) => {
            const { get } = Object.getOwnPropertyDescriptor(Formatter.prototype, method);
            const taken = [];

            Object.defineProperty(Formatter.prototype, method, {
                get() {
                    taken.push(this);

                    return get.call(this);
                },
            });

            try {
                call();
                call();
            } finally {
                Object.defineProperty(Formatter.prototype, method, { get });
            }

            return `${new Set(taken).size} of ${taken.length}`;
        };

        return [
            formatters(Intl.NumberFormat, 'format', () => (1234.5).toLocaleString('de-DE', { style: 'percent' })),
            formatters(Intl.NumberFormat, 'format', () => 1234n.toLocaleString('de-DE', { style: 'percent' })),
            formatters(Intl.Collator, 'compare', () => 'a'.localeCompare('b', 'de-DE', { numeric: true })),
            formatters(Intl.DateTimeFormat, 'format', () => date.toLocaleString('de-DE', { timeZone: 'UTC' })),
            formatters(Intl.DateTimeFormat, 'format', () => date.toLocaleDateString('de-DE', { timeZone: 'UTC' })),
            formatters(Intl.DateTimeFormat, 'format', () => date.toLocaleTimeString('de-DE', { timeZone: 'UTC' })),
            formatters(Intl.NumberFormat, 'format', () => (1234.5).toLocaleString(['de-DE', 'en'])),
            formatters(Intl.NumberFormat, 'format', () => (1234.5).toLocaleString('de-DE')),
            formatters(Intl.Collator, 'compare', () => 'a'.localeCompare('b', 'de-DE')),
            formatters(Intl.DateTimeFormat, 'format', () => date.toLocaleDateString('de-DE')),
        ].join(' | ');
    },

    IntlDates: () => {
        const date = new Date(Date.UTC(2026, 0, 15, 13, 45, 30));
        const format = (method, options) => {
            try {
                return date[method]('en-GB', { timeZone: 'UTC', ...options });
            } catch (error) {
                return error.name;
            }
        };

        return [
            format('toLocaleString'),
            format('toLocaleString', { weekday: 'long' }),
            format('toLocaleString', { timeZoneName: 'short' }),
            format('toLocaleDateString'),
            format('toLocaleDateString', { hour: '2-digit' }),
            format('toLocaleDateString', { weekday: 'long' }),
            format('toLocaleDateString', { dateStyle: 'medium' }),
            format('toLocaleDateString', { timeStyle: 'short' }),
            format('toLocaleTimeString'),
            format('toLocaleTimeString', { year: 'numeric' }),
            format('toLocaleTimeString', { dayPeriod: 'short' }),
            format('toLocaleTimeString', { dateStyle: 'medium' }),
            new Date(NaN).toLocaleString('en-GB', { month: 'never' }),
            date.toLocaleString('en-GB', Object.defineProperty({}, 'timeZone', { value: 'Asia/Tokyo' })),
        ].join(' | ');
    },

    Requests: async () => {
        const form = new FormData();
        form.append('name', 'Ada');
        form.append('file', new Blob(['Hi'], { type: 'text/plain' }), 'hi.txt');

        const request = new Request('https://example.com/users', { method: 'post', body: form });
        const parsed = await request.formData();
        const response = Response.json({ saved: true }, { status: 201 });

        return [
            request.method,
            request.headers.get('Content-Type').split(';')[0],
            parsed.get('name'),
            `${parsed.get('file').name}: ${await parsed.get('file').text()}`,
            response.status,
            response.headers.get('content-type'),
            (await response.json()).saved,
            new TextDecoder().decode(new Uint8Array([0xe2, 0x82, 0xac])),
        ].join(' | ');
    },

    Crypto: async () => {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc'));
        const random = crypto.getRandomValues(new Uint8Array(16));

        return [
            Array.from(new Uint8Array(digest).slice(0, 4), (byte) => byte.toString(16)).join(''),
            random.length,
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(crypto.randomUUID()),
            performance.mark('rendered').entryType,
            performance.getEntriesByType('mark').length,
            performance.now() >= 0,
        ].join(' | ');
    },

    Stores: async () => {
        const { AsyncLocalStorage: Storage } = await import('node:async_hooks');
        const storage = new Storage();
        const seen = [String(remembered.getStore())];

        // Stores reach what's awaited and timers, but not other renders...
        await Promise.all(
            ['a', 'b'].map((name) =>
                storage.run(name, async () => {
                    await null;
                    seen.push(storage.getStore());
                    await new Promise((resolve) => setTimeout(resolve, name === 'a' ? 10 : 0));
                    seen.push(storage.getStore());
                }),
            ),
        );
        seen.push(String(storage.getStore()));

        // Each microtask keeps its own...
        await new Promise((resolve) => {
            queueMicrotask(() => seen.push(String(storage.getStore())));
            storage.run('c', () => queueMicrotask(() => seen.push(storage.getStore())));
            queueMicrotask(resolve);
        });

        // Only Node's modules can import the runtime...
        seen.push(await import('native-ssr:runtime').then(() => 'imported', () => 'refused'));
        remembered.enterWith('left behind');

        return seen.join(' ');
    },

    Message: () =>
        new Promise((resolve) => {
            const { port1, port2 } = new MessageChannel();

            port1.onmessage = ({ data }) => resolve(data);
            port2.postMessage('Delivered');
        }),

    Console: () => {
        console.log('Logged', { a: 1 }, undefined);
        console.error(new TypeError('Reported'));

        return 'Done';
    },

    ConsoleMethods: () => {
        console.info('%s has %d items, %o', 'The cart', 3, { total: 9.5 });
        console.group('Group');
        console.warn(new Map([['key', [1, 'two']]]));
        console.groupEnd();
        console.count();
        console.count();
        console.assert(1 + 1 === 3, 'Math is broken');
        console.debug(Object.assign(Object.create(null), { nested: { deeper: { deepest: {} } } }));
        console.table([{ a: 1, b: 'Y' }, { a: 2 }]);
        console.time('render');
        console.timeEnd('render');
        console.log(new Headers({ Accept: 'text/html' }), new URL('https://example.com/?q=1').href);
        console.log(new Blob(['Hi']), AbortSignal.abort());

        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        console.log(proxy);

        return 'Done';
    },

    // What the console doesn't write isn't formatted...
    Unlogged: () => {
        let formatted = 0;
        console.debug({ [Symbol.for('nodejs.util.inspect.custom')]: () => `formatted ${++formatted} times` });

        return `${formatted}`;
    },

    Fetching: async () => {
        const response = await fetch('/api/user');

        return response.text();
    },

    Throwing: () => {
        throw new Error('It broke.');
    },

    ThrowingLater: () =>
        new Promise((resolve) => {
            setTimeout(() => {
                throw new Error('It broke later.');
            });
            setTimeout(resolve, 1);
        }),

    Waiting: () => new Promise(() => {}),

    Visits: () => `${++visits}`,

    Slow: () => {
        wait(1400);

        return 'Finally';
    },

    Crowded: () => {
        wait(100);

        return 'Crowded';
    },

    Endless: () => {
        for (;;) {}
    },

    EndlessTimers: () =>
        new Promise(() => {
            const again = () => Promise.resolve().then(() => setTimeout(again));

            again();
        }),

    Hungry: () => {
        for (const eaten = []; ; ) {
            eaten.push(new Array(100_000).fill(0.5));
        }
    },

    Greedy: () => new Array(30_000_000).fill(0.5).length,
};

createServer(() => {}).listen({ port: 13714 }, () => console.log('Inertia SSR server started.'));
console.log('Starting SSR server on port 13714...');

export default async (page) => {
    const body = await pages[page.component]?.(page);

    return body && { head: ['<meta name="rendered">'], body };
};
