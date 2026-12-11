//! Pages of Inertia's adapters, in the SSR bundles that `pnpm run build:adapters` builds.

mod common;

use std::path::Path;

use laravel::testing::prelude::*;

#[laravel::test]
async fn pages_render_with_react() {
    assert_renders("react").await;
}

#[laravel::test]
async fn pages_render_with_svelte() {
    assert_renders("svelte").await;
}

#[laravel::test]
async fn pages_render_with_svelte_in_async_mode() {
    let html = render("svelte-async").await;

    for rendered in [
        r#"<meta name="description" content="The dashboard of Taylor""#,
        "<h1>Hello, Taylor</h1>",
    ] {
        assert!(html.contains(rendered), "{rendered} isn't in {html}");
    }
}

#[laravel::test]
async fn pages_render_with_vue() {
    assert_renders("vue").await;
}

async fn assert_renders(adapter: &str) {
    let html = render(adapter).await;

    for rendered in [
        r#"<meta name="description" content="The dashboard of Taylor""#,
        "<h1>Hello, Taylor</h1>",
        r#"<a href="/search?page=1"#,
        r#"<form action="/profile" method="post">"#,
        "Loading",
        "Scroll",
    ] {
        assert!(html.contains(rendered), "{rendered} isn't in {html}");
    }
}

/// The dashboard, rendered with an adapter's bundle.
async fn render(adapter: &str) -> String {
    let adapters = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/adapters");
    let bundle = format!("dist/{adapter}/app.js");

    assert!(
        adapters.join(&bundle).exists(),
        "{bundle} is missing, build it with `pnpm run build:adapters`"
    );

    let app = common::configure(&adapters)
        .with_env("INERTIA_SSR_BUNDLE", bundle)
        .create();

    app.get("/Dashboard").await.assert_ok().text()
}
