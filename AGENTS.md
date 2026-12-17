# Project instructions

## Map

- `src/gateway.rs`: Inertia SSR gateway, the entry point from Laravel.
- `src/pool.rs`, `src/pool/worker.rs`: worker threads, queueing, recovering from panics.
- `src/isolate/engine.rs`: V8 setup, the heap limit and buffer accounting, housekeeping between renders.
- `src/isolate/*.rs`: the runtime's native parts. `script.rs` loads the bundle and resolves imports.
- `runtime/src/*.js` → `runtime/dist/runtime.js`: the runtime's JS parts. `renders.js` resets state between renders.
- `docs/runtime.md`: what the runtime supports.
- `tests/`: `rendering.rs`, `adapters.rs` (React, Vue, Svelte), `logging.rs`, `wpt.rs` (a vendored Web Platform Tests subset).
- `benchmark/`: a separate app with its own `Cargo.lock`, the harness, and the results.

## Workflow

- Before handing back, run the steps of `.github/workflows/ci.yml` on the locked Laravel Rust version. GitHub CI covers the other versions. Don't let a pipe (`| tail`) hide a failing exit code.
- Runtime changes must keep `docs/runtime.md` accurate.
- If `kache` is configured as the `rustc-wrapper`, leave it alone and don't force clean builds. Never run cargo inside the unpacked `v8` registry crate: its `rust-toolchain.toml` installs another toolchain.
- On macOS, linking prints a flood of `skipping debug map object` warnings from libv8. They're noise.
- If available, edit files with the file-editing tool rather than with shell or Python scripts. Heredocs mangle `\u` escapes.
- To read the sources and docs of `laravel-rust`, `inertia-laravel-rust` (the SSR gateway) and `v8`, use the cargo registry (`~/.cargo/registry/src/*/`). Don't guess their APIs.

## Code

- Native code that hands out `ArrayBuffer`s creates them with the helpers in `src/isolate/native.rs`, so the memory is counted against the heap limit.
- Comments are prose sentences that explain the why, never the how.
- A bug fix comes with a test that fails without it. Timing and memory tests must also pass on slow, saturated CI runners.
- The README is the crate's docs.rs page. Links to repo files need absolute GitHub URLs.

## Decided

Don't reopen these unless asked:

- Approach: in-process V8. Rejected: a Bun sidecar or Bun AOT, JSC, and Deno crates.
- Measured and rejected: `--single-threaded-gc`, `--max-lazy`, `--turbolev`, bytecode flags, the platform's thread count, a larger young generation, idle `low_memory_notification`, forced GC, and pointer compression.
- Deferred: the V8 sandbox, until the `v8` crate publishes a build with it and has an allocator that counts buffers inside it. Not measured yet.

## Benchmark

`benchmark/README.md` explains how to run it. For checks, run `--quick` or a narrow `--variants`/`--scenarios` subset; run the full suite only when asked. Call something a regression only after running the old and new binaries in turns. Don't change the benchmark app to make the results look better.

## Answers

Verify a claim against the source before making it. Back findings with numbers, and recommend one option. On open design decisions, recommend and wait for a go-ahead. Triage a reviewer's findings for false positives before reporting them.
