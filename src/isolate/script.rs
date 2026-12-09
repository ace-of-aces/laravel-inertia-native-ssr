use inertia::ssr::Rendered;

use super::{Scope, console, url};
use crate::error::Error;

/// The web APIs that V8 doesn't have, and the functions to render pages with. It's built from `runtime/src`.
const RUNTIME: &str = include_str!("../../runtime/dist/runtime.js");

/// The Node modules that Inertia's SSR server imports, as far as it uses them when the bundle starts it. It doesn't get
/// to listen.
const NODE_MODULES: [(&str, &str); 6] = [
    ("cluster", "export default {};"),
    ("fs", "export let existsSync, readFileSync;"),
    ("http", "export const createServer = () => ({ listen() {} });"),
    ("os", "export let availableParallelism;"),
    ("path", "export default {};"),
    ("process", "export {};"),
];

/// The JavaScript that renders pages. When any of it fails, it leaves an exception in the scope.
pub struct Script {
    /// The bundle's default export.
    render_page: v8::Global<v8::Function>,
    /// The runtime's function that renders a page with it.
    render: v8::Global<v8::Function>,
    run_timer: v8::Global<v8::Function>,
}

impl Script {
    pub fn load(scope: &mut Scope<'_, '_, '_, '_>, name: &str, bundle: &str) -> Option<Self> {
        url::install(scope)?;
        let runtime = compile(scope, "runtime.js", RUNTIME)?;
        evaluate(scope, runtime)?;
        let render = export(scope, runtime, "render")?;
        let run_timer = export(scope, runtime, "runTimer")?;

        let bundle = compile(scope, name, bundle)?;
        let evaluated = evaluate(scope, bundle)?;
        settle(scope, evaluated, run_timer)?;
        let render_page = export(scope, bundle, "default")?;

        // Only now, as Inertia's SSR server announces itself while the bundle loads...
        console::install(scope)?;

        Some(Self {
            render_page: v8::Global::new(scope, render_page),
            render: v8::Global::new(scope, render),
            run_timer: v8::Global::new(scope, run_timer),
        })
    }

    /// Render a page object, as JSON. The page is `None` when the bundle leaves it to the browser.
    pub fn render(&self, scope: &mut Scope<'_, '_, '_, '_>, page: &str) -> Option<Result<Option<Rendered>, Error>> {
        let [render_page, render, run_timer] =
            [&self.render_page, &self.render, &self.run_timer].map(|function| v8::Local::new(scope, function));

        let page = v8::String::new(scope, page)?;
        let this = v8::undefined(scope).into();
        let promise = render.call(scope, this, &[render_page.into(), page.into()])?;
        let output = settle(scope, promise.cast(), run_timer)?;

        read_page(scope, output)
    }
}

/// Read the page that the bundle rendered: `None` when it's left to the browser. Reading it straight from V8 is much
/// faster than through JSON, which would escape all of its HTML just to unescape it again.
fn read_page<'s>(
    scope: &mut Scope<'s, '_, '_, '_>,
    output: v8::Local<'s, v8::Value>,
) -> Option<Result<Option<Rendered>, Error>> {
    if output.is_null_or_undefined() {
        return Some(Ok(None));
    }

    let Ok(output) = output.try_cast::<v8::Object>() else {
        return Some(Err(invalid_page("it isn't an object")));
    };

    let Ok(body) = property(scope, output, "body")?.try_cast::<v8::String>() else {
        return Some(Err(invalid_page("its `body` isn't a string")));
    };

    let head = property(scope, output, "head")?;
    let head = if head.is_undefined() {
        Vec::new()
    } else {
        let Ok(head) = head.try_cast::<v8::Array>() else {
            return Some(Err(invalid_page("its `head` isn't an array")));
        };
        let mut tags = Vec::with_capacity(head.length() as usize);

        for index in 0..head.length() {
            let Ok(tag) = head.get_index(scope, index)?.try_cast::<v8::String>() else {
                return Some(Err(invalid_page("its `head` has something other than strings")));
            };

            tags.push(tag.to_rust_string_lossy(scope));
        }

        tags
    };

    Some(Ok(Some(Rendered {
        head,
        body: body.to_rust_string_lossy(scope),
    })))
}

fn property<'s>(
    scope: &mut Scope<'s, '_, '_, '_>,
    object: v8::Local<'s, v8::Object>,
    name: &str,
) -> Option<v8::Local<'s, v8::Value>> {
    let key = v8::String::new(scope, name)?;

    object.get(scope, key.into())
}

fn invalid_page(reason: &str) -> Error {
    Error::InvalidPage(serde::de::Error::custom(reason))
}

fn compile<'s>(scope: &mut v8::PinScope<'s, '_>, name: &str, source: &str) -> Option<v8::Local<'s, v8::Module>> {
    let name = v8::String::new(scope, name)?.into();
    let source = v8::String::new(scope, source)?;
    let origin = v8::ScriptOrigin::new(scope, name, 0, 0, false, 0, None, false, false, true, None);

    v8::script_compiler::compile_module(scope, &mut v8::script_compiler::Source::new(source, Some(&origin)))
}

/// Run a module, whose exports are complete once the promise settles.
fn evaluate<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    module: v8::Local<'s, v8::Module>,
) -> Option<v8::Local<'s, v8::Promise>> {
    module.instantiate_module(scope, resolve)?;

    Some(module.evaluate(scope)?.cast())
}

/// Resolve a module that the bundle imports.
fn resolve<'s>(
    context: v8::Local<'s, v8::Context>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
    _importer: v8::Local<'s, v8::Module>,
) -> Option<v8::Local<'s, v8::Module>> {
    v8::callback_scope!(unsafe scope, context);

    let specifier = specifier.to_rust_string_lossy(scope);
    let name = specifier.strip_prefix("node:").unwrap_or(&specifier);

    match NODE_MODULES.iter().find(|(module, _)| *module == name) {
        Some((_, source)) => compile(scope, &specifier, source),
        None => throw(
            scope,
            &format!("the SSR bundle imports `{specifier}`, but it has to be a single file that includes its packages"),
        ),
    }
}

fn export<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    module: v8::Local<'s, v8::Module>,
    name: &str,
) -> Option<v8::Local<'s, v8::Function>> {
    let key = v8::String::new(scope, name)?;
    let exports: v8::Local<v8::Object> = module.get_module_namespace().cast();

    match exports.get(scope, key.into())?.try_cast() {
        Ok(function) => Some(function),
        Err(_) => throw(scope, &format!("the SSR bundle's `{name}` export isn't a function")),
    }
}

/// Run whatever the promise waits for, until it settles.
fn settle<'s>(
    scope: &mut Scope<'s, '_, '_, '_>,
    promise: v8::Local<'s, v8::Promise>,
    run_timer: v8::Local<'s, v8::Function>,
) -> Option<v8::Local<'s, v8::Value>> {
    let this = v8::undefined(scope).into();

    loop {
        scope.perform_microtask_checkpoint();

        if scope.has_terminated() {
            return None;
        }

        match promise.state() {
            v8::PromiseState::Fulfilled => return Some(promise.result(scope)),
            v8::PromiseState::Rejected => {
                let error = promise.result(scope);
                scope.throw_exception(error);

                return None;
            }
            v8::PromiseState::Pending => {
                if run_timer.call(scope, this, &[])?.is_false() {
                    return throw(
                        scope,
                        "the page waits for something that can't happen, such as the response to a request",
                    );
                }
            }
        }
    }
}

fn throw<T>(scope: &mut v8::PinScope<'_, '_>, message: &str) -> Option<T> {
    let message = v8::String::new(scope, message)?;
    let error = v8::Exception::error(scope, message);
    scope.throw_exception(error);

    None
}
