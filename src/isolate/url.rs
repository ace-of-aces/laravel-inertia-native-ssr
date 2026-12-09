//! A native `URL`, from the `url` crate. core-js's takes about 12 µs to parse one, and Inertia parses one for each of
//! a page's links. `runtime/src/url.js` wraps these functions in the web's `URL` class.

use url::{Url, quirks};
use v8::MapFnTo;

/// The parts of a URL, in the order that `runtime/src/url.js` expects them.
const PARTS: [fn(&Url) -> &str; 9] = [
    quirks::protocol,
    quirks::username,
    quirks::password,
    quirks::host,
    quirks::hostname,
    quirks::port,
    quirks::pathname,
    quirks::search,
    quirks::hash,
];

/// Make the functions available to the runtime, which takes them from `globalThis` before the bundle runs.
pub fn install(scope: &mut v8::PinScope<'_, '_>) -> Option<()> {
    let global = scope.get_current_context().global(scope);
    let functions = v8::Object::new(scope);

    add(scope, functions, "parse", parse)?;
    add(scope, functions, "set", set)?;

    let key = v8::String::new(scope, "__nativeUrl")?;

    global.set(scope, key.into(), functions.into()).map(drop)
}

fn add(
    scope: &mut v8::PinScope<'_, '_>,
    object: v8::Local<v8::Object>,
    name: &str,
    callback: impl MapFnTo<v8::FunctionCallback>,
) -> Option<()> {
    let key = v8::String::new(scope, name)?;
    let function = v8::Function::new(scope, callback)?;

    object.set(scope, key.into(), function.into()).map(drop)
}

/// `parse(url, base?)`: the parts of the URL, or `null` when it isn't one.
fn parse(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let input = arguments.get(0).to_rust_string_lossy(scope);
    let base = arguments.get(1);

    let url = if base.is_undefined() {
        Url::parse(&input)
    } else {
        Url::parse(&base.to_rust_string_lossy(scope)).and_then(|base| base.join(&input))
    };

    match url {
        Ok(url) => result.set(parts(scope, &url).into()),
        Err(_) => result.set_null(),
    }
}

/// `set(href, part, value)`: the parts of the URL after setting one of them like its setter does.
fn set(scope: &mut v8::PinScope, arguments: v8::FunctionCallbackArguments, mut result: v8::ReturnValue) {
    let Ok(mut url) = Url::parse(&arguments.get(0).to_rust_string_lossy(scope)) else {
        return result.set_null();
    };
    let part = arguments.get(1).to_rust_string_lossy(scope);
    let value = arguments.get(2).to_rust_string_lossy(scope);

    // A value that isn't valid for its part leaves the URL as it is, as in browsers...
    let _ = match part.as_str() {
        "protocol" => quirks::set_protocol(&mut url, &value),
        "username" => quirks::set_username(&mut url, &value),
        "password" => quirks::set_password(&mut url, &value),
        "host" => quirks::set_host(&mut url, &value),
        "hostname" => quirks::set_hostname(&mut url, &value),
        "port" => quirks::set_port(&mut url, &value),
        "pathname" => {
            quirks::set_pathname(&mut url, &value);
            Ok(())
        }
        "search" => {
            quirks::set_search(&mut url, &value);
            Ok(())
        }
        "hash" => {
            quirks::set_hash(&mut url, &value);
            Ok(())
        }
        _ => Err(()),
    };

    result.set(parts(scope, &url).into());
}

/// `[href, origin, protocol, username, password, host, hostname, port, pathname, search, hash]`
fn parts<'s>(scope: &mut v8::PinScope<'s, '_>, url: &Url) -> v8::Local<'s, v8::Array> {
    let mut strings = Vec::with_capacity(PARTS.len() + 2);

    for part in [quirks::href(url), &quirks::origin(url)]
        .into_iter()
        .chain(PARTS.map(|part| part(url)))
    {
        let string = v8::String::new(scope, part).map_or_else(|| v8::String::empty(scope), Into::into);
        strings.push(string.into());
    }

    v8::Array::new_with_elements(scope, &strings)
}
