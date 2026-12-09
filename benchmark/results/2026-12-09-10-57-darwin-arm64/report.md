# Benchmark: Node SSR vs. native SSR

Run on MacBookPro17,1, Apple M1 (8 cores, 4 performance), 16 GB, macOS 27.2.1, from 2026-12-09 10:57 UTC to 11:28.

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
| dashboard | 3.03 ms | 2.56 ms | **1.18×** | 3.52 ms | 3.12 ms | 1.12 ms |
| catalog | 4.89 ms | 4.68 ms | **1.04×** | 5.53 ms | 5.92 ms | 1.49 ms |
| product | 3.99 ms | 3.25 ms | **1.23×** | 4.85 ms | 4.12 ms | 0.94 ms |
| article | 4.08 ms | 3.28 ms | **1.24×** | 4.61 ms | 4.24 ms | 0.57 ms |
| report | 6.62 ms | 5.71 ms | **1.16×** | 7.22 ms | 6.32 ms | 3.28 ms |
| settings | 1.63 ms | 1.39 ms | **1.17×** | 53.66 ms | 98.16 ms | 0.12 ms |
| mixed | 4.19 ms | 3.45 ms | **1.21×** | 7.33 ms | 6.87 ms | 1.14 ms |

## Throughput under load (c=16), one worker each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node req/s | Native req/s | Native / Node | Node p99 | Native p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 657 <sub>(654–660)</sub> | 717 <sub>(707–718)</sub> | **1.09×** | 44.32 ms | 35.28 ms | 4,305 |
| catalog | 353 <sub>(344–357)</sub> | 324 <sub>(324–327)</sub> | **0.92×** | 86.61 ms | 59.68 ms | 2,907 |
| product | 404 <sub>(391–409)</sub> | 468 <sub>(463–474)</sub> | **1.16×** | 75.69 ms | 40.38 ms | 5,387 |
| article | 332 <sub>(323–332)</sub> | 393 <sub>(390–399)</sub> | **1.18×** | 95.07 ms | 46.79 ms | 8,780 |
| report | 343 <sub>(343–344)</sub> | 393 <sub>(388–398)</sub> | **1.15×** | 83.40 ms | 43.76 ms | 1,321 |
| settings | 796 <sub>(793–797)</sub> | 845 <sub>(796–849)</sub> | **1.06×** ~ | 79.95 ms | 112.30 ms | 36,290 |
| mixed | 402 <sub>(397–407)</sub> | 435 <sub>(435–436)</sub> | **1.08×** | 80.33 ms | 53.92 ms | 3,622 |

## Throughput under load (c=16), 4 workers each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node ×4 req/s | Native ×4 req/s | Native / Node | Node ×4 p99 | Native ×4 p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 1,403 <sub>(1,366–1,416)</sub> | 1,622 <sub>(1,419–1,630)</sub> | **1.16×** | 27.71 ms | 19.34 ms | 4,305 |
| catalog | 877 <sub>(806–880)</sub> | 889 <sub>(825–890)</sub> | **1.01×** ~ | 40.15 ms | 28.25 ms | 2,907 |
| product | 1,059 <sub>(1,048–1,069)</sub> | 1,252 <sub>(1,205–1,291)</sub> | **1.18×** | 32.01 ms | 20.96 ms | 5,387 |
| article | 1,027 <sub>(957–1,029)</sub> | 1,196 <sub>(1,193–1,240)</sub> | **1.17×** | 33.84 ms | 19.09 ms | 8,780 |
| report | 662 <sub>(641–662)</sub> | 774 <sub>(710–775)</sub> | **1.17×** | 54.83 ms | 39.33 ms | 1,321 |
| settings | 2,050 <sub>(1,996–2,141)</sub> | 1,721 <sub>(1,444–1,805)</sub> | **0.84×** | 528.50 ms | 183.26 ms | 36,290 |
| mixed | 993 <sub>(978–995)</sub> | 1,044 <sub>(979–1,104)</sub> | **1.05×** ~ | 44.65 ms | 91.53 ms | 3,622 |

## CPU and memory (mixed, c=16)

CPU time of the app and the Node SSR server together, per request: what a server pays for each page, whatever its number of cores. Memory is their physical footprint at the end of the run, and its peak since they started (macOS's RSS counts memory that's been freed but not yet taken back, which inflates it under load).

| Variant | CPU per request | of it: app | of it: Node | Cores busy | Memory | of it: app | of it: Node | Peak memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| No SSR | 1.97 ms | 1.97 ms | 0.00 ms | 7.13 | 88 MB | 88 MB | 0 MB | 102 MB |
| Node | 4.31 ms | 1.66 ms | 2.64 ms | 1.73 | 585 MB | 122 MB | 464 MB | 922 MB |
| Native | 4.01 ms | 4.01 ms | 0.00 ms | 1.75 | 228 MB | 228 MB | 0 MB | 1,112 MB |
| Node ×4 | 6.79 ms | 3.18 ms | 3.61 ms | 6.65 | 2,379 MB | 148 MB | 2,226 MB | 6,635 MB |
| Native ×4 | 6.34 ms | 6.34 ms | 0.00 ms | 6.58 | 839 MB | 839 MB | 0 MB | 3,520 MB |

## Noise and checks

- Every response of every run was a `200`, and rendered on the server where it should be.
- Node and native rendered byte-identical HTML for every page.
- Throughput varied between rounds by 1.3% (coefficient of variation, median over all runs), at most 9.3% (native-x4/settings/c=16). Below about 5%, differences of more than 10% are real.
- Load average (1 min) before and after each variant: 3.0 to 19.8.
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
| Commit | `3b3436e` (with uncommitted changes) |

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
