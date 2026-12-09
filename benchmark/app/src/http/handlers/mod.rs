//! Each page gets its props from `crate::data`, which stands in for the database.

pub mod dashboard {
    use laravel::inertia::{self, Page};

    pub async fn show() -> Page {
        inertia::render("Dashboard", crate::data::dashboard())
    }
}

pub mod products {
    use laravel::inertia::{self, Page, props};
    use laravel::prelude::*;

    #[laravel::query]
    pub struct Filters {
        #[default]
        q: String,
        category: Option<String>,
        #[default = String::from("featured")]
        sort: String,
        #[default = 1]
        #[validate(min_value(1))]
        page: u32,
    }

    pub async fn index(Query(filters): Query<Filters>) -> Page {
        inertia::render(
            "Products/Index",
            props! {
                products => crate::data::catalog(),
                filters => props! {
                    q => filters.q,
                    category => filters.category,
                    sort => filters.sort,
                    page => filters.page,
                },
            },
        )
    }

    pub async fn show(Params(id): Params<u64>) -> laravel::Result<Page> {
        let page = crate::data::product_page(id).ok_or_else(|| laravel::abort(404))?;

        Ok(inertia::render("Products/Show", page))
    }
}

pub mod blog {
    use laravel::inertia::{self, Page};
    use laravel::prelude::*;

    pub async fn show(Params(slug): Params<String>) -> Page {
        inertia::render("Blog/Show", crate::data::article(&slug))
    }
}

pub mod reports {
    use laravel::inertia::{self, Page};

    pub async fn sales() -> Page {
        inertia::render("Reports/Sales", crate::data::sales_report())
    }
}

pub mod settings {
    use laravel::inertia::{self, Page};

    pub async fn profile() -> Page {
        inertia::render("Settings/Profile", crate::data::profile_settings())
    }
}
