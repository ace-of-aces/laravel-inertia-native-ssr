use std::num::NonZero;
use std::path::PathBuf;

use laravel::config::Section;
use laravel::time::ExactDuration;

/// How pages are rendered on the server. Whether they are is up to Laravel's own `INERTIA_SSR`.
#[derive(Debug, Clone, Section)]
pub struct NativeSsrConfig {
    /// The SSR bundle that Vite builds, relative to the application's base path.
    #[env("INERTIA_SSR_BUNDLE", default = "bootstrap/ssr/app.js")]
    pub bundle: PathBuf,

    /// How many pages render at once. Each worker is a thread that loads the bundle into a V8 isolate of its own, which
    /// takes memory.
    #[env("INERTIA_SSR_WORKERS", default = NonZero::<usize>::MIN)]
    pub workers: NonZero<usize>,

    /// How long a page may take to render, including its wait for a worker. A page that takes longer is rendered in the
    /// browser instead.
    #[env("INERTIA_SSR_TIMEOUT", seconds, default = 5)]
    pub timeout: ExactDuration,

    /// How much memory the JavaScript of each worker may use for its objects, in megabytes, and as much again for the
    /// bytes of its `ArrayBuffer`s. A page that needs more is rendered in the browser instead.
    #[env("INERTIA_SSR_HEAP_LIMIT", default = 256)]
    pub heap_limit: usize,
}
