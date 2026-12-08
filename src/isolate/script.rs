use super::{Scope, console};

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

    /// Render a page object, from JSON to JSON.
    pub fn render(&self, scope: &mut Scope<'_, '_, '_, '_>, page: &str) -> Option<String> {
        let [render_page, render, run_timer] =
            [&self.render_page, &self.render, &self.run_timer].map(|function| v8::Local::new(scope, function));

        let page = v8::String::new(scope, page)?;
        let this = v8::undefined(scope).into();
        let promise = render.call(scope, this, &[render_page.into(), page.into()])?;
        let output = settle(scope, promise.cast(), run_timer)?;

        Some(output.to_rust_string_lossy(scope))
    }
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
