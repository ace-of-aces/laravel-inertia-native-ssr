//! The threads that render the pages.

mod worker;

use std::collections::VecDeque;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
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
    queue: Arc<Queue>,
    timeout: ExactDuration,
}

/// The pages that wait for a worker. The worker that waits since last takes the next one: it rendered a page just
/// before, so its isolate is the warmest, and the others' don't have to be loaded until the pages need them.
struct Queue {
    state: Mutex<QueueState>,
    /// What each worker waits on.
    wake: Box<[Condvar]>,
    capacity: usize,
}

struct QueueState {
    jobs: VecDeque<Job>,
    /// The workers that wait, the one that waits since last on top.
    idle: Vec<usize>,
    closed: bool,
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
        let queue = Arc::new(Queue {
            state: Mutex::new(QueueState {
                jobs: VecDeque::new(),
                idle: Vec::with_capacity(workers.get()),
                closed: false,
            }),
            wake: (0..workers.get()).map(|_| Condvar::new()).collect(),
            capacity: workers.get().saturating_mul(QUEUE_SIZE),
        });
        let pool = Self { queue, timeout };

        for id in 0..workers.get() {
            let options = options.clone();
            let queue = Arc::clone(&pool.queue);

            // When this fails, dropping the pool ends the workers that were started...
            thread::Builder::new()
                .name("inertia-ssr".to_owned())
                .spawn(move || Worker::new(options).run(&queue, id))?;
        }

        Ok(pool)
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

        self.queue.push(job)?;

        match time::timeout(*self.timeout, rendered).await {
            Ok(result) => result.unwrap_or(Err(Error::Panicked)),
            Err(_) => Err(Interruption::TimedOut.into()),
        }
    }
}

impl Drop for Pool {
    fn drop(&mut self) {
        self.queue.close();
    }
}

impl Queue {
    fn push(&self, job: Job) -> Result<(), Error> {
        let idle = {
            let mut state = self.lock();

            if state.jobs.len() >= self.capacity {
                return Err(Error::Busy);
            }

            state.jobs.push_back(job);
            state.idle.pop()
        };

        // Once unlocked, so that the worker doesn't wake up only to wait for the lock...
        if let Some(worker) = idle {
            self.wake[worker].notify_one();
        }

        Ok(())
    }

    /// The next page for a worker to render, once there's one. It's `None` when the pool has ended, and no pages are
    /// left.
    fn pop(&self, worker: usize) -> Option<Job> {
        let mut state = self.lock();

        loop {
            if let Some(job) = state.jobs.pop_front() {
                return Some(job);
            }

            if state.closed {
                return None;
            }

            // It's still there when it woke up for no reason...
            if !state.idle.contains(&worker) {
                state.idle.push(worker);
            }

            state = self.wake[worker].wait(state).unwrap_or_else(PoisonError::into_inner);
        }
    }

    fn close(&self) {
        self.lock().closed = true;

        for wake in &self.wake {
            wake.notify_one();
        }
    }

    fn lock(&self) -> MutexGuard<'_, QueueState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
