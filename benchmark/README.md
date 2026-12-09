# Benchmarks

These compare Inertia's own Node SSR server with this crate, on a Laravel Rust application with Inertia and React whose
pages do the kind of work real ones do.

- [`app/`](app) is the application: Laravel Rust 0.3, Inertia 3, React 19, Tailwind.
- [`harness/`](harness) runs the benchmarks and writes the reports.
- [`results/`](results) has a directory per run, with its `report.md` and the `raw.json` that it's made from.

## Latest results

[On an M1 MacBook Pro](results/2026-12-09-10-57-darwin-arm64/report.md), 3 rounds, with throughput varying by 1.3%
between rounds:

- **Latency**: native renders a page 1.04–1.24× faster than Node when the server is idle, 3.45 ms instead of 4.19 ms
  for the median page of the mix, as there's no HTTP round trip to Node.
- **Throughput**, one worker against one Node process: 1.08× on the mix, 1.15–1.18× on the heavier pages, with p99
  latencies about half of Node's. The catalog page is the exception, at 0.92×.
- **Throughput**, 4 against 4: 1.16–1.18× on most pages, but only 1.05× on the mix, which is within noise, and 0.84× on
  the light settings page.
- **CPU** per request is about 7% lower (4.01 ms against 4.31 ms, app and Node together).
- **Memory** at the end of a run is 35–40% of Node's (228 MB against 585 MB with one worker, 839 MB against 2.4 GB
  with four). Peaks are high for both, as V8 lets its heap grow under load before collecting it: with one worker,
  native's is higher than Node's (1.1 GB against 0.9 GB), with four, it's about half (3.5 GB against 6.6 GB).

## The application

Its pages are those of a small store's admin. Their props come from `app/src/data.rs`, made up but always the same, in
place of a database: queries would cost both renderers the same and only add noise. The components do what such pages
do, in JavaScript, on every render:

| Scenario   | Page                                       | What its components do                                                                           |
| ---------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `dashboard` | `/`                                        | KPIs over 180 days of data, moving averages, SVG line and bar charts, an orders table, sparklines |
| `catalog`  | `/products`                                | Searches, facets, sorts and paginates 240 products, with a price histogram                       |
| `product`  | `/products/7`                              | Markdown with `marked`, a stock matrix of variants, a rating distribution, 48 reviews             |
| `article`  | `/blog/rendering-pages-on-the-server`      | A long Markdown article with code highlighted by `highlight.js`, a table of contents, 72 nested comments |
| `report`   | `/reports/sales`                           | Pivots 720 sales lines by month and region into a heatmap, percentiles, a donut chart, rankings   |
| `settings` | `/settings/profile`                        | A light page: a form with `useForm`, and times in 24 time zones                                   |
| `mixed`    | all of the above, in turn                  |                                                                                                  |

All of them share a layout with a sidebar, icons from `lucide-react`, notifications, and dates and numbers formatted with
`Intl`. The pages are 20 to 190 KB of HTML.

## What's compared

The same binary runs every variant. Only how it renders pages differs, by environment variables:

| Variant     | How pages are rendered                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------ |
| `csr`       | They aren't: `INERTIA_SSR=false`. The ceiling, to see how much of a request SSR takes.                                   |
| `node`      | Laravel's default: its HTTP gateway, and Inertia's server, `node bootstrap/ssr-node/app.js`, built as the starter kit does. |
| `native`    | This crate, with `INERTIA_SSR_WORKERS=1`, from a bundle built with the plugin from the main README.                     |
| `node-x4`   | Inertia's server with its `cluster` option, forking 4 processes (`--parallel` sets how many).                            |
| `native-x4` | This crate, with `INERTIA_SSR_WORKERS=4`.                                                                                |

One Node process against one worker, and 4 against 4, as Node is single-threaded: each renders one page at a time.

## How it measures

For each variant, the harness starts the app (and the Node SSR server), then:

1. **Checks** every page: that it's a `200`, rendered on the server (or not, for `csr`), and keeps the HTML. The report
   says whether Node and native rendered the very same bytes.
2. **Warms up**: all pages, under load, for 5 s, so that both V8s have optimized the code.
3. **Measures** each scenario for 10 s with [`wrk`](https://github.com/wg/wrk), once with 1 connection (the latency of a
   request on an idle server) and once with 16 (throughput under load). The variants with 4 workers only run under load.
   [`wrk.lua`](harness/wrk.lua) checks **every** response for a marker that only server-rendered pages have, so a
   renderer that falls back to client-side rendering, which is much cheaper, can't look faster than it is. 16 connections
   also stay below the native queue's limit (16 pages waiting per worker), past which it would fall back.
4. Measures the **CPU time** of the app and of the Node server (with its cluster workers), per request, and their
   **memory**: the physical footprint on macOS, as RSS there counts memory that's been freed but not taken back yet, and
   the RSS on Linux.

The variants take turns, in another order each round, so that none always runs first or last. With 3 rounds, the
report gives the median of each number, the range across rounds, and how much throughput varied between them. A
difference marked `~` is within that range, and may be noise.

## Running them

You need Rust, Node 24, pnpm and `wrk` (`brew install wrk`, or `apt install wrk`).

```shell
# Build the app, its client assets and its three SSR bundles, then run everything: about 35 minutes.
node benchmark/harness/bench.mjs --build

# A quick look, not for conclusions: 1 round of 3 s runs, about 4 minutes.
node benchmark/harness/bench.mjs --quick
```

| Option          | Default        | Description                                               |
| --------------- | -------------- | --------------------------------------------------------- |
| `--build`       |                | Install and build everything first.                       |
| `--quick`       |                | 1 round of 3 s runs.                                      |
| `--rounds`      | `3`            | How many times to run every variant.                      |
| `--duration`    | `10`           | Seconds per run.                                          |
| `--warmup`      | `5`            | Seconds of load before measuring a variant.               |
| `--cooldown`    | `5`            | Seconds of rest between variants.                         |
| `--concurrency` | `1,16`         | The numbers of connections to measure with.               |
| `--parallel`    | `4`            | How many workers the `node-x` and `native-x` variants get. |
| `--variants`    | all            | For example `node,native`.                                |
| `--scenarios`   | all            | For example `dashboard,mixed`.                            |
| `--out`         | `results/<…>`  | Where to put the results.                                 |

To make a report again, such as after changing `report.mjs`: `node benchmark/harness/report.mjs <run>/raw.json`.

### Keeping the noise down

On a laptop, other apps compete for the CPU, and macOS slows it down on battery or when it's hot. Plug it in, quit
what you can, and look at the report's "Noise and checks": it has the load average and power source during the run, and
how much the rounds differed. If throughput varies by more than about 5% between rounds, run it again.

Two things are particular to Apple silicon: it has performance and efficiency cores, and macOS decides which runs what,
so a thread can land on a slower core. Taking turns and taking medians evens that out. And `wrk` runs on the same machine
as the servers, so it takes some CPU from them, the same for every variant.

## Trying the app

```shell
cd benchmark/app
pnpm install && pnpm run build:all && cargo build --release
cp .env.example .env
./target/release/bench-app
```

Then open `http://127.0.0.1:8123`. With `BENCH_SSR=node` in `.env`, run `node bootstrap/ssr-node/app.js` next to it.
