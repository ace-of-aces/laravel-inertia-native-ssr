# In-Process Inertia SSR for Laravel Rust

[![Crates.io](https://img.shields.io/crates/v/laravel-inertia-native-ssr.svg)](https://crates.io/crates/laravel-inertia-native-ssr)

> [!WARNING]
> This package is experimental and not meant for production use yet.

Server-side rendering for your [Inertia](https://inertiajs.com) pages inside your
[Laravel Rust](https://github.com/laravel/rust-framework) application, without a separate Node process. The
application runs your SSR bundle in [V8](https://v8.dev) itself. Works with React, Svelte and Vue.

[![Native SSR against Inertia's Node SSR server: faster responses, more throughput, less memory](https://raw.githubusercontent.com/ace-of-aces/laravel-inertia-native-ssr/main/benchmark/summary.svg)](https://github.com/ace-of-aces/laravel-inertia-native-ssr/tree/main/benchmark)

## Installation

Laravel Rust 0.2 or 0.3 is required, and Inertia's Vite plugin, which the starter kits come with.

```shell
cargo add laravel-inertia-native-ssr
```

If your application uses Laravel Rust 0.2, keep Cargo from adding 0.3 next to it, now and after each `cargo update`:

```shell
cargo update laravel-rust@0.3.0 --precise 0.2.0
```

The first build downloads V8, which makes your application's binary about 45 MB larger.

Register the service provider in `src/app.rs`:

```rust
use laravel::foundation::ApplicationBuilder;
use laravel::prelude::*;
use laravel_inertia_native_ssr::NativeSsrServiceProvider;

pub fn configure() -> ApplicationBuilder {
    Application::configure().with_providers(|providers| {
        providers.add(NativeSsrServiceProvider);
    })
}
```

Render pages with it in your Inertia middleware:

```rust
use laravel::inertia;
use laravel_inertia_native_ssr::NativeSsr;

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    fn configure(&self, config: inertia::Config) -> inertia::Config {
        config.ssr(NativeSsr)
    }
}
```

V8 has no `node_modules`, so add this plugin to your `vite.config.ts`. It makes the SSR bundle a single file:

```ts
plugins: [
    // ...
    {
        name: 'native-ssr',
        apply: 'build',
        config: () => ({
            ssr: {
                noExternal: true,
                target: 'webworker',
                resolve: { conditions: ['worker', 'browser'] },
            },
        }),
    },
],
```

Then turn on SSR in your `.env` file, and build the bundle:

```ini
INERTIA_SSR=true
```

```shell
npm run build:ssr
```

> [!NOTE]
> Vite warns about Node modules that it "externalized". Those are the ones of Inertia's SSR server, which doesn't run here.

When you deploy, `bootstrap/ssr/app.js` has to be next to your application. You don't have to run `node bootstrap/ssr/app.js` anymore.

## Development

While `npm run dev` runs, Vite renders the pages, as it does without this crate. Otherwise your bundle does, and with
`APP_DEBUG` on, a new build of it is used right away. In production, restart the application.

## Configuration

| Variable                 | Default                | Description                                                                  |
| ------------------------ | ---------------------- | ---------------------------------------------------------------------------- |
| `INERTIA_SSR`            | `false`                | Laravel's own switch for SSR.                                                |
| `INERTIA_SSR_BUNDLE`     | `bootstrap/ssr/app.js` | The SSR bundle, relative to your application.                                |
| `INERTIA_SSR_WORKERS`    | `1`                    | How many pages render at once. Each worker takes memory for its own V8.      |
| `INERTIA_SSR_TIMEOUT`    | `5`                    | How many seconds a page may take to render, including its wait for a worker. |
| `INERTIA_SSR_HEAP_LIMIT` | `256`                  | How many megabytes of memory the JavaScript of each worker may use.          |

## When a page fails to render

The error is logged and passed to your error reporters, and the page is rendered in the browser instead. That also goes
for a page that takes too long or too much memory, and when more than 16 pages wait for each worker. Errors for what
only browsers or Node have, such as `fetch` or `window`, say what to do instead. What your components write to the
`console` goes to the application's log, with its level.

In production, Vue doesn't let errors in components through: it logs them and renders the rest of the page. To have such
pages rendered in the browser too, change that in your `app.ts`:

```ts
createInertiaApp({
  withApp(app, { ssr }) {
    app.config.throwUnhandledErrorInProduction = ssr;
  },
});
```

## What the JavaScript can use

Your components run in V8, which is neither Node nor a browser. They have the web APIs that both of those have, for what
pages do while they render:

- `URL` and `URLSearchParams`, `TextEncoder` and `TextDecoder`, `structuredClone`, `atob` and `btoa`
- `EventTarget`, `Event` and `CustomEvent`, `AbortController` and `AbortSignal`, `MessageChannel`
- `Blob`, `File` and `FormData`, and `Headers`, `Request` and `Response`, whose bodies can be read but aren't streams
- `crypto.getRandomValues()`, `crypto.randomUUID()` and `crypto.subtle.digest()`
- `performance.now()`, with marks and measures
- `console`, which writes to the application's log
- `AsyncLocalStorage` from `node:async_hooks`, which Svelte's async rendering uses

But not all of them:

- There's no `fetch()`. Pass the data that pages need as props from your controllers, or fetch it once the page is in
  the browser, such as in an effect or `onMounted()`. That's best with Node too, where a page waits for its requests,
  and requests with relative URLs fail. Vue ignores errors in `onServerPrefetch()`, so a page that fetches there renders
  without its data.
- There are no streams, so neither `Response.body` nor `Blob.stream()`.
- `TextDecoder` decodes UTF-8, UTF-16 and windows-1252, but not the legacy encodings of Chinese, Japanese and Korean.
- Of Node's modules, there's only `node:async_hooks`, besides the few that Inertia's SSR server imports, and there's no
  `process` or `Buffer`.
- `setTimeout` doesn't wait: callbacks run in order, as soon as the page has nothing else to do. `setInterval` does
  nothing.
- Variables outside of your components are shared between requests, as with any SSR. Don't keep a visitor's data in them.
  What the runtime keeps, such as timers, `performance` marks and observers, and `AsyncLocalStorage` stores, starts over
  with each page.

## Credits

This crate builds on [Thanos Talaridis](https://github.com/talaridisTh)'s
[pull request](https://github.com/laravel/rust-framework/pull/838) to add V8 rendering to Laravel Rust itself.

## License

`laravel-inertia-native-ssr` is open-sourced software licensed under the [MIT license](LICENSE.md).
