# The JavaScript runtime

Your pages render in the crate's own JavaScript runtime. At its core is [V8](https://v8.dev), the engine of Node and
Chrome, so the language is the same as theirs. Around V8, the runtime has the web APIs that both Node and browsers have,
for what pages do while they render. Some of those are written in Rust, such as `URL`, `TextEncoder`, and `crypto`'s
randomness and digests, and the rest in JavaScript. They pass the [web-platform-tests](../tests/wpt) that browsers do,
except for what's left out below.

Some of that is left out on purpose: the runtime can't read files, make requests, or see the environment or other
processes, so a package in your bundle can't reach your `.env`. The README's [Isolation](../README.md#isolation) section
explains what that protects against, and what it doesn't.

So the runtime is neither Node nor a browser. The tables compare it with Node, as that's what renders your pages
without this crate:

- ✅ works as in Node
- ⚠️ works, with the differences that the notes give
- ❌ isn't there

## The language

| What          | Here | Node | Notes                                                                                                           |
| ------------- | :--: | :--: | --------------------------------------------------------------------------------------------------------------- |
| JavaScript    |  ✅  |  ✅  | All that V8 has, including `Temporal`.                                                                          |
| `Intl`        |  ✅  |  ✅  | With the data of all locales. Dates are in the server's time zone, as in Node.                                  |
| `WebAssembly` |  ❌  |  ✅  | Its memory would be out of reach of `INERTIA_SSR_HEAP_LIMIT`, and pages don't need it.                           |
| `import()`    |  ✅  |  ✅  | Of the modules that `import` can import.                                                                        |

Create `Intl`'s formatters, such as `Intl.NumberFormat` and `Intl.DateTimeFormat`, once, outside of your components,
rather than each time a page renders. Creating one takes ICU tens of microseconds, here as in Node, and each holds memory
that `INERTIA_SSR_HEAP_LIMIT` doesn't count, until a garbage collection frees it. A page that creates many as it renders
is slower, and its worker takes more memory. `toLocaleString()` and `localeCompare()` without options are fine: V8 keeps
the formatter that they use.

## Web APIs

| What                                              | Here | Node | Notes                                                                                                                                           |
| ------------------------------------------------- | :--: | :--: | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `URL`, `URLSearchParams`                          |  ✅  |  ✅  |                                                                                                                                                 |
| `TextEncoder`                                     |  ✅  |  ✅  |                                                                                                                                                 |
| `TextDecoder`                                     |  ⚠️  |  ✅  | UTF-8, UTF-16 and windows-1252, which `latin1` and `ascii` also name. Other encodings, such as Shift_JIS or windows-1251, throw a `RangeError`. |
| `atob()`, `btoa()`                                |  ✅  |  ✅  |                                                                                                                                                 |
| `structuredClone()`, `DOMException`               |  ✅  |  ✅  |                                                                                                                                                 |
| `EventTarget`, `Event`, `CustomEvent`             |  ✅  |  ✅  |                                                                                                                                                 |
| `AbortController`, `AbortSignal`                  |  ✅  |  ✅  | `AbortSignal.timeout()` doesn't wait, as `setTimeout` doesn't.                                                                                  |
| `MessageChannel`, `MessagePort`, `MessageEvent`   |  ✅  |  ✅  |                                                                                                                                                 |
| `BroadcastChannel`                                |  ❌  |  ✅  |                                                                                                                                                 |
| `queueMicrotask()`                                |  ✅  |  ✅  |                                                                                                                                                 |
| `reportError()`                                   |  ✅  |  ❌  | Logs the error, as browsers do.                                                                                                                 |
| `setTimeout()`, `clearTimeout()`                  |  ⚠️  |  ✅  | Doesn't wait: callbacks run in the order of their delays, as soon as the page has nothing else to do.                                           |
| `setInterval()`, `clearInterval()`                |  ⚠️  |  ✅  | Does nothing.                                                                                                                                   |
| `setImmediate()`, `clearImmediate()`              |  ✅  |  ✅  |                                                                                                                                                 |
| `Blob`, `File`                                    |  ⚠️  |  ✅  | No `stream()`.                                                                                                                                  |
| `FormData`                                        |  ✅  |  ✅  |                                                                                                                                                 |
| `Headers`                                         |  ✅  |  ✅  |                                                                                                                                                 |
| `Request`, `Response`                             |  ⚠️  |  ✅  | Their bodies can be read with `text()`, `json()`, `bytes()`, `arrayBuffer()`, `blob()` and `formData()`, but there's no `body` stream.          |
| `fetch()`                                         |  ❌  |  ✅  | See [Fetching data](#fetching-data).                                                                                                            |
| `ReadableStream` and the other streams            |  ❌  |  ✅  | So there's no `CompressionStream` or `TextDecoderStream` either.                                                                                |
| `WebSocket`, `EventSource`, `XMLHttpRequest`      |  ❌  |  ⚠️  | Node has `WebSocket`.                                                                                                                           |
| `crypto.getRandomValues()`, `crypto.randomUUID()` |  ✅  |  ✅  | From the operating system's randomness.                                                                                                         |
| `crypto.subtle.digest()`                          |  ✅  |  ✅  | SHA-1, SHA-256, SHA-384 and SHA-512.                                                                                                            |
| The rest of `crypto.subtle`                       |  ❌  |  ✅  | Its methods are there, but reject with a `NotSupportedError`.                                                                                   |
| `performance.now()`, `mark()`, `measure()`        |  ✅  |  ✅  |                                                                                                                                                 |
| `PerformanceObserver`                             |  ✅  |  ✅  |                                                                                                                                                 |
| `console`                                         |  ✅  |  ✅  | All of Node's methods, formatted as Node does. They write to the application's log, at their level, rather than to the terminal.                |
| `self`                                            |  ✅  |  ❌  |                                                                                                                                                 |
| `navigator`                                       |  ❌  |  ✅  |                                                                                                                                                 |
| `window`, `document` and the rest of the DOM      |  ❌  |  ❌  | Use them only in the browser, such as in an effect or `onMounted()`.                                                                            |

## Node's APIs

| What                                                     | Here | Node | Notes                                                                                                                |
| -------------------------------------------------------- | :--: | :--: | -------------------------------------------------------------------------------------------------------------------- |
| `node:async_hooks`                                       |  ⚠️  |  ✅  | Only `AsyncLocalStorage` and `AsyncResource`. That's what Svelte's async rendering uses.                             |
| `node:cluster`, `fs`, `http`, `os`, `path` and `process` |  ⚠️  |  ✅  | Only so that the bundle can load, as Inertia's SSR server imports them. They do nothing.                             |
| Node's other modules                                     |  ❌  |  ✅  | The bundle fails to load.                                                                                            |
| Packages from `node_modules`                             |  ⚠️  |  ✅  | Only those that the bundle includes, which the Vite plugin in the [installation](../README.md#installation) sees to. |
| `process`, `Buffer`                                      |  ❌  |  ✅  | Many packages that use `process.env.NODE_ENV` work anyway, as Vite replaces it when it builds the bundle.            |
| `require()`, `global`, `__dirname`, `__filename`         |  ❌  |  ⚠️  | Node has them in CommonJS modules, and `global` everywhere. Use `import` and `globalThis`.                           |

## Fetching data

There's no `fetch()`. Pass the data that pages need as props from your controllers, or fetch it once the page is in the
browser, such as in an effect or `onMounted()`. That's best with Node too, where a page waits for its requests, and
requests with relative URLs fail. Vue ignores errors in `onServerPrefetch()`, so a page that fetches there renders without
its data.

When a page uses `fetch()`, or anything else that only browsers or Node have, the error that's reported says what to do
instead.

## What's shared between requests

Variables outside of your components are shared between requests, as with any SSR, so don't keep a visitor's data in
them. What the runtime keeps starts over with each page: timers, `performance` marks, measures and observers, and
`AsyncLocalStorage` stores.
