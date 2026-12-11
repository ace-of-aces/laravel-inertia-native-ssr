//! Random bytes and digests, for `crypto` in `runtime/src/crypto.js`.

use sha1::Sha1;
use sha2::{Digest, Sha256, Sha384, Sha512};

use super::native;

/// Add the functions to the runtime's.
pub fn install(scope: &mut v8::PinScope<'_, '_>, functions: v8::Local<v8::Object>) -> Option<()> {
    native::add(scope, functions, "fillRandom", fill_random)?;
    native::add(scope, functions, "digest", digest)
}

/// `fillRandom(view)`: fill the view's bytes with random ones, from the operating system.
fn fill_random(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    let Ok(view) = arguments.get(0).try_cast::<v8::ArrayBufferView>() else {
        return;
    };

    // SAFETY: no JavaScript runs while it's written to.
    if let Err(error) = getrandom::fill(unsafe { native::bytes_mut(&view) }) {
        native::throw_type_error(
            scope,
            &format!("the operating system has no random bytes to give: {error}"),
        );
    }
}

/// `digest(algorithm, view)`: the digest of the view's bytes, in a new `ArrayBuffer`, with `SHA-1`, `SHA-256`,
/// `SHA-384` or `SHA-512`.
fn digest(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let Ok(view) = arguments.get(1).try_cast::<v8::ArrayBufferView>() else {
        return;
    };

    let digest = {
        let bytes = native::bytes(&view);

        match arguments.get(0).to_rust_string_lossy(scope).as_str() {
            "SHA-1" => Sha1::digest(bytes).to_vec(),
            "SHA-256" => Sha256::digest(bytes).to_vec(),
            "SHA-384" => Sha384::digest(bytes).to_vec(),
            "SHA-512" => Sha512::digest(bytes).to_vec(),
            _ => return,
        }
    };

    if let Some(buffer) = native::array_buffer_with(scope, &digest) {
        result.set(buffer.into());
    }
}
