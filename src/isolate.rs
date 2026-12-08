//! V8 with the SSR bundle loaded.

mod console;
mod engine;
mod script;

use std::fs;
use std::path::Path;
use std::time::Duration;

use inertia::ssr::Rendered;
use serde::Deserialize;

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
        #[derive(Deserialize)]
        struct Output {
            #[serde(default)]
            head: Vec<String>,
            body: String,
        }

        let _watchdog = self.engine.watch(timeout, Interruption::TimedOut);

        let output = {
            v8::scope_with_context!(let scope, &mut self.engine.isolate, &self.context);
            v8::tc_scope!(let scope, scope);

            let Some(output) = self.script.render(scope, page) else {
                return Err(error(scope, &self.engine.interrupt));
            };

            output
        };
        let output: Option<Output> = serde_json::from_str(&output)?;

        Ok(output.map(|Output { head, body }| Rendered { head, body }))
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

    Error::Exception(console::describe(scope, exception))
}
