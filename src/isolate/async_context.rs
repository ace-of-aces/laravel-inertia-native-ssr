//! What `AsyncLocalStorage` in `runtime/src/async-context.js` keeps its stores in: V8's "continuation-preserved embedder
//! data", which V8 carries over to the promise reactions that are created while it's set, as Node does.

use super::native;

/// Add the functions to the runtime's.
pub fn install(scope: &mut v8::PinScope<'_, '_>, functions: v8::Local<v8::Object>) -> Option<()> {
    native::add(scope, functions, "get", get)?;
    native::add(scope, functions, "set", set)
}

/// `get()`: the current value.
fn get(scope: &mut v8::PinScope, _: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    result.set(scope.get_continuation_preserved_embedder_data());
}

/// `set(value)`: change the current value.
fn set(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    scope.set_continuation_preserved_embedder_data(arguments.get(0));
}
