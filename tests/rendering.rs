//! Pages that the bundle in `tests/bundle.js` renders.

mod common;

use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::time::{Duration, Instant};
use std::{fs, thread};

use futures_util::future::join_all;
use laravel::testing::prelude::*;
use tempfile::TempDir;

const BUNDLE: &str = include_str!("bundle.js");

/// A directory for an application, with an SSR bundle.
fn with_bundle(bundle: &str) -> TempDir {
    let directory = tempfile::tempdir().unwrap();
    write(directory.path(), "bootstrap/ssr/app.js", bundle);

    directory
}

fn write(directory: &Path, file: &str, content: &str) {
    let file = directory.join(file);

    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, content).unwrap();
}

async fn get(app: &Application, url: &str) -> String {
    app.get(url).await.assert_ok().text()
}

fn assert_rendered(html: &str, body: &str) {
    assert!(html.ends_with(&format!("<body>{body}</body>")), "{html}");
}

fn assert_rendered_in_browser(html: &str) {
    assert!(html.ends_with(r#"<div id="app"></div></body>"#), "{html}");
}

fn reported() -> Vec<String> {
    common::REPORTED.lock().unwrap().clone()
}

fn assert_reported(text: &str) {
    let reported = reported();

    assert!(
        reported.iter().any(|error| error.contains(text)),
        "{text} isn't in {reported:#?}"
    );
}

#[laravel::test]
async fn pages_render_on_the_server() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    let html = get(&app, "/Dashboard").await;

    assert_rendered(&html, "Hello, Taylor");
    assert!(html.contains(r#"<meta name="rendered">"#), "{html}");
}

#[laravel::test]
async fn pages_render_in_the_browser_when_ssr_is_off() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_env("INERTIA_SSR", "false")
        .create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);
}

#[laravel::test]
async fn the_bundle_may_leave_a_page_to_the_browser() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/Missing").await);
}

#[laravel::test]
async fn pages_dont_need_a_head() {
    let directory = with_bundle("export default () => ({ body: 'Hello' });");
    let app = common::configure(directory.path()).create();

    assert_rendered(&get(&app, "/Dashboard").await, "Hello");
}

#[laravel::test]
async fn pages_need_a_body() {
    let directory = with_bundle("export default () => ({ head: ['<title>Hello</title>'] });");
    let app = common::configure(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_reported("the SSR bundle rendered something other than a page: its `body` isn't a string");
}

#[laravel::test]
async fn pages_may_use_web_apis() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered(
        &get(&app, "/Web").await,
        "https://example.com/search?q=caf%C3%A9&page=2#results | café | value | 195 169 37 240 159 153 130 | 1.234,5 | \
         bigint | 18446744073709551615",
    );
    assert_rendered(&get(&app, "/Message").await, "Delivered");
    assert_rendered(
        &get(&app, "/Requests").await,
        "POST | multipart/form-data | Ada | hi.txt: Hi | 201 | application/json | true | €",
    );
    assert_rendered(&get(&app, "/Crypto").await, "ba7816bf | 16 | true | mark | 1 | true");
    assert_rendered(&get(&app, "/Crypto").await, "ba7816bf | 16 | true | mark | 1 | true");
}

#[laravel::test]
async fn pages_dont_format_what_the_log_leaves_out() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered(&get(&app, "/Unlogged").await, "0");
}

#[laravel::test]
async fn pages_keep_async_local_storage_across_awaits_but_not_renders() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    let rendered = "undefined a b b a undefined undefined c refused";

    assert_rendered(&get(&app, "/Stores").await, rendered);
    assert_rendered(&get(&app, "/Stores").await, rendered);
}

#[laravel::test]
async fn pages_format_with_locales_as_v8_does() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    // What V8's own methods return, including their errors...
    let rendered = "1.234,50\u{a0}€ | 12,345,679T | 25% | 0.25 | 15/01/2026, 13:45:30 | 15/01/2026, 13 | \
                    2026, 13:45:30 | Thursday | 15.1.2026 | Invalid Date | 1 | 1 | TypeError: Invalid option : timeStyle | \
                    RangeError: Value never out of range for Date.prototype.toLocaleString options property month | \
                    RangeError: Value nope out of range for String.prototype.localeCompare options property sensitivity | \
                    TypeError: Number.prototype.toLocaleString requires that 'this' be a Number";

    // The second time, with the formatters that the first kept...
    assert_rendered(&get(&app, "/LocaleMethods").await, rendered);
    assert_rendered(&get(&app, "/LocaleMethods").await, rendered);
}

#[laravel::test]
async fn pages_cant_change_how_locale_methods_format() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered(
        &get(&app, "/LocalePatched").await,
        "$1,234.50 Jan 15 1 | $1,234.50 Jan 15 1 | 100\u{a0}%",
    );
}

#[laravel::test]
async fn pages_get_intl_formatters_of_their_own() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    let rendered = " | false | 1.234,6 | 1,234.5";

    assert_rendered(&get(&app, "/Intl").await, rendered);
    assert_rendered(&get(&app, "/Intl").await, rendered);
}

#[laravel::test]
async fn pages_dont_wait_for_timers() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();
    let start = Instant::now();

    assert_rendered(&get(&app, "/Delayed").await, "at once, a second, a minute");
    assert!(start.elapsed() < Duration::from_secs(5));
}

#[laravel::test]
async fn pages_dont_run_the_timers_of_others() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/ThrowingLater").await);
    assert_rendered(&get(&app, "/Delayed").await, "at once, a second, a minute");
}

#[laravel::test]
async fn pages_that_fail_render_in_the_browser() {
    assert_fails("Throwing", "Error: It broke.\n    at Object.Throwing (", &[]).await;
    assert_fails("Waiting", "Error: the page waits for something that can't happen", &[]).await;
}

#[laravel::test]
async fn what_pages_throw_is_described_only_so_far() {
    assert_fails("ThrowingProps", "{ props: { errors: {}, head: [", &[]).await;
    assert_reported("deeply: { nested: { object: [Object] } }");
    assert_reported("... 50 more items");

    assert_fails("ThrowingAtLength", "Error: éé", &[]).await;
    assert_reported("éé... ");
    assert_reported(" more bytes");
}

#[laravel::test]
async fn pages_that_fetch_fail_with_a_hint() {
    assert_fails("Fetching", "ReferenceError: fetch is not defined\n    at ", &[]).await;
    assert_reported(
        "`fetch` isn't available: Pages can't make requests while they render on the server. Pass the data as props \
         from the controller, or request it once the page is in the browser, such as in an effect or `onMounted()`.",
    );
}

#[laravel::test]
async fn pages_that_take_too_long_render_in_the_browser() {
    for component in ["Endless", "EndlessTimers"] {
        assert_fails(
            component,
            "the page took longer to render than `INERTIA_SSR_TIMEOUT`",
            &[("INERTIA_SSR_TIMEOUT", "2")],
        )
        .await;
    }
}

#[laravel::test]
async fn pages_that_need_too_much_memory_render_in_the_browser() {
    for component in ["Hungry", "Greedy", "Hoarding"] {
        assert_fails(
            component,
            "the page needed more memory to render than `INERTIA_SSR_HEAP_LIMIT`",
            // It takes a slow machine a while to use that much...
            &[("INERTIA_SSR_HEAP_LIMIT", "32"), ("INERTIA_SSR_TIMEOUT", "60")],
        )
        .await;
    }
}

#[laravel::test]
async fn buffers_may_take_as_much_memory_as_the_heap() {
    let env = [("INERTIA_SSR_HEAP_LIMIT", "32"), ("INERTIA_SSR_TIMEOUT", "60")];

    assert_fails("Encoding", "RangeError: Array buffer allocation failed", &env).await;
    assert_reported("would need more memory than `INERTIA_SSR_HEAP_LIMIT` allows them");
    assert_fails("Resizable", "RangeError: Invalid array buffer max length", &env).await;

    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).with_envs(env).create();

    assert_rendered(&get(&app, "/Churning").await, "2304 MB");
}

#[laravel::test]
async fn pages_cant_use_webassembly() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered(&get(&app, "/WebAssembly").await, "undefined");
}

async fn assert_fails(component: &str, error: &str, env: &[(&str, &str)]) {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_envs(env.iter().copied())
        .create();

    assert_rendered_in_browser(&get(&app, &format!("/{component}")).await);
    assert_reported(&format!(
        "the page `{component}` couldn't be rendered on the server: {error}"
    ));

    // The next page is none the worse for it...
    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");
}

#[laravel::test]
async fn pages_of_visitors_who_left_dont_hold_up_others_for_long() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_env("INERTIA_SSR_TIMEOUT", "2")
        .create();

    assert!(
        tokio::time::timeout(Duration::from_secs(1), app.get("/Endless"))
            .await
            .is_err()
    );

    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");
}

#[laravel::test]
async fn pages_that_waited_for_a_worker_may_take_as_long_as_others() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_env("INERTIA_SSR_TIMEOUT", "2")
        .create();

    assert_rendered(&get(&app, "/Visits").await, "1");

    let (first, second) = tokio::join!(get(&app, "/Slow"), get(&app, "/Slow"));

    assert_rendered(&first, "Finally");
    assert_rendered_in_browser(&second);

    // The second one's visitor had enough of waiting, but the worker finished it, and kept its isolate...
    assert_rendered(&get(&app, "/Visits").await, "2");
}

#[laravel::test]
async fn pages_render_in_the_browser_when_too_many_wait() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    // Loads the bundle...
    get(&app, "/Dashboard").await;

    let pages = join_all((0..20).map(|_| get(&app, "/Crowded"))).await;
    let rendered = pages.iter().filter(|html| html.contains("<body>Crowded")).count();

    assert!((16..20).contains(&rendered), "{rendered} pages were rendered");
    assert_reported("the page `Crowded` couldn't be rendered on the server: too many pages wait to be rendered");
}

#[laravel::test]
async fn a_bundle_may_take_longer_to_load_than_a_page_to_render() {
    let directory = with_bundle(&format!(
        "for (const start = Date.now(); Date.now() - start < 1500; ) {{}}\n{BUNDLE}"
    ));
    let app = common::configure(directory.path())
        .with_env("INERTIA_SSR_TIMEOUT", "1")
        .create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);
    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");
}

#[laravel::test]
async fn workers_render_pages_at_the_same_time() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_envs([("INERTIA_SSR_TIMEOUT", "3"), ("INERTIA_SSR_WORKERS", "2")])
        .create();

    let endless = async {
        get(&app, "/Endless").await;

        "endless"
    };
    let fine = async {
        assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");

        "fine"
    };

    assert_eq!(
        tokio::select! { first = endless => first, first = fine => first },
        "fine"
    );
}

#[laravel::test]
async fn the_bundle_is_loaded_again_when_it_changes_in_debug_mode() {
    let directory = tempfile::tempdir().unwrap();
    let app = common::configure(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);
    assert_reported("can't read the SSR bundle");

    write(directory.path(), "bootstrap/ssr/app.js", BUNDLE);
    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");

    write(
        directory.path(),
        "bootstrap/ssr/app.js",
        &BUNDLE.replace("Hello, ", "Goodbye, "),
    );
    assert_rendered(&get(&app, "/Dashboard").await, "Goodbye, Taylor");
}

#[laravel::test]
async fn the_bundle_is_loaded_once_outside_debug_mode() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_env("APP_DEBUG", "false")
        .create();

    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");

    write(directory.path(), "bootstrap/ssr/app.js", "broken");
    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");
}

#[laravel::test]
async fn a_bundle_that_fails_to_load_isnt_tried_for_every_page() {
    let directory = with_bundle("throw new Error('Broken once.');");
    let app = common::configure(directory.path()).create();

    for _ in 0..3 {
        assert_rendered_in_browser(&get(&app, "/Dashboard").await);
    }

    let count = reported().iter().filter(|error| error.contains("Broken once.")).count();

    assert_eq!(count, 1);
}

#[laravel::test]
async fn a_bundle_that_takes_too_long_to_load_is_given_up() {
    let directory = with_bundle("for (;;) {}");
    let app = common::configure(directory.path())
        .with_env("INERTIA_SSR_TIMEOUT", "1")
        .create();
    let start = Instant::now();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    write(directory.path(), "bootstrap/ssr/app.js", BUNDLE);

    while !get(&app, "/Dashboard").await.contains("Hello, Taylor") {
        assert!(start.elapsed() < Duration::from_secs(30));
    }

    assert_reported("the SSR bundle took too long to load");
}

#[laravel::test]
async fn a_bundle_has_to_include_its_packages() {
    let directory = with_bundle("import 'vue'; export default () => {};");
    let app = common::configure(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_reported("the SSR bundle imports `vue`");
}

#[laravel::test]
async fn a_bundle_has_to_export_a_function() {
    let directory = with_bundle("export default 'page';");
    let app = common::configure(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_reported("the SSR bundle's `default` export isn't a function");
}

#[laravel::test]
async fn the_provider_has_to_be_registered() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure_without_provider(directory.path()).create();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_reported("is `NativeSsrServiceProvider` registered");
}

#[laravel::test]
async fn vite_renders_pages_while_its_dev_server_runs() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    write(directory.path(), "public/hot", &dev_server());
    assert_rendered(&get(&app, "/Dashboard").await, "Rendered by Vite");

    fs::remove_file(directory.path().join("public/hot")).unwrap();
    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");
}

#[laravel::test]
async fn vite_doesnt_render_pages_outside_debug_mode() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_env("APP_DEBUG", "false")
        .create();

    // A dev server that would fail the test if it got the page...
    write(directory.path(), "public/hot", "http://127.0.0.1:1");
    assert_rendered(&get(&app, "/Dashboard").await, "Hello, Taylor");
}

/// Start a server that renders a page like Vite does, once, and return its URL.
fn dev_server() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());

    thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut request = [0; 1024];
        let length = stream.read(&mut request).unwrap();
        assert!(request[..length].starts_with(b"POST /__inertia_ssr "));

        let page = r#"{"head":[],"body":"Rendered by Vite"}"#;
        write!(
            stream,
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
            page.len()
        )
        .unwrap();
    });

    url
}
