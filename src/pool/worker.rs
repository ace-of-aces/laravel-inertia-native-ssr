use std::panic::{self, AssertUnwindSafe};
use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};
use std::{fs, mem};

use inertia::ssr::Rendered;
use laravel::ErrorContext;
use laravel::config::Config;
use laravel::time::ExactDuration;
use tokio::runtime::Handle;
use tracing::Instrument;

use super::{Job, Queue};
use crate::NativeSsrConfig;
use crate::error::Error;
use crate::isolate::Isolate;

/// How long to render pages in the browser before another try at a bundle that failed to load.
const RETRY_AFTER: Duration = Duration::from_secs(5);

/// Renders pages, one at a time, on its own thread.
pub struct Worker {
    options: Options,
    isolate: Option<Isolate>,
    /// When the bundle was last modified, if it's watched.
    modified: Option<SystemTime>,
    /// When to load the bundle again after that failed.
    retry_at: Option<Instant>,
}

#[derive(Clone)]
pub struct Options {
    bundle: PathBuf,
    /// Whether to load the bundle again when it changes.
    watch: bool,
    timeout: ExactDuration,
    heap_limit: usize,
}

impl Options {
    pub fn new(config: &Config) -> Self {
        let NativeSsrConfig {
            bundle,
            timeout,
            heap_limit,
            ..
        } = config.section();

        Self {
            bundle: config.app.base_path.join(bundle),
            watch: config.app.debug,
            timeout: *timeout,
            heap_limit: heap_limit.saturating_mul(1024 * 1024),
        }
    }
}

impl Worker {
    pub fn new(options: Options) -> Self {
        Self {
            options,
            isolate: None,
            modified: None,
            retry_at: None,
        }
    }

    /// Render the pages in the queue until it closes.
    pub fn run(mut self, queue: &Queue, id: usize) {
        while let Some(Job {
            page,
            reply,
            runtime,
            context,
            span,
        }) = queue.pop(id)
        {
            // The visitor left, or has waited for too long...
            if reply.is_closed() {
                continue;
            }

            let render = context.scope(async { self.render(&page) }.instrument(span));
            let result = panic::catch_unwind(AssertUnwindSafe(|| runtime.block_on(render)));

            let _ = reply.send(result.unwrap_or(Err(Error::Panicked)));

            // Nothing takes over the pages of a worker that ends, so it lives on, with a new isolate, as one that panicked
            // may be in any state...
            if panic::catch_unwind(AssertUnwindSafe(|| self.housekeep(&runtime))).is_err() {
                tracing::error!("an SSR worker panicked while it cleaned up after a page, and loads the bundle again");
                self.isolate = None;
            }
        }
    }

    /// Let V8 catch up, now that no page waits for it.
    fn housekeep(&mut self, runtime: &Handle) {
        let Some(isolate) = &mut self.isolate else {
            return;
        };

        // For the watchdog...
        let _runtime = runtime.enter();
        isolate.housekeep(*self.options.timeout);

        // Such as by a `FinalizationRegistry` that never ends...
        if isolate.is_interrupted() {
            tracing::warn!("an SSR worker took too long to clean up after a page, and loads the bundle again");
            self.isolate = None;
        }
    }

    fn render(&mut self, page: &str) -> Result<Option<Rendered>, Error> {
        let Some(mut isolate) = self.take_isolate() else {
            return Ok(None);
        };

        // Whatever the page waited before this doesn't count. Otherwise, once the workers fall behind, every page would
        // be interrupted right away, and they'd do nothing but load isolates...
        let result = isolate.render(page, *self.options.timeout);

        // There's no telling what state an interrupted isolate is in...
        if !isolate.is_interrupted() {
            self.isolate = Some(isolate);
        }

        result
    }

    /// The isolate, which is loaded when there's none. It's `None` for a while after that fails.
    fn take_isolate(&mut self) -> Option<Isolate> {
        if self.bundle_changed() {
            self.isolate = None;
            self.retry_at = None;
        }

        if let Some(isolate) = self.isolate.take() {
            return Some(isolate);
        }

        if self.retry_at.is_some_and(|retry_at| Instant::now() < retry_at) {
            return None;
        }

        // Whoever waits for it may be gone when it fails, so it's reported here...
        let isolate = Isolate::load(&self.options.bundle, self.options.heap_limit)
            .context("the SSR bundle couldn't be loaded")
            .map_err(laravel::report)
            .ok();
        self.retry_at = isolate.is_none().then(|| Instant::now() + RETRY_AFTER);

        isolate
    }

    fn bundle_changed(&mut self) -> bool {
        if !self.options.watch {
            return false;
        }

        let modified = fs::metadata(&self.options.bundle)
            .and_then(|bundle| bundle.modified())
            .ok();

        mem::replace(&mut self.modified, modified) != modified
    }
}
