# Benchmark: Node SSR vs. native SSR

Run on MacBookPro17,1, Apple M1 (8 cores, 4 performance), 16 GB, macOS 27.2.1, from 2026-12-11 12:05 UTC to 12:36.

3 round(s); each run lasts 10 s after a 5 s warmup per variant. Variants take turns, in another order each round. The numbers are the medians across rounds; `~` marks a difference where the rounds' ranges overlap, which may be noise.

| Variant | What renders the pages |
| --- | --- |
| No SSR | INERTIA_SSR=false: the ceiling, what the app does without rendering pages on the server |
| Node | Laravel's default gateway and Inertia's SSR server, `node bootstrap/ssr-node/app.js` |
| Native | laravel-inertia-native-ssr with INERTIA_SSR_WORKERS=1 |
| Node ×4 | Inertia's SSR server with its `cluster` option, forking 4 processes |
| Native ×4 | laravel-inertia-native-ssr with INERTIA_SSR_WORKERS=4 |

## Latency of one request at a time (c=1)

How long a visitor waits for the page, when the server has nothing else to do.

| Page | Node p50 | Native p50 | Native faster by | Node p99 | Native p99 | No SSR p50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 3.15 ms | 2.11 ms | **1.49×** | 4.63 ms | 3.08 ms | 1.11 ms |
| catalog | 5.05 ms | 3.40 ms | **1.48×** | 8.57 ms | 4.66 ms | 1.50 ms |
| product | 4.04 ms | 2.54 ms | **1.59×** | 5.20 ms | 3.29 ms | 0.89 ms |
| article | 4.17 ms | 2.61 ms | **1.60×** | 5.65 ms | 4.38 ms | 0.57 ms |
| report | 6.75 ms | 5.19 ms | **1.30×** | 8.14 ms | 8.13 ms | 3.31 ms |
| settings | 1.65 ms | 0.52 ms | **3.16×** | 46.09 ms | 1.56 ms | 0.12 ms |
| mixed | 4.33 ms | 2.81 ms | **1.54×** | 9.36 ms | 6.43 ms | 1.14 ms |

## Throughput under load (c=16), one worker each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node req/s | Native req/s | Native / Node | Node p99 | Native p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 640 <sub>(635–652)</sub> | 1,092 <sub>(1,067–1,118)</sub> | **1.70×** | 46.65 ms | 17.72 ms | 4,116 |
| catalog | 336 <sub>(256–343)</sub> | 543 <sub>(527–550)</sub> | **1.62×** | 147.03 ms | 43.21 ms | 2,817 |
| product | 387 <sub>(330–389)</sub> | 660 <sub>(650–685)</sub> | **1.70×** | 85.58 ms | 28.94 ms | 5,235 |
| article | 314 <sub>(312–320)</sub> | 521 <sub>(507–558)</sub> | **1.66×** | 115.98 ms | 35.81 ms | 8,557 |
| report | 292 <sub>(264–333)</sub> | 526 <sub>(517–544)</sub> | **1.80×** | 132.71 ms | 36.73 ms | 1,235 |
| settings | 689 <sub>(598–772)</sub> | 3,489 <sub>(3,307–3,491)</sub> | **5.06×** | 93.61 ms | 7.89 ms | 32,831 |
| mixed | 390 <sub>(344–391)</sub> | 660 <sub>(526–688)</sub> | **1.69×** | 93.19 ms | 32.10 ms | 3,379 |

## Throughput under load (c=16), 4 workers each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node ×4 req/s | Native ×4 req/s | Native / Node | Node ×4 p99 | Native ×4 p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 1,238 <sub>(1,060–1,316)</sub> | 1,810 <sub>(1,540–1,886)</sub> | **1.46×** | 30.65 ms | 26.84 ms | 4,116 |
| catalog | 782 <sub>(707–814)</sub> | 1,112 <sub>(724–1,166)</sub> | **1.42×** ~ | 48.35 ms | 31.02 ms | 2,817 |
| product | 932 <sub>(892–981)</sub> | 1,454 <sub>(1,433–1,456)</sub> | **1.56×** | 44.50 ms | 25.05 ms | 5,235 |
| article | 881 <sub>(877–935)</sub> | 1,390 <sub>(1,327–1,402)</sub> | **1.58×** | 41.02 ms | 19.53 ms | 8,557 |
| report | 588 <sub>(518–624)</sub> | 801 <sub>(800–818)</sub> | **1.36×** | 72.08 ms | 51.47 ms | 1,235 |
| settings | 1,793 <sub>(1,400–1,922)</sub> | 7,460 <sub>(6,777–7,608)</sub> | **4.16×** | 331.05 ms | 6.71 ms | 32,831 |
| mixed | 878 <sub>(833–960)</sub> | 1,303 <sub>(1,174–1,340)</sub> | **1.48×** | 133.80 ms | 29.55 ms | 3,379 |

## CPU and memory (mixed, c=16)

CPU time of the app and the Node SSR server together, per request: what a server pays for each page, whatever its number of cores. Memory is their physical footprint at the end of the run, and its peak since they started (macOS's RSS counts memory that's been freed but not yet taken back, which inflates it under load).

| Variant | CPU per request | of it: app | of it: Node | Cores busy | Memory | of it: app | of it: Node | Peak memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| No SSR | 1.96 ms | 1.96 ms | 0.00 ms | 6.17 | 87 MB | 87 MB | 0 MB | 92 MB |
| Node | 4.49 ms | 1.70 ms | 2.79 ms | 1.69 | 422 MB | 117 MB | 312 MB | 1,042 MB |
| Native | 3.20 ms | 3.20 ms | 0.00 ms | 2.10 | 200 MB | 200 MB | 0 MB | 208 MB |
| Node ×4 | 6.73 ms | 3.02 ms | 3.77 ms | 6.08 | 2,521 MB | 140 MB | 2,381 MB | 4,698 MB |
| Native ×4 | 4.72 ms | 4.72 ms | 0.00 ms | 6.10 | 418 MB | 418 MB | 0 MB | 454 MB |

## Noise and checks

- Every response of every run was a `200`, and rendered on the server where it should be.
- Node and native rendered byte-identical HTML for every page.
- Throughput varied between rounds by 4.0% (coefficient of variation, median over all runs), at most 19.7% (native-x4/catalog/c=16). Below about 5%, differences of more than 10% are real.
- Load average (1 min) before and after each variant: 2.2 to 27.3.
- Power: AC Power.
- Thermal state: Note: No thermal warning level has been recorded; Note: No performance warning level has been recorded; Note: No CPU power status has been recorded.

## Environment

| | |
| --- | --- |
| Machine | MacBookPro17,1, Apple M1, 8 cores, 16 GB |
| OS | macOS 27.2.1 (darwin 27.2.0) |
| Node | v24.22.2 |
| Rust | rustc 1.99.1 (58cf8f9c3 2026-10-13) |
| Load generator | wrk 4.2.0 [kqueue] Copyright (C) 2012 Will Glozer |
| Inertia / React | 3.11.0 / 19.3.1 |
| Native SSR bundle | 1,622 KB |
| Commit | `fd39c17` |

## Pages

| Scenario | Path | What the components do | HTML |
| --- | --- | --- | ---: |
| dashboard | `/` | KPIs, SVG charts, orders table, sparklines | 93 KB |
| catalog | `/products` | 240 products: facets, sorting, pagination | 189 KB |
| product | `/products/7` | Markdown, variant matrix, 48 reviews | 176 KB |
| article | `/blog/rendering-pages-on-the-server` | Markdown with highlighted code, 72 nested comments | 172 KB |
| report | `/reports/sales` | 720 sales lines: pivot, percentiles, heatmap | 149 KB |
| settings | `/settings/profile` | A light form page | 21 KB |
| mixed | all of the above, in turn | | |
