# Benchmark: Node SSR vs. native SSR

Run on MacBookPro17,1, Apple M1 (8 cores, 4 performance), 16 GB, macOS 27.2.1, from 2026-12-17 14:50 UTC to 15:21.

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
| dashboard | 3.17 ms | 2.06 ms | **1.54×** | 3.61 ms | 2.57 ms | 1.10 ms |
| catalog | 5.14 ms | 3.26 ms | **1.58×** | 5.72 ms | 4.03 ms | 1.44 ms |
| product | 4.03 ms | 2.54 ms | **1.59×** | 4.47 ms | 4.33 ms | 0.91 ms |
| article | 4.17 ms | 2.51 ms | **1.66×** | 4.79 ms | 3.29 ms | 0.58 ms |
| report | 6.58 ms | 4.95 ms | **1.33×** | 7.19 ms | 5.67 ms | 3.17 ms |
| settings | 0.78 ms | 0.48 ms | **1.62×** | 1.06 ms | 0.59 ms | 0.11 ms |
| mixed | 4.23 ms | 2.82 ms | **1.50×** | 6.95 ms | 5.82 ms | 1.12 ms |

## Throughput under load (c=16), one worker each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node req/s | Native req/s | Native / Node | Node p99 | Native p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 651 <sub>(648–658)</sub> | 1,077 <sub>(1,075–1,144)</sub> | **1.66×** | 44.19 ms | 20.26 ms | 4,649 |
| catalog | 349 <sub>(340–356)</sub> | 565 <sub>(543–571)</sub> | **1.62×** | 87.46 ms | 35.07 ms | 3,246 |
| product | 399 <sub>(387–399)</sub> | 681 <sub>(650–687)</sub> | **1.71×** | 77.58 ms | 26.11 ms | 5,801 |
| article | 322 <sub>(316–325)</sub> | 516 <sub>(514–525)</sub> | **1.60×** | 97.91 ms | 71.50 ms | 9,018 |
| report | 342 <sub>(340–342)</sub> | 541 <sub>(534–547)</sub> | **1.58×** | 83.65 ms | 31.82 ms | 1,329 |
| settings | 2,269 <sub>(2,210–2,333)</sub> | 3,694 <sub>(3,631–3,701)</sub> | **1.63×** | 13.65 ms | 4.85 ms | 35,721 |
| mixed | 415 <sub>(402–425)</sub> | 690 <sub>(685–690)</sub> | **1.66×** | 75.77 ms | 29.11 ms | 3,692 |

## Throughput under load (c=16), 4 workers each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node ×4 req/s | Native ×4 req/s | Native / Node | Node ×4 p99 | Native ×4 p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 1,411 <sub>(1,398–1,419)</sub> | 2,050 <sub>(1,939–2,078)</sub> | **1.45×** | 26.21 ms | 19.91 ms | 4,649 |
| catalog | 885 <sub>(875–888)</sub> | 1,265 <sub>(1,239–1,277)</sub> | **1.43×** | 40.47 ms | 22.63 ms | 3,246 |
| product | 1,063 <sub>(1,056–1,082)</sub> | 1,637 <sub>(1,589–1,663)</sub> | **1.54×** | 30.25 ms | 17.79 ms | 5,801 |
| article | 1,020 <sub>(1,011–1,038)</sub> | 1,510 <sub>(1,481–1,522)</sub> | **1.48×** | 33.38 ms | 16.63 ms | 9,018 |
| report | 664 <sub>(663–679)</sub> | 900 <sub>(890–903)</sub> | **1.36×** | 56.94 ms | 43.08 ms | 1,329 |
| settings | 4,556 <sub>(4,401–4,704)</sub> | 8,010 <sub>(7,937–8,045)</sub> | **1.76×** | 10.48 ms | 3.17 ms | 35,721 |
| mixed | 1,083 <sub>(1,074–1,089)</sub> | 1,480 <sub>(1,460–1,513)</sub> | **1.37×** | 33.25 ms | 22.50 ms | 3,692 |

## CPU and memory (mixed, c=16)

CPU time of the app and the Node SSR server together, per request: what a server pays for each page, whatever its number of cores. Memory is their physical footprint at the end of the run, and its peak since they started (macOS's RSS counts memory that's been freed but not yet taken back, which inflates it under load).

| Variant | CPU per request | of it: app | of it: Node | Cores busy | Memory | of it: app | of it: Node | Peak memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| No SSR | 1.89 ms | 1.89 ms | 0.00 ms | 7.05 | 90 MB | 90 MB | 0 MB | 100 MB |
| Node | 4.40 ms | 1.70 ms | 2.69 ms | 1.78 | 437 MB | 125 MB | 300 MB | 467 MB |
| Native | 3.06 ms | 3.06 ms | 0.00 ms | 2.11 | 185 MB | 185 MB | 0 MB | 195 MB |
| Node ×4 | 6.43 ms | 3.15 ms | 3.32 ms | 6.92 | 1,277 MB | 165 MB | 1,109 MB | 1,354 MB |
| Native ×4 | 4.86 ms | 4.86 ms | 0.00 ms | 7.19 | 426 MB | 426 MB | 0 MB | 447 MB |

## Noise and checks

- Every response of every run was a `200`, and rendered on the server where it should be.
- Node and native rendered byte-identical HTML for every page.
- Throughput varied between rounds by 1.2% (coefficient of variation, median over all runs), at most 13.9% (native/catalog/c=1). Below about 5%, differences of more than 10% are real.
- Load average (1 min) before and after each variant: 3.1 to 67.7.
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
| Commit | `2f37018` |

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
