//! What pages log, which is written by the logger that Laravel installs for the whole process.

mod common;

use std::fs;

use laravel::testing::prelude::*;
use serde_json::{Value, json};

/// The lines that the log has after rendering pages of `tests/bundle.js`, by page. The logger is the whole process's, so
/// there's only one test.
async fn logs_of(components: &[&str]) -> (String, Vec<Vec<Value>>) {
    let directory = tempfile::tempdir().unwrap();
    fs::create_dir_all(directory.path().join("bootstrap/ssr")).unwrap();
    fs::write(directory.path().join("bootstrap/ssr/app.js"), include_str!("bundle.js")).unwrap();

    let app = common::configure(directory.path())
        .with_envs([
            ("LOG_CHANNEL", "daily"),
            ("LOG_FORMAT", "json"),
            ("LOG_LEVEL", "laravel_inertia_native_ssr=debug"),
        ])
        .create();
    let logger = app.init_logging().unwrap();

    for component in components {
        app.get(format!("/{component}")).await.assert_ok();
    }

    // Writes what it hasn't yet...
    drop(logger);

    let file = fs::read_dir(directory.path().join("storage/logs"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap();
    let logs = fs::read_to_string(file.path()).unwrap();
    let lines: Vec<Value> = logs.lines().map(|line| serde_json::from_str(line).unwrap()).collect();
    let by_page = components
        .iter()
        .map(|component| {
            let path = format!("/{component}");

            lines
                .iter()
                .filter(|line| line["request"]["path"] == path.as_str())
                .cloned()
                .collect()
        })
        .collect();

    (logs, by_page)
}

#[laravel::test]
async fn the_console_writes_to_the_log_of_the_request() {
    let (logs, pages) = logs_of(&["Console", "ConsoleMethods"]).await;
    let [lines, formatted] = &pages[..] else {
        unreachable!();
    };

    // Inertia's SSR server doesn't run, so it doesn't say that it does...
    let [info, error, warning] = &lines[..] else {
        panic!("{logs}");
    };

    assert_eq!(info["level"], "info");
    assert_eq!(info["message"], "Logged { a: 1 } undefined");

    assert_eq!(error["level"], "error");
    assert!(
        error["message"]
            .as_str()
            .unwrap()
            .starts_with("TypeError: Reported\n    at")
    );

    // Such as terminal escape sequences, for whoever reads the log in one...
    assert_eq!(warning["level"], "warning");
    assert_eq!(
        warning["message"],
        "\\u{1b}[2J\\u{1b}[31mRed\\u{1b}[0m\\u{d} and\n\tlines"
    );

    for line in lines {
        assert_eq!(line["context"], json!({ "tenant": "acme" }));
    }

    assert_formatted_like_node(&logs, formatted);
}

fn assert_formatted_like_node(logs: &str, lines: &[Value]) {
    let messages: Vec<(&str, &str)> = lines
        .iter()
        .map(|line| (line["level"].as_str().unwrap(), line["message"].as_str().unwrap()))
        .collect();

    let [
        info,
        group,
        map,
        first,
        second,
        assertion,
        null_prototype,
        table,
        timer,
        web,
        more_web,
        revoked,
    ] = &messages[..]
    else {
        panic!("{logs}");
    };

    assert_eq!(*info, ("info", "The cart has 3 items, { total: 9.5 }"));
    assert_eq!(*group, ("info", "Group"));
    assert_eq!(*map, ("warning", "  Map(1) { 'key' => [ 1, 'two' ] }"));
    assert_eq!(*first, ("info", "default: 1"));
    assert_eq!(*second, ("info", "default: 2"));
    assert_eq!(*assertion, ("warning", "Assertion failed: Math is broken"));
    assert_eq!(
        *null_prototype,
        (
            "debug",
            "[Object: null prototype] { nested: { deeper: { deepest: {} } } }"
        )
    );
    assert_eq!(table.0, "info");
    assert_eq!(
        table.1,
        "┌─────────┬───┬─────┐\n\
         │ (index) │ a │ b   │\n\
         ├─────────┼───┼─────┤\n\
         │ 0       │ 1 │ 'Y' │\n\
         │ 1       │ 2 │     │\n\
         └─────────┴───┴─────┘"
    );
    assert_eq!(timer.0, "info");
    assert!(
        timer.1.starts_with("render: ") && timer.1.ends_with("ms"),
        "{}",
        timer.1
    );
    assert_eq!(
        *web,
        ("info", "Headers { accept: 'text/html' } https://example.com/?q=1")
    );
    assert_eq!(
        *more_web,
        ("info", "Blob { size: 2, type: '' } AbortSignal { aborted: true }")
    );
    assert_eq!(
        *revoked,
        (
            "info",
            "[The console couldn't show this, as showing it threw: TypeError: Cannot perform 'get' on a \
             proxy that has been revoked]"
        )
    );
}
