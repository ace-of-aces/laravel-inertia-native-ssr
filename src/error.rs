use std::io;
use std::path::PathBuf;

/// Why a page couldn't be rendered on the server.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// The SSR bundle is missing, or can't be read.
    #[error("can't read the SSR bundle at {}: {error}", path.display())]
    UnreadableBundle {
        /// Where the bundle should be.
        path: PathBuf,
        /// Why it can't be read.
        error: io::Error,
    },
    /// The JavaScript threw this error.
    #[error("{0}")]
    Exception(String),
    /// The JavaScript was stopped.
    #[error(transparent)]
    Interrupted(#[from] Interruption),
    /// The SSR bundle rendered something that has no `body`.
    #[error("the SSR bundle rendered something other than a page: {0}")]
    InvalidPage(#[from] serde_json::Error),
    /// Too many other pages wait for a worker.
    #[error("too many pages wait to be rendered, which more `INERTIA_SSR_WORKERS` can help with")]
    Busy,
    /// The worker panicked.
    #[error("the worker panicked")]
    Panicked,
}

/// Why the JavaScript that renders a page was stopped.
#[derive(Debug, Clone, Copy, thiserror::Error)]
#[non_exhaustive]
pub enum Interruption {
    /// The page took too long.
    #[error("the page took longer to render than `INERTIA_SSR_TIMEOUT`")]
    TimedOut,
    /// The SSR bundle took too long to load.
    #[error("the SSR bundle took too long to load")]
    LoadTimedOut,
    /// The page needed too much memory.
    #[error("the page needed more memory to render than `INERTIA_SSR_HEAP_LIMIT`")]
    OutOfMemory,
}
