//! The clock of `performance`, in `runtime/src/performance.js`: milliseconds since the process started to render pages,
//! as the isolates of all workers share it.

use std::sync::LazyLock;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use super::native;

/// When the clock started, and when that was in milliseconds since the Unix epoch.
static ORIGIN: LazyLock<(Instant, f64)> = LazyLock::new(|| {
    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |since| since.as_secs_f64() * 1000.0);

    (Instant::now(), since_epoch)
});

/// Add the clock to the runtime's functions, and when it started as `origin`.
pub fn install(scope: &mut v8::PinScope<'_, '_>, functions: v8::Local<v8::Object>) -> Option<()> {
    native::add(scope, functions, "now", now)?;

    let origin = v8::Number::new(scope, ORIGIN.1);

    native::set(scope, functions, "origin", origin.into())
}

/// `now()`: the milliseconds since the clock started, with microseconds.
fn now(scope: &mut v8::PinScope, _: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let elapsed = ORIGIN.0.elapsed().as_secs_f64() * 1000.0;

    result.set(v8::Number::new(scope, elapsed).into());
}
