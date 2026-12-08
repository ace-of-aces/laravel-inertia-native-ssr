use v8::MapFnTo;

/// Make the bundle's console write to the application's log.
pub fn install(scope: &mut v8::PinScope<'_, '_>) -> Option<()> {
    let key = v8::String::new(scope, "console")?;
    let global = scope.get_current_context().global(scope);
    let console: v8::Local<v8::Object> = global.get(scope, key.into())?.try_cast().ok()?;

    set(scope, console, "debug", debug)?;
    set(scope, console, "error", error)?;
    set(scope, console, "info", info)?;
    set(scope, console, "log", info)?;
    set(scope, console, "trace", debug)?;
    set(scope, console, "warn", warn)
}

fn set(
    scope: &mut v8::PinScope<'_, '_>,
    console: v8::Local<v8::Object>,
    method: &str,
    callback: impl MapFnTo<v8::FunctionCallback>,
) -> Option<()> {
    let key = v8::String::new(scope, method)?;
    let function = v8::Function::new(scope, callback)?;

    console.set(scope, key.into(), function.into()).map(drop)
}

fn debug(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    tracing::debug!("{}", line(scope, &arguments));
}

fn error(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    tracing::error!("{}", line(scope, &arguments));
}

fn info(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    tracing::info!("{}", line(scope, &arguments));
}

fn warn(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    tracing::warn!("{}", line(scope, &arguments));
}

fn line(scope: &mut v8::PinScope, arguments: &v8::FunctionCallbackArguments) -> String {
    let values: Vec<_> = (0..arguments.length())
        .map(|index| describe(scope, arguments.get(index)))
        .collect();

    values.join(" ")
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
