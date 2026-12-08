//! The threads that render the pages.

mod worker;

use std::sync::mpsc::{self, TrySendError};
use std::sync::{Arc, Mutex};
use std::{io, thread};

use inertia::ssr::Rendered;
use laravel::config::Config;
use laravel::context::Context;
use laravel::time::ExactDuration;
use tokio::runtime::Handle;
use tokio::sync::oneshot;
use tokio::time;
use tracing::Span;

use crate::NativeSsrConfig;
use crate::error::{Error, Interruption};
use worker::Worker;

/// How many pages may wait for each worker. With more, they'd all wait until it's too late to render them.
const QUEUE_SIZE: usize = 16;

/// The workers, which take the pages to render from a queue. They end with the pool.
pub struct Pool {
    jobs: mpsc::SyncSender<Job>,
    timeout: ExactDuration,
}

/// A page to render.
struct Job {
    page: String,
    reply: oneshot::Sender<Result<Option<Rendered>, Error>>,
    runtime: Handle,
    /// The request's, so that what the page logs belongs to it.
    context: Context,
    span: Span,
}

impl Pool {
    pub fn start(config: &Config) -> io::Result<Self> {
        let NativeSsrConfig { workers, timeout, .. } = *config.section();
        let options = worker::Options::new(config);
        let (jobs, queue) = mpsc::sync_channel(workers.get().saturating_mul(QUEUE_SIZE));
        let queue = Arc::new(Mutex::new(queue));

        for _ in 0..workers.get() {
            let options = options.clone();
            let queue = Arc::clone(&queue);

            thread::Builder::new()
                .name("inertia-ssr".to_owned())
                .spawn(move || Worker::new(options).run(&queue))?;
        }

        Ok(Self { jobs, timeout })
    }

    /// Render a page object, as JSON. It's `None` when the page is to be rendered in the browser.
    pub async fn render(&self, page: String) -> Result<Option<Rendered>, Error> {
        let (reply, rendered) = oneshot::channel();

        let job = Job {
            page,
            reply,
            runtime: Handle::current(),
            context: Context::current().expect("pages should be rendered inside the application"),
            span: Span::current(),
        };

        // Without any workers left, this drops the job, and `reply` with it...
        if let Err(TrySendError::Full(_)) = self.jobs.try_send(job) {
            return Err(Error::Busy);
        }

        match time::timeout(*self.timeout, rendered).await {
            Ok(result) => result.unwrap_or(Err(Error::Panicked)),
            Err(_) => Err(Interruption::TimedOut.into()),
        }
    }
}
