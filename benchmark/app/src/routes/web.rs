use laravel::prelude::*;

use crate::http::handlers::{blog, dashboard, products, reports, settings};

pub fn routes(route: &mut Router) {
    route.get("/", dashboard::show);
    route.get("/products", products::index);
    route.get("/products/{id}", products::show);
    route.get("/blog/{slug}", blog::show);
    route.get("/reports/sales", reports::sales);
    route.get("/settings/profile", settings::profile);

    route.fallback(async || laravel::abort(404));
}
