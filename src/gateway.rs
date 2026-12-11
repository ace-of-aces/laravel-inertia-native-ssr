use inertia::ssr::{Gateway, HttpGateway, Rendered};
use inertia::{Page, Request};
use laravel::ErrorContext;

use crate::pool::Pool;

/// Renders pages on the server, inside the application, in the crate's own JavaScript runtime with V8 at its core.
///
/// While the Vite dev server runs, with `APP_DEBUG` on, Vite renders the pages instead. A page that fails to render is
/// reported and rendered in the browser. So is every page when `INERTIA_SSR` is off.
///
/// ```
/// use laravel::inertia;
/// use laravel_inertia_native_ssr::NativeSsr;
///
/// pub struct HandleInertiaRequests;
///
/// impl inertia::Middleware for HandleInertiaRequests {
///     fn configure(&self, config: inertia::Config) -> inertia::Config {
///         config.ssr(NativeSsr)
///     }
/// }
/// ```
#[derive(Debug, Clone, Copy)]
pub struct NativeSsr;

impl Gateway for NativeSsr {
    async fn dispatch(&self, page: &Page, request: &Request) -> Option<Rendered> {
        let config = laravel::config();

        if !config.inertia.ssr {
            return None;
        }

        // Only while developing: the file would otherwise send every page's props wherever it says, if it was deployed...
        let hot_file = config.app.public_path("hot");

        if config.app.debug && hot_file.exists() {
            return HttpGateway::new().hot_file(hot_file).dispatch(page, request).await;
        }

        render(page)
            .await
            .with_context(|| format!("the page `{}` couldn't be rendered on the server", page.component))
            .map_err(laravel::report)
            .ok()
            .flatten()
    }
}

async fn render(page: &Page) -> laravel::Result<Option<Rendered>> {
    let pool = laravel::resolve::<Pool>()
        .await
        .context("is `NativeSsrServiceProvider` registered in `src/app.rs`?")?;

    Ok(pool.render(serde_json::to_string(page)?).await?)
}
