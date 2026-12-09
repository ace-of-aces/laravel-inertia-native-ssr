use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use laravel_inertia_native_ssr::NativeSsr;

use crate::config::Bench;
use crate::data;

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        Ok(props! {
            name => laravel::config().app.name.clone(),
            auth => props! { user => data::current_user() },
            navigation => data::navigation(),
            notifications => data::notifications(),
            now => data::NOW,
            status => request.session().ok().and_then(|session| session.get::<String>("status")),
        })
    }

    /// `BENCH_SSR=native` renders with this crate. Anything else keeps Laravel's default: Inertia's Node SSR server over
    /// HTTP, at `http://127.0.0.1:13714`. Either way, `INERTIA_SSR` decides whether pages render on the server at all.
    fn configure(&self, config: inertia::Config) -> inertia::Config {
        match laravel::config().section::<Bench>().ssr.as_deref() {
            Some("native") => config.ssr(NativeSsr),
            _ => config,
        }
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
