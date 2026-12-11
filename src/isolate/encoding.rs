//! UTF-8, for `TextEncoder` and `TextDecoder` in `runtime/src/encoding.js`. V8 has a string's characters at hand, and
//! Rust's UTF-8 handles invalid bytes like the Encoding Standard: each maximal invalid sequence becomes one U+FFFD.

use std::borrow::Cow;

use super::native;

/// Add the functions to the runtime's.
pub fn install(scope: &mut v8::PinScope<'_, '_>, functions: v8::Local<v8::Object>) -> Option<()> {
    native::add(scope, functions, "encode", encode)?;
    native::add(scope, functions, "encodeInto", encode_into)?;
    native::add(scope, functions, "decode", decode)
}

/// `encode(string)`: the string's UTF-8, with lone surrogates as U+FFFD, in a new `Uint8Array`.
fn encode(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let Ok(string) = arguments.get(0).try_cast::<v8::String>() else {
        return;
    };

    // A lone surrogate takes 3 bytes, as U+FFFD does...
    let length = string.utf8_length(scope);
    let Some(buffer) = native::array_buffer(scope, length) else {
        return;
    };

    // Nothing else has the new buffer yet...
    let out = unsafe { native::buffer_bytes_mut(&buffer) };
    string.write_utf8_v2(scope, out, v8::WriteFlags::kReplaceInvalidUtf8, None);

    if let Some(array) = v8::Uint8Array::new(scope, buffer, 0, length) {
        result.set(array.into());
    }
}

/// `encodeInto(string, destination)`: writes as many of the string's characters as fit into the `Uint8Array`, whole.
/// Returns `[read, written]`: how many UTF-16 code units it read, and how many bytes it wrote.
fn encode_into(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let (Ok(string), Ok(destination)) = (
        arguments.get(0).try_cast::<v8::String>(),
        arguments.get(1).try_cast::<v8::ArrayBufferView>(),
    ) else {
        return;
    };

    let (read, written) = {
        // SAFETY: no JavaScript runs while it's written to, and the string's characters are V8's own, not the buffer's.
        let out = unsafe { native::bytes_mut(&destination) };
        let view = v8::ValueView::new(scope, string);

        match view.data() {
            v8::ValueViewData::OneByte(latin1) => write(latin1.iter().map(|&byte| Ok::<_, ()>(char::from(byte))), out),
            v8::ValueViewData::TwoByte(units) => write(char::decode_utf16(units.iter().copied()), out),
        }
    };

    let counts = [
        v8::Number::new(scope, read as f64).into(),
        v8::Number::new(scope, written as f64).into(),
    ];

    result.set(v8::Array::new_with_elements(scope, &counts).into());
}

/// Write the characters as UTF-8 until the next doesn't fit, and count the code units read and the bytes written.
fn write<E>(characters: impl Iterator<Item = Result<char, E>>, out: &mut [u8]) -> (usize, usize) {
    let (mut read, mut written) = (0, 0);

    for character in characters {
        // A lone surrogate is one code unit...
        let (character, units) = match character {
            Ok(character) => (character, character.len_utf16()),
            Err(_) => (char::REPLACEMENT_CHARACTER, 1),
        };
        let length = character.len_utf8();

        let Some(space) = out.get_mut(written..written + length) else {
            break;
        };

        character.encode_utf8(space);
        read += units;
        written += length;
    }

    (read, written)
}

/// `decode(view, fatal)`: the UTF-8 that the view looks at, as a string, with invalid bytes as U+FFFD, or `null` when
/// there are any and `fatal` is true. The byte order mark is left to the JavaScript.
fn decode(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let Ok(view) = arguments.get(0).try_cast::<v8::ArrayBufferView>() else {
        return;
    };
    let fatal = arguments.get(1).is_true();

    let text = {
        let bytes = native::bytes(&view);

        if fatal {
            match std::str::from_utf8(bytes) {
                Ok(text) => Cow::Borrowed(text),
                Err(_) => return result.set_null(),
            }
        } else {
            String::from_utf8_lossy(bytes)
        }
    };

    match v8::String::new(scope, &text) {
        Some(string) => result.set(string.into()),
        None => native::throw_type_error(scope, "the decoded text is longer than a string can be"),
    }
}
