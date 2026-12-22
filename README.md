# In-Process Inertia SSR for Laravel Rust

[![Crates.io](https://img.shields.io/crates/v/laravel-inertia-native-ssr.svg)](https://crates.io/crates/laravel-inertia-native-ssr)

> [!WARNING]
> This package is experimental and not meant for production use yet.

Server-side rendering for your [Inertia](https://inertiajs.com) pages inside your
[Laravel Rust](https://github.com/laravel/rust-framework) application, without a separate Node process. They render
in [a JavaScript runtime of its own](https://github.com/ace-of-aces/laravel-inertia-native-ssr/blob/main/docs/runtime.md), with V8 at its core. Works
with React, Svelte and Vue.

[![Native SSR against Inertia's Node SSR server: faster responses, more throughput, less memory](https://raw.githubusercontent.com/ace-of-aces/laravel-inertia-native-ssr/main/benchmark/summary.svg)](https://github.com/ace-of-aces/laravel-inertia-native-ssr/tree/main/benchmark)

## Installation

Laravel Rust 0.2 or newer, below 1.0, is required, and Inertia's Vite plugin, which the starter kits come with.

```shell
cargo add laravel-inertia-native-ssr
```

If your application doesn't use the newest Laravel Rust, Cargo adds the newest next to your version, and the application
won't compile. Replace it with yours, now and after each `cargo update`. For example, if Cargo added 0.5.0 to an
application on 0.4.0:

```shell
cargo update laravel-rust@0.5.0 --precise 0.4.0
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

The runtime has no `node_modules`, so add this plugin to your `vite.config.ts`. It makes the SSR bundle a single file:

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

While `npm run dev` runs, with `APP_DEBUG` on, Vite renders the pages, as it does without this crate. Otherwise your
bundle does, and with `APP_DEBUG` on, a new build of it is used right away. In production, restart the application.

## Configuration

| Variable                 | Default                | Description                                                                                                                                |
| ------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `INERTIA_SSR`            | `false`                | Laravel's own switch for SSR.                                                                                                              |
| `INERTIA_SSR_BUNDLE`     | `bootstrap/ssr/app.js` | The SSR bundle, relative to your application.                                                                                              |
| `INERTIA_SSR_WORKERS`    | `1`                    | How many pages render at once. Each worker takes memory for its own runtime.                                                               |
| `INERTIA_SSR_TIMEOUT`    | `5`                    | How many seconds a page may take to render, including its wait for a worker.                                                               |
| `INERTIA_SSR_HEAP_LIMIT` | `256`                  | How many megabytes of memory the JavaScript of each worker may use for its objects, and as many again for the bytes of its `ArrayBuffer`s. |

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

## Isolation

The JavaScript can't read files, make requests, or see the environment or other processes: all that leaves it is the
HTML it renders, and what it writes to the `console`. So a package in your bundle can't reach your `.env`, as it could in
Node.

> [!WARNING]
> The pages render inside your application's process. What goes wrong in the JavaScript, takes too long or needs too
> much memory only fails the page, but a crash of V8 itself, such as from a bug in V8, ends the whole application. With
> Node's SSR server, such a crash would only end the SSR server, and pages would render in the browser until it restarted.

## What the JavaScript can use

The runtime is neither Node nor a browser. It has the APIs that both of those have, for what pages do while they render,
but not all of them. Most notably, there's no `fetch()`: pass the data that pages need as props from your controllers. And
`setTimeout` doesn't wait, but runs its callbacks as soon as the page has nothing else to do. As with any SSR, variables
outside of your components are shared between requests, so don't keep a visitor's data in them.

[The runtime's compatibility matrix](https://github.com/ace-of-aces/laravel-inertia-native-ssr/blob/main/docs/runtime.md) lists
what's there, compared with Node.

## Credits

This crate builds on [Thanos Talaridis](https://github.com/talaridisTh)'s
[pull request](https://github.com/laravel/rust-framework/pull/838) to add V8 rendering to Laravel Rust itself.

## License

`laravel-inertia-native-ssr` is open-sourced software licensed under the [MIT license](LICENSE.md).
