use std::path::Path;
use std::sync::Mutex;

use laravel::foundation::ApplicationBuilder;
use laravel::inertia::{self, RootPage, props};
use laravel::testing::prelude::*;
use laravel::view::Html;
use laravel_inertia_native_ssr::{NativeSsr, NativeSsrServiceProvider};

/// The errors that the tests' applications have reported.
pub static REPORTED: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// An application that renders the page its URL names.
pub fn configure(base_path: &Path) -> ApplicationBuilder {
    configure_without_provider(base_path).with_providers(|providers| {
        providers.add(NativeSsrServiceProvider);
    })
}

pub fn configure_without_provider(base_path: &Path) -> ApplicationBuilder {
    Application::configure()
        .for_testing(base_path)
        .with_env("INERTIA_SSR", "true")
        .with_errors(|errors, _| {
            errors.report_all(|error| REPORTED.lock().unwrap().push(error.to_string()));
        })
        .with_routing(|routing, _| {
            routing.web(|route| {
                route.get("/{component}", show);
            });
        })
        .with_middleware(|middleware, _| {
            middleware.web(|web| {
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
}

async fn show(Params(component): Params<String>) -> inertia::Page {
    laravel::context::add("tenant", "acme");

    inertia::render(component, props! { name => "Taylor", id => u64::MAX }).preserve_big_integers(true)
}

struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    fn configure(&self, config: inertia::Config) -> inertia::Config {
        config.ssr(NativeSsr)
    }

    fn root_view(&self, page: &RootPage<'_>) -> laravel::Result<Html> {
        Ok(Html::raw(format!(
            "<head>{}</head><body>{}</body>",
            page.head(),
            page.body()
        )))
    }
}
