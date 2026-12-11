//! The functions that Rust provides to the runtime, on `globalThis.__native`, which `runtime/src/native.js` takes away
//! before the bundle runs. They trust the runtime to call them with the right types, and return `undefined` otherwise.

use std::slice;

use v8::MapFnTo;

use super::{async_context, console, crypto, encoding, time, url};

/// Make the functions available to the runtime.
pub fn install(scope: &mut v8::PinScope<'_, '_>) -> Option<()> {
    let native = v8::Object::new(scope);

    let section = v8::Object::new(scope);
    async_context::install(scope, section)?;
    set(scope, native, "asyncContext", section.into())?;

    let section = v8::Object::new(scope);
    console::install(scope, section)?;
    set(scope, native, "console", section.into())?;

    let section = v8::Object::new(scope);
    crypto::install(scope, section)?;
    set(scope, native, "crypto", section.into())?;

    let section = v8::Object::new(scope);
    encoding::install(scope, section)?;
    set(scope, native, "encoding", section.into())?;

    let section = v8::Object::new(scope);
    time::install(scope, section)?;
    set(scope, native, "time", section.into())?;

    let section = v8::Object::new(scope);
    url::install(scope, section)?;
    set(scope, native, "url", section.into())?;

    let global = scope.get_current_context().global(scope);

    set(scope, global, "__native", native.into())
}

/// Add a function to an object.
pub fn add(
    scope: &mut v8::PinScope<'_, '_>,
    object: v8::Local<v8::Object>,
    name: &str,
    callback: impl MapFnTo<v8::FunctionCallback>,
) -> Option<()> {
    let function = v8::Function::new(scope, callback)?;

    set(scope, object, name, function.into())
}

/// Set a property of an object.
pub fn set(
    scope: &mut v8::PinScope<'_, '_>,
    object: v8::Local<v8::Object>,
    name: &str,
    value: v8::Local<v8::Value>,
) -> Option<()> {
    let key = v8::String::new(scope, name)?;

    object.set(scope, key.into(), value).map(drop)
}

/// The bytes that a view looks at.
///
/// The slice has to be dropped before any JavaScript runs, which could detach or resize the buffer. Garbage collection
/// doesn't move a buffer's bytes.
pub fn bytes(view: &v8::ArrayBufferView) -> &[u8] {
    let length = view.byte_length();

    if length == 0 {
        return &[];
    }

    // SAFETY: the view's data is `length` bytes long, and stays put until JavaScript runs, as above.
    unsafe { slice::from_raw_parts(view.data().cast::<u8>(), length) }
}

/// The bytes that a view looks at, to change them.
///
/// # Safety
///
/// As for [`bytes`], and nothing else may read or write these bytes while the slice lives, such as through another view
/// of the same buffer. The caller picks how long that is.
pub unsafe fn bytes_mut<'a>(view: &v8::ArrayBufferView) -> &'a mut [u8] {
    let length = view.byte_length();

    if length == 0 {
        return &mut [];
    }

    // SAFETY: the view's data is `length` bytes long, and the caller doesn't let anything else at it meanwhile.
    unsafe { slice::from_raw_parts_mut(view.data().cast::<u8>(), length) }
}

/// A new `ArrayBuffer` of `length` zeroed bytes, from the isolate's allocator, which counts them against its limit.
/// Throws a `RangeError` when they don't fit, as V8 does.
pub fn array_buffer<'s>(scope: &mut v8::PinScope<'s, '_>, length: usize) -> Option<v8::Local<'s, v8::ArrayBuffer>> {
    let buffer = v8::ArrayBuffer::maybe_new(scope, length);

    if buffer.is_none()
        && let Some(message) = v8::String::new(scope, "Array buffer allocation failed")
    {
        let error = v8::Exception::range_error(scope, message);
        scope.throw_exception(error);
    }

    buffer
}

/// The bytes of a buffer that was just made, to fill them.
///
/// # Safety
///
/// As for [`bytes_mut`].
pub unsafe fn buffer_bytes_mut<'a>(buffer: &v8::ArrayBuffer) -> &'a mut [u8] {
    let length = buffer.byte_length();

    match buffer.data() {
        // The buffer's data is `length` bytes long, and the caller doesn't let anything else at it meanwhile...
        Some(data) if length > 0 => unsafe { slice::from_raw_parts_mut(data.cast::<u8>().as_ptr(), length) },
        _ => &mut [],
    }
}

/// A new `ArrayBuffer` with these bytes.
pub fn array_buffer_with<'s>(scope: &mut v8::PinScope<'s, '_>, bytes: &[u8]) -> Option<v8::Local<'s, v8::ArrayBuffer>> {
    let buffer = array_buffer(scope, bytes.len())?;

    // Nothing else has the new buffer yet...
    unsafe { buffer_bytes_mut(&buffer) }.copy_from_slice(bytes);

    Some(buffer)
}

/// Throw a `TypeError`.
pub fn throw_type_error(scope: &mut v8::PinScope<'_, '_>, message: &str) {
    if let Some(message) = v8::String::new(scope, message) {
        let error = v8::Exception::type_error(scope, message);
        scope.throw_exception(error);
    }
}
