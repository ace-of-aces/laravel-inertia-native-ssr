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
    let message = escape_controls(arguments.get(1).to_rust_string_lossy(scope));

    match level {
        0 => tracing::debug!("{message}"),
        2 => tracing::warn!("{message}"),
        3 => tracing::error!("{message}"),
        _ => tracing::info!("{message}"),
    }
}

/// The text with control characters escaped, but for line breaks and tabs, as `\u{1b}`. Pages may write what visitors
/// sent, which could otherwise move the cursor of a terminal that shows the log, or clear it.
pub fn escape_controls(text: String) -> String {
    let escaped = |character: char| character.is_control() && character != '\n' && character != '\t';

    if !text.contains(escaped) {
        return text;
    }

    let mut escaping = String::with_capacity(text.len() + 16);

    for character in text.chars() {
        if escaped(character) {
            escaping.extend(character.escape_unicode());
        } else {
            escaping.push(character);
        }
    }

    escaping
}

/// The runtime's `inspect()`, as Node's: what an object is, as text, but only so deep, and with only so many items.
pub struct Inspect(pub v8::Global<v8::Function>);

/// How long the description of what a page threw may be, in bytes. It's reported, and pages may throw whatever they have,
/// such as their props.
const MAX_DESCRIPTION: usize = 16 * 1024;

/// An error's stack, which starts with its message, any other object as `inspect()` shows it, or other values as text.
pub fn describe<'s>(scope: &mut v8::PinScope<'s, '_>, value: v8::Local<'s, v8::Value>) -> String {
    v8::tc_scope!(let scope, scope);

    let described = if value.is_native_error() {
        v8::String::new(scope, "stack").and_then(|key| value.cast::<v8::Object>().get(scope, key.into()))
    } else if value.is_object() {
        inspect(scope, value).or_else(|| v8::json::stringify(scope, value).map(Into::into))
    } else {
        None
    };

    truncate(described.unwrap_or(value).to_rust_string_lossy(scope))
}

/// The value as the runtime's `inspect()` shows it, once the runtime has loaded.
fn inspect<'s>(scope: &mut v8::PinScope<'s, '_>, value: v8::Local<'s, v8::Value>) -> Option<v8::Local<'s, v8::Value>> {
    let inspect = scope.get_slot::<Inspect>()?.0.clone();
    let inspect = v8::Local::new(scope, inspect);
    let this = v8::undefined(scope).into();

    inspect.call(scope, this, &[value])
}

fn truncate(mut text: String) -> String {
    if text.len() <= MAX_DESCRIPTION {
        return text;
    }

    let end = text.floor_char_boundary(MAX_DESCRIPTION);
    let rest = text.len().saturating_sub(end);
    text.truncate(end);
    text.push_str(&format!("... {rest} more bytes"));

    text
}
