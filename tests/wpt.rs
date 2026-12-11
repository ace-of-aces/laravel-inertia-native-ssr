//! The web-platform-tests in `tests/wpt`, of the web APIs that the runtime provides. Each test file runs as a page of
//! its own, in an isolate of its own, with WPT's `testharness.js`. The subtests that are expected to fail are listed in
//! `tests/wpt/expectations.json`, with why. Any other that fails fails this test, and so does any listed one that
//! passes, so that the list stays true.
//!
//! Run only some of the files with `WPT_FILTER=encoding/ cargo test --test wpt`. `WPT_UPDATE=1` writes the subtests
//! that fail to the expectations instead, with their messages for reasons, to edit from there.

mod common;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use laravel::testing::prelude::*;
use serde::Deserialize;
use serde_json::Value;

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/wpt");

#[derive(Debug, Deserialize)]
struct Outcome {
    harness: Subtest,
    tests: Vec<Subtest>,
}

#[derive(Debug, Clone, Deserialize)]
struct Subtest {
    name: Option<String>,
    status: u8,
    message: Option<String>,
}

/// The statuses of `testharness.js`'s tests, and of its harness.
const PASS: u8 = 0;

/// What the harness is called among a file's subtests, in the expectations.
const HARNESS: &str = "(harness)";

#[laravel::test]
async fn web_platform_tests_pass() {
    let expectations: BTreeMap<String, Value> =
        serde_json::from_str(&fs::read_to_string(Path::new(ROOT).join("expectations.json")).unwrap()).unwrap();
    let filter = std::env::var("WPT_FILTER").unwrap_or_default();
    let update = std::env::var("WPT_UPDATE").is_ok_and(|update| update == "1");
    let mut updated = expectations.clone();
    let mut problems = Vec::new();
    let mut passed = 0;

    for file in test_files(Path::new(ROOT)) {
        let path = file.strip_prefix(ROOT).unwrap().to_string_lossy().replace('\\', "/");

        if !path.contains(&filter) {
            continue;
        }

        let expected = expectations.get(&path);

        // A file that can't run at all, such as one that needs streams, unless it's to see whether it does now...
        if let Some(Value::String(_)) = expected
            && !update
        {
            continue;
        }

        let expected_failures: BTreeMap<String, Value> = expected
            .and_then(|expected| serde_json::from_value(expected.clone()).ok())
            .unwrap_or_default();

        let outcome = match run(&path).await {
            Ok(outcome) => outcome,
            Err(error) => {
                updated.insert(path.clone(), Value::String(format!("Doesn't run: {error}")));
                problems.push(format!("{path}: didn't run: {error}"));
                continue;
            }
        };

        // The harness itself fails, such as when a test's cleanup throws, as a subtest of its own...
        let mut outcome = outcome;
        outcome.harness.name = Some(HARNESS.to_owned());
        outcome.tests.push(outcome.harness);

        let failures: BTreeMap<String, Value> = outcome
            .tests
            .iter()
            .filter(|test| test.status != PASS)
            .map(|test| {
                let message = test.message.clone().unwrap_or_default();
                (
                    test.name.clone().unwrap_or_default(),
                    Value::String(message.lines().next().unwrap_or("").to_owned()),
                )
            })
            .collect();

        if failures.is_empty() {
            updated.remove(&path);
        } else {
            // Keeps the reasons that were written down by hand...
            let failures = failures
                .into_iter()
                .map(|(name, message)| match expected_failures.get(&name) {
                    Some(reason) => (name, reason.clone()),
                    None => (name, message),
                })
                .collect();
            updated.insert(path.clone(), Value::Object(failures));
        }

        for test in &outcome.tests {
            let name = test.name.clone().unwrap_or_default();
            let failed = test.status != PASS;

            match (failed, expected_failures.contains_key(&name)) {
                (false, false) => passed += 1,
                (true, true) => {}
                (true, false) => problems.push(format!(
                    "{path}: \"{name}\" failed: {}",
                    test.message.clone().unwrap_or_default()
                )),
                (false, true) => problems.push(format!(
                    "{path}: \"{name}\" passes now, so take it out of expectations.json"
                )),
            }
        }

        for name in expected_failures.keys() {
            if !outcome.tests.iter().any(|test| test.name.as_deref() == Some(name)) {
                problems.push(format!("{path}: \"{name}\" is in expectations.json, but didn't run"));
            }
        }
    }

    if update {
        let json = serde_json::to_string_pretty(&updated).unwrap();
        fs::write(Path::new(ROOT).join("expectations.json"), format!("{json}\n")).unwrap();

        return;
    }

    assert!(
        problems.is_empty(),
        "{} problem(s), {passed} subtests passed:\n{}",
        problems.len(),
        problems.join("\n")
    );
    assert!(passed > 0, "no subtests ran");
}

/// Run a test file, with the scripts it includes.
async fn run(path: &str) -> Result<Outcome, String> {
    let source = fs::read_to_string(Path::new(ROOT).join(path)).unwrap();
    let mut scripts = String::new();

    for script in included_scripts(path, &source) {
        let script = fs::read_to_string(Path::new(ROOT).join(&script))
            .map_err(|error| format!("{script} is missing ({error}), vendor it with `node tests/wpt/vendor.js`"))?;
        scripts.push_str(&script);
        scripts.push('\n');
    }

    let harness = fs::read_to_string(Path::new(ROOT).join("resources/testharness.js")).unwrap();

    // The tests are classic scripts, which aren't strict as a module is, so they run in an indirect `eval()`. They run
    // when the page renders, rather than when the bundle loads, as rendering clears the timers that loading left. They
    // have a `location`, as they would in a browser, for their relative URLs. The runtime has no WebAssembly, whose
    // shared memory `common/sab.js` takes the constructor of `SharedArrayBuffer` from, so it's given one...
    let script = format!(
        r#"{harness}
add_completion_callback((tests, harness) => globalThis.wptDone({{
    body: JSON.stringify({{
        harness: {{ status: harness.status, message: harness.message }},
        tests: tests.map(({{ name, status, message }}) => ({{ name, status, message }})),
    }}),
}}));
{scripts}
{source}
"#
    );
    let bundle = format!(
        r#"export default () => new Promise((resolve) => {{
    globalThis.location = new URL('http://web-platform.test:8000/{path}');
    globalThis.wptDone = resolve;
    globalThis.WebAssembly = {{ Memory: class {{ buffer = new SharedArrayBuffer(0); }} }};
    (0, eval)({});
}});
"#,
        serde_json::to_string(&script).unwrap()
    );

    let directory = tempfile::tempdir().unwrap();
    let file = directory.path().join("bootstrap/ssr/app.js");
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, bundle).unwrap();

    let app = common::configure(directory.path())
        .with_envs([("INERTIA_SSR_TIMEOUT", "60"), ("INERTIA_SSR_HEAP_LIMIT", "1024")])
        .create();

    common::REPORTED.lock().unwrap().clear();
    let html = app.get("/Wpt").await.text();
    let body = html
        .split_once("<body>")
        .and_then(|(_, body)| body.strip_suffix("</body>"))
        .unwrap_or(&html);

    serde_json::from_str(body).map_err(|_| {
        let reported = common::REPORTED.lock().unwrap().join("\n");

        reported.lines().take(3).collect::<Vec<_>>().join(" | ")
    })
}

/// The scripts that a test includes with `// META: script=`, relative to `tests/wpt`.
fn included_scripts(path: &str, source: &str) -> Vec<String> {
    let directory = Path::new(path).parent().unwrap_or(Path::new(""));

    source
        .lines()
        .filter_map(|line| line.strip_prefix("// META: script="))
        .map(|script| match script.strip_prefix('/') {
            Some(absolute) => absolute.to_owned(),
            None => normalize(&directory.join(script)),
        })
        .collect()
}

fn normalize(path: &Path) -> String {
    let mut parts: Vec<&str> = Vec::new();

    for part in path.to_str().unwrap().split('/') {
        match part {
            "." | "" => {}
            ".." => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }

    parts.join("/")
}

fn test_files(directory: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();

    for entry in fs::read_dir(directory).unwrap() {
        let path = entry.unwrap().path();

        if path.is_dir() {
            files.extend(test_files(&path));
        } else if path.to_string_lossy().ends_with(".any.js") {
            files.push(path);
        }
    }

    files.sort();
    files
}
