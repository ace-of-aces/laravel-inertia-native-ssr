use std::panic::{self, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError, mpsc};
use std::time::{Duration, Instant, SystemTime};
use std::{fs, mem};

use inertia::ssr::Rendered;
use laravel::config::Config;
use laravel::time::ExactDuration;

use super::Job;
use crate::NativeSsrConfig;
use crate::error::{Error, Interruption};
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
    pub fn run(mut self, queue: &Mutex<mpsc::Receiver<Job>>) {
        while let Some(job) = next(queue) {
            // The visitor left, or has waited for too long...
            if job.reply.is_closed() {
                continue;
            }

            let result = panic::catch_unwind(AssertUnwindSafe(|| job.span.in_scope(|| self.render(&job))));

            let _ = job.reply.send(result.unwrap_or(Err(Error::Panicked)));
        }
    }

    fn render(&mut self, job: &Job) -> Result<Option<Rendered>, Error> {
        let Some(mut isolate) = self.take_isolate()? else {
            return Ok(None);
        };

        let interrupt = isolate.interrupt();
        // Whatever the page waited before this doesn't count. Otherwise, once the workers fall behind, every page would
        // be interrupted right away, and they'd do nothing but load isolates...
        let timeout = *self.options.timeout;
        let watchdog = job.runtime.spawn(async move {
            tokio::time::sleep(timeout).await;
            interrupt.stop(Interruption::TimedOut);
        });

        let result = isolate.render(&job.page);

        watchdog.abort();

        // There's no telling what state an interrupted isolate is in...
        if !isolate.is_interrupted() {
            self.isolate = Some(isolate);
        }

        result
    }

    /// The isolate, which is loaded when there's none. It's `None` for a while after that fails.
    fn take_isolate(&mut self) -> Result<Option<Isolate>, Error> {
        if self.bundle_changed() {
            self.isolate = None;
            self.retry_at = None;
        }

        if let Some(isolate) = self.isolate.take() {
            return Ok(Some(isolate));
        }

        if self.retry_at.is_some_and(|retry_at| Instant::now() < retry_at) {
            return Ok(None);
        }

        let isolate = Isolate::load(&self.options.bundle, self.options.heap_limit);
        self.retry_at = isolate.is_err().then(|| Instant::now() + RETRY_AFTER);

        isolate.map(Some)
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

fn next(queue: &Mutex<mpsc::Receiver<Job>>) -> Option<Job> {
    queue.lock().unwrap_or_else(PoisonError::into_inner).recv().ok()
}
