use std::collections::{HashMap, HashSet};
use std::num::NonZeroI32;

use inertia::ssr::Rendered;

use super::{Scope, console, native};
use crate::error::Error;

/// The web APIs that V8 doesn't have, and the functions to render pages with. It's built from `runtime/src`.
const RUNTIME: &str = include_str!("../../runtime/dist/runtime.js");

/// What the modules below import the runtime's exports as.
const RUNTIME_SPECIFIER: &str = "native-ssr:runtime";

/// The Node modules that the bundle may import: those of Inertia's SSR server, as far as it uses them when the bundle
/// starts it (it doesn't get to listen), and `AsyncLocalStorage`, which Svelte's async rendering needs.
const NODE_MODULES: [(&str, &str); 7] = [
    (
        "async_hooks",
        "import { AsyncLocalStorage, AsyncResource } from 'native-ssr:runtime';
        export { AsyncLocalStorage, AsyncResource };
        export default { AsyncLocalStorage, AsyncResource };",
    ),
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
        native::install(scope)?;
        scope.set_slot(Modules::default());
        scope.set_host_import_module_dynamically_callback(import_dynamically);

        let runtime = compile(scope, "runtime.js", RUNTIME)?;
        evaluate(scope, runtime)?;
        let render = export(scope, runtime, "render")?;
        let run_timer = export(scope, runtime, "runTimer")?;
        let inspect = export(scope, runtime, "inspect")?;
        let inspect = v8::Global::new(scope, inspect);
        scope.set_slot(console::Inspect(inspect));
        let runtime = v8::Global::new(scope, runtime);
        modules(scope)?.0.insert(RUNTIME_SPECIFIER.to_owned(), runtime);

        let bundle = compile(scope, name, bundle)?;
        let evaluated = evaluate(scope, bundle)?;
        settle(scope, evaluated, run_timer)?;
        let render_page = export(scope, bundle, "default")?;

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

/// The modules that the bundle may import, by specifier, once they've been compiled, and the identity hashes of those
/// of Node's, which alone may import the runtime.
#[derive(Default)]
struct Modules(HashMap<String, v8::Global<v8::Module>>, HashSet<NonZeroI32>);

/// The modules, which `Script::load` gives the isolate before any of them is imported. Throws if it hasn't.
fn modules<'a>(scope: &'a mut v8::PinScope<'_, '_>) -> Option<&'a mut Modules> {
    if scope.get_slot::<Modules>().is_none() {
        return throw(scope, "the isolate has no modules to import");
    }

    scope.get_slot_mut()
}

/// A module that the bundle may import, by its specifier: the same one each time. Throws for any other, and for the
/// runtime, unless one of Node's modules imports it.
fn module<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    specifier: &str,
    from_node_module: bool,
) -> Option<v8::Local<'s, v8::Module>> {
    let name = specifier.strip_prefix("node:").unwrap_or(specifier);

    if let Some(module) = modules(scope)?.0.get(name)
        && (name != RUNTIME_SPECIFIER || from_node_module)
    {
        let module = module.clone();

        return Some(v8::Local::new(scope, module));
    }

    let Some((_, source)) = NODE_MODULES.iter().find(|(module, _)| *module == name) else {
        return throw(
            scope,
            &format!(
                "the SSR bundle imports `{specifier}`, but it has to be a single file that includes its packages. Of \
                 Node's modules, it can only import those of Inertia's SSR server, and `node:async_hooks`"
            ),
        );
    };

    let module = compile(scope, specifier, source)?;
    let global = v8::Global::new(scope, module);
    let modules = modules(scope)?;
    modules.0.insert(name.to_owned(), global);
    modules.1.insert(module.get_identity_hash());

    Some(module)
}

/// Resolve a module that the bundle imports.
fn resolve<'s>(
    context: v8::Local<'s, v8::Context>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
    importer: v8::Local<'s, v8::Module>,
) -> Option<v8::Local<'s, v8::Module>> {
    v8::callback_scope!(unsafe scope, context);

    let specifier = specifier.to_rust_string_lossy(scope);
    let from_node_module = modules(scope)?.1.contains(&importer.get_identity_hash());

    module(scope, &specifier, from_node_module)
}

/// Import a module with `import()`, which the bundle may do with the same modules as with `import`.
fn import_dynamically<'s>(
    scope: &mut v8::PinScope<'s, '_>,
    _options: v8::Local<'s, v8::Data>,
    _resource: v8::Local<'s, v8::Value>,
    specifier: v8::Local<'s, v8::String>,
    _attributes: v8::Local<'s, v8::FixedArray>,
) -> Option<v8::Local<'s, v8::Promise>> {
    let resolver = v8::PromiseResolver::new(scope)?;
    let promise = resolver.get_promise(scope);
    let specifier = specifier.to_rust_string_lossy(scope);

    v8::tc_scope!(let scope, scope);

    match namespace(scope, &specifier) {
        Some(namespace) => resolver.resolve(scope, namespace)?,
        None if scope.has_terminated() => return None,
        None => {
            let exception = scope.exception().unwrap_or_else(|| v8::undefined(scope).into());
            resolver.reject(scope, exception)?
        }
    };

    Some(promise)
}

/// A module's namespace, once it has been run.
fn namespace<'s>(scope: &mut v8::PinScope<'s, '_>, specifier: &str) -> Option<v8::Local<'s, v8::Value>> {
    let module = module(scope, specifier, false)?;

    if module.get_status() == v8::ModuleStatus::Uninstantiated {
        module.instantiate_module(scope, resolve)?;
    }

    // These modules don't wait for anything, so they're done once they've been evaluated...
    if module.get_status() == v8::ModuleStatus::Instantiated {
        module.evaluate(scope)?;
    }

    if module.get_status() == v8::ModuleStatus::Errored {
        let exception = module.get_exception();
        scope.throw_exception(exception);

        return None;
    }

    Some(module.get_module_namespace())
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
