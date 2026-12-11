use super::native;

/// Add the function that writes to the application's log to the runtime's. `runtime/src/console.js` does the rest.
pub fn install(scope: &mut v8::PinScope<'_, '_>, functions: v8::Local<v8::Object>) -> Option<()> {
    native::add(scope, functions, "enabled", enabled)?;
    native::add(scope, functions, "log", log)
}

/// `enabled(level)`: whether the log writes messages of a level, so that the console formats only those it does.
fn enabled(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let enabled = match arguments.get(0).int32_value(scope).unwrap_or(1) {
        0 => tracing::enabled!(tracing::Level::DEBUG),
        2 => tracing::enabled!(tracing::Level::WARN),
        3 => tracing::enabled!(tracing::Level::ERROR),
        _ => tracing::enabled!(tracing::Level::INFO),
    };

    result.set_bool(enabled);
}

/// `log(level, message)`: write the message to the log, at `0` for debug, `1` for info, `2` for warning, or `3` for
/// error.
fn log(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    let level = arguments.get(0).int32_value(scope).unwrap_or(1);
    let message = arguments.get(1).to_rust_string_lossy(scope);

    match level {
        0 => tracing::debug!("{message}"),
        2 => tracing::warn!("{message}"),
        3 => tracing::error!("{message}"),
        _ => tracing::info!("{message}"),
    }
}

/// An error's stack, which starts with its message, or any other value as JSON or text.
pub fn describe(scope: &mut v8::PinScope<'_, '_>, value: v8::Local<'_, v8::Value>) -> String {
    v8::tc_scope!(let scope, scope);

    let described = if value.is_native_error() {
        v8::String::new(scope, "stack").and_then(|key| value.cast::<v8::Object>().get(scope, key.into()))
    } else if value.is_object() && !value.is_function() {
        v8::json::stringify(scope, value).map(Into::into)
    } else {
        None
    };

    described.unwrap_or(value).to_rust_string_lossy(scope)
}
