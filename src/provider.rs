use laravel::config::{Config, Env};
use laravel::container::Registrar;
use laravel::foundation::ServiceProvider;

use crate::pool::Pool;

/// Registers the [configuration](crate::NativeSsrConfig) and the workers that [`NativeSsr`](crate::NativeSsr) renders
/// pages with. The workers start with the first page.
pub struct NativeSsrServiceProvider;

impl ServiceProvider for NativeSsrServiceProvider {
    fn config(&self, config: &mut Config, env: &Env) {
        config.discover(env!("CARGO_CRATE_NAME"), env);
    }

    fn register(&self, app: &mut Registrar) {
        app.singleton(async |app| Ok(Pool::start(app.config())?));
    }
}
