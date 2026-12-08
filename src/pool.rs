//! The threads that render the pages.

mod worker;

use std::sync::{Arc, Mutex, mpsc};
use std::{io, thread};

use inertia::ssr::Rendered;
use laravel::config::Config;
use laravel::time::ExactDuration;
use tokio::runtime::Handle;
use tokio::sync::oneshot;
use tokio::time::{Instant, timeout_at};
use tracing::Span;

use crate::NativeSsrConfig;
use crate::error::{Error, Interruption};
use worker::Worker;

/// The workers, which take the pages to render from a queue. They end with the pool.
pub struct Pool {
    jobs: mpsc::Sender<Job>,
    timeout: ExactDuration,
}

/// A page to render.
struct Job {
    page: String,
    deadline: Instant,
    reply: oneshot::Sender<Result<Option<Rendered>, Error>>,
    /// The request's, so that what the page logs belongs to it.
    span: Span,
    runtime: Handle,
}

impl Pool {
    pub fn start(config: &Config) -> io::Result<Self> {
        let NativeSsrConfig { workers, timeout, .. } = *config.section();
        let options = worker::Options::new(config);
        let (jobs, queue) = mpsc::channel();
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
        let deadline = Instant::now() + *self.timeout;

        // Without any workers left, this drops the job, and `reply` with it...
        let _ = self.jobs.send(Job {
            page,
            deadline,
            reply,
            span: Span::current(),
            runtime: Handle::current(),
        });

        match timeout_at(deadline, rendered).await {
            Ok(result) => result.unwrap_or(Err(Error::Panicked)),
            Err(_) => Err(Interruption::TimedOut.into()),
        }
    }
}
