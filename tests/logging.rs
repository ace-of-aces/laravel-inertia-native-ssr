//! What pages log, which is written by the logger that Laravel installs for the whole process.

mod common;

use std::fs;

use laravel::testing::prelude::*;
use serde_json::{Value, json};

#[laravel::test]
async fn the_console_writes_to_the_log_of_the_request() {
    let directory = tempfile::tempdir().unwrap();
    fs::create_dir_all(directory.path().join("bootstrap/ssr")).unwrap();
    fs::write(directory.path().join("bootstrap/ssr/app.js"), include_str!("bundle.js")).unwrap();

    let app = common::configure(directory.path())
        .with_envs([
            ("LOG_CHANNEL", "daily"),
            ("LOG_FORMAT", "json"),
            ("LOG_LEVEL", "laravel_inertia_native_ssr=info"),
        ])
        .create();
    let logger = app.init_logging().unwrap();

    app.get("/Console").await.assert_ok();

    // Writes what it hasn't yet...
    drop(logger);

    let file = fs::read_dir(directory.path().join("storage/logs"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap();
    let logs = fs::read_to_string(file.path()).unwrap();
    let lines: Vec<Value> = logs.lines().map(|line| serde_json::from_str(line).unwrap()).collect();

    // Inertia's SSR server doesn't run, so it doesn't say that it does...
    let [info, error] = &lines[..] else {
        panic!("{logs}");
    };

    assert_eq!(info["level"], "info");
    assert_eq!(info["message"], r#"Logged {"a":1} undefined"#);

    assert_eq!(error["level"], "error");
    assert!(
        error["message"]
            .as_str()
            .unwrap()
            .starts_with("TypeError: Reported\n    at")
    );

    for line in lines {
        assert_eq!(line["request"]["path"], "/Console");
        assert_eq!(line["context"], json!({ "tenant": "acme" }));
    }
}
