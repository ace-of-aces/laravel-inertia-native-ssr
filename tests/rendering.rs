//! Pages that the bundle in `tests/bundle.js` renders.

mod common;

use std::io::{self, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::sync::{Mutex, Once};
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

fn assert_logged(text: &str) {
    assert!(logs().contains(text), "{text} isn't in {}", logs());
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
async fn pages_may_use_web_apis() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();

    assert_rendered(
        &get(&app, "/Web").await,
        "https://example.com/search?q=caf%C3%A9&page=2#results | café | value | 195 169 37 240 159 153 130 | 1.234,5 | \
         bigint | 18446744073709551615",
    );
    assert_rendered(&get(&app, "/Message").await, "Delivered");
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
    for component in ["Hungry", "Greedy"] {
        assert_fails(
            component,
            "the page needed more memory to render than `INERTIA_SSR_HEAP_LIMIT`",
            // It takes a slow machine a while to use that much...
            &[("INERTIA_SSR_HEAP_LIMIT", "32"), ("INERTIA_SSR_TIMEOUT", "60")],
        )
        .await;
    }
}

async fn assert_fails(component: &str, error: &str, env: &[(&str, &str)]) {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path())
        .with_envs(env.iter().copied())
        .create();
    logs();

    assert_rendered_in_browser(&get(&app, &format!("/{component}")).await);
    assert_logged(&format!("component=\"{component}\" error={error}"));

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
    logs();

    // Loads the bundle...
    get(&app, "/Dashboard").await;

    let pages = join_all((0..20).map(|_| get(&app, "/Crowded"))).await;
    let rendered = pages.iter().filter(|html| html.contains("<body>Crowded")).count();

    assert!((16..20).contains(&rendered), "{rendered} pages were rendered");
    assert_logged("component=\"Crowded\" error=too many pages wait to be rendered");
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
async fn the_console_writes_to_the_log_of_the_request() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure(directory.path()).create();
    logs();

    assert_rendered(&get(&app, "/Console").await, "Done");

    let logs = logs();
    let logged = |level: &str, text: &str| {
        logs.lines()
            .any(|line| line.contains(level) && line.contains(r#"path="/Console""#) && line.ends_with(text))
    };

    assert!(logged("INFO", r#": Logged {"a":1} undefined"#), "{logs}");
    assert!(logged("ERROR", ": TypeError: Reported"), "{logs}");
    // Inertia's SSR server doesn't run, whatever it says...
    assert!(!logs.contains("SSR server"), "{logs}");
}

#[laravel::test]
async fn the_bundle_is_loaded_again_when_it_changes_in_debug_mode() {
    let directory = tempfile::tempdir().unwrap();
    let app = common::configure(directory.path()).create();
    logs();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);
    assert_logged("can't read the SSR bundle");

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
    logs();

    for _ in 0..3 {
        assert_rendered_in_browser(&get(&app, "/Dashboard").await);
    }

    assert_eq!(logs().matches("Broken once.").count(), 1);
}

#[laravel::test]
async fn a_bundle_that_takes_too_long_to_load_is_given_up() {
    let directory = with_bundle("for (;;) {}");
    let app = common::configure(directory.path())
        .with_env("INERTIA_SSR_TIMEOUT", "1")
        .create();
    let start = Instant::now();
    logs();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    write(directory.path(), "bootstrap/ssr/app.js", BUNDLE);

    while !get(&app, "/Dashboard").await.contains("Hello, Taylor") {
        assert!(start.elapsed() < Duration::from_secs(30));
    }

    assert_logged("the SSR bundle took too long to load");
}

#[laravel::test]
async fn a_bundle_has_to_include_its_packages() {
    let directory = with_bundle("import 'vue'; export default () => {};");
    let app = common::configure(directory.path()).create();
    logs();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_logged("the SSR bundle imports `vue`");
}

#[laravel::test]
async fn a_bundle_has_to_export_a_function() {
    let directory = with_bundle("export default 'page';");
    let app = common::configure(directory.path()).create();
    logs();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_logged("the SSR bundle's `default` export isn't a function");
}

#[laravel::test]
async fn the_provider_has_to_be_registered() {
    let directory = with_bundle(BUNDLE);
    let app = common::configure_without_provider(directory.path()).create();
    logs();

    assert_rendered_in_browser(&get(&app, "/Dashboard").await);

    assert_logged("is `NativeSsrServiceProvider` registered");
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

/// What the tests have logged since this was first called.
fn logs() -> String {
    static LOGS: Mutex<Vec<u8>> = Mutex::new(Vec::new());
    static SUBSCRIBER: Once = Once::new();

    struct Writer;

    impl Write for Writer {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            LOGS.lock().unwrap().write(bytes)
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    SUBSCRIBER.call_once(|| tracing_subscriber::fmt().with_ansi(false).with_writer(|| Writer).init());

    String::from_utf8(LOGS.lock().unwrap().clone()).unwrap()
}
