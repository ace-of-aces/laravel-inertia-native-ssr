//! V8 with the SSR bundle loaded.
//!
//! V8 calls much of this code, through functions that can't unwind, so a panic in it would abort the whole application.
//! Hence, it throws JavaScript errors or returns early instead, and these lints keep it that way.
#![deny(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::todo,
    clippy::unimplemented,
    clippy::unreachable,
    clippy::unwrap_used
)]

mod async_context;
mod console;
mod crypto;
mod encoding;
mod engine;
mod native;
mod script;
mod time;
mod url;

use std::fs;
use std::path::Path;
use std::time::Duration;

use inertia::ssr::Rendered;

use crate::error::{Error, Interruption};
use engine::{Engine, Interrupt};
use script::Script;

/// How long the bundle may take to load. A visitor who waits for it gives up after the configured timeout, as always.
const LOAD_TIMEOUT: Duration = Duration::from_secs(10);

/// A scope to run JavaScript in. Functions that take one return `None` once it has an exception.
type Scope<'s, 't, 'h, 'i> = v8::PinnedRef<'s, v8::TryCatch<'t, 'h, v8::HandleScope<'i>>>;

/// Renders pages, on the thread that loaded it, within a Tokio runtime.
pub struct Isolate {
    // Dropped before the engine, which they refer to...
    script: Script,
    context: v8::Global<v8::Context>,
    engine: Engine,
}

impl Isolate {
    /// Load the SSR bundle, whose JavaScript may use up to `heap_limit` bytes of memory.
    pub fn load(bundle: &Path, heap_limit: usize) -> Result<Self, Error> {
        let source = fs::read_to_string(bundle).map_err(|error| Error::UnreadableBundle {
            path: bundle.to_owned(),
            error,
        })?;
        let mut engine = Engine::start(heap_limit);
        let _watchdog = engine.watch(LOAD_TIMEOUT, Interruption::LoadTimedOut);

        let (script, context) = {
            v8::scope!(let scope, &mut engine.isolate);
            let context = v8::Context::new(scope, v8::ContextOptions::default());
            let scope = &mut v8::ContextScope::new(scope, context);
            v8::tc_scope!(let scope, scope);

            let Some(script) = Script::load(scope, &bundle.to_string_lossy(), &source) else {
                return Err(error(scope, &engine.interrupt));
            };

            (script, v8::Global::new(scope, context))
        };

        Ok(Self {
            script,
            context,
            engine,
        })
    }

    /// Render a page object, as JSON. The bundle may return `None`, to leave the page to the browser.
    pub fn render(&mut self, page: &str, timeout: Duration) -> Result<Option<Rendered>, Error> {
        let _watchdog = self.engine.watch(timeout, Interruption::TimedOut);

        v8::scope_with_context!(let scope, &mut self.engine.isolate, &self.context);
        v8::tc_scope!(let scope, scope);

        let Some(rendered) = self.script.render(scope, page) else {
            return Err(error(scope, &self.engine.interrupt));
        };

        rendered
    }

    /// Do what V8 left for later, in between renders. Whatever JavaScript that runs may take as long as a page.
    pub fn housekeep(&mut self, timeout: Duration) {
        let _watchdog = self.engine.watch(timeout, Interruption::TimedOut);

        self.engine.housekeep();
    }

    /// Whether the isolate was interrupted, and shouldn't render any more pages.
    pub fn is_interrupted(&self) -> bool {
        self.engine.interrupt.reason().is_some()
    }
}

fn error(scope: &mut Scope<'_, '_, '_, '_>, interrupt: &Interrupt) -> Error {
    if let Some(reason) = interrupt.reason() {
        return reason.into();
    }

    let exception = scope.exception().unwrap_or_else(|| v8::undefined(scope).into());
    let description = console::escape_controls(console::describe(scope, exception));

    match hint(&description) {
        Some(hint) => Error::Exception(format!("{description}\n{hint}")),
        None => Error::Exception(description),
    }
}

/// What to do about an error: for a buffer that didn't fit, or for what only browsers or Node have, that it's missing.
fn hint(description: &str) -> Option<String> {
    if description.starts_with("RangeError: Array buffer allocation failed") {
        return Some(
            "The page's `ArrayBuffer`s, such as those of typed arrays, would need more memory than \
             `INERTIA_SSR_HEAP_LIMIT` allows them."
                .to_owned(),
        );
    }

    let name = description
        .strip_prefix("ReferenceError: ")?
        .split_once(" is not defined")?
        .0;

    let hint = match name {
        "fetch" | "XMLHttpRequest" | "WebSocket" | "EventSource" => {
            "Pages can't make requests while they render on the server. Pass the data as props from the controller, \
             or request it once the page is in the browser, such as in an effect or `onMounted()`."
        }
        "window"
        | "document"
        | "navigator"
        | "location"
        | "localStorage"
        | "sessionStorage"
        | "matchMedia"
        | "requestAnimationFrame"
        | "IntersectionObserver"
        | "ResizeObserver"
        | "MutationObserver" => {
            "Only browsers have it, and pages render on the server first. Use it once the page is in the browser, \
             such as in an effect or `onMounted()`, or check `typeof` it first."
        }
        "process" | "Buffer" | "require" | "global" | "__dirname" | "__filename" => {
            "The SSR bundle doesn't run in Node, but in a JavaScript runtime with the web's APIs, so it has to use \
             those instead. What it can use is listed in \
             https://github.com/ace-of-aces/laravel-inertia-native-ssr/blob/main/docs/runtime.md"
        }
        _ => return None,
    };

    Some(format!("`{name}` isn't available: {hint}"))
}
