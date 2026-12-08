use std::io;
use std::path::PathBuf;

/// Why a page couldn't be rendered.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("can't read the SSR bundle at {}: {error}", path.display())]
    UnreadableBundle { path: PathBuf, error: io::Error },
    #[error("{0}")]
    Exception(String),
    #[error(transparent)]
    Interrupted(#[from] Interruption),
    #[error("the SSR bundle rendered something other than a page: {0}")]
    InvalidPage(#[from] serde_json::Error),
    #[error("too many pages wait to be rendered, which more `INERTIA_SSR_WORKERS` can help with")]
    Busy,
    #[error("the worker panicked")]
    Panicked,
}

/// Why an isolate was stopped while it ran JavaScript.
#[derive(Debug, Clone, Copy, thiserror::Error)]
pub enum Interruption {
    #[error("the page took longer to render than `INERTIA_SSR_TIMEOUT`")]
    TimedOut,
    #[error("the SSR bundle took too long to load")]
    LoadTimedOut,
    #[error("the page needed more memory to render than `INERTIA_SSR_HEAP_LIMIT`")]
    OutOfMemory,
}
