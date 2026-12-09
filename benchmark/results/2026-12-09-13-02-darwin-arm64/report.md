# Benchmark: Node SSR vs. native SSR

Run on MacBookPro17,1, Apple M1 (8 cores, 4 performance), 16 GB, macOS 27.2.1, from 2026-12-09 13:02 UTC to 13:33.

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
| dashboard | 3.09 ms | 2.07 ms | **1.49×** | 3.75 ms | 6.82 ms | 1.12 ms |
| catalog | 4.93 ms | 3.35 ms | **1.47×** | 5.76 ms | 5.52 ms | 1.48 ms |
| product | 3.94 ms | 2.56 ms | **1.54×** | 4.59 ms | 3.30 ms | 0.89 ms |
| article | 4.09 ms | 2.66 ms | **1.54×** | 5.47 ms | 4.81 ms | 0.56 ms |
| report | 6.70 ms | 5.06 ms | **1.32×** | 7.27 ms | 6.50 ms | 3.28 ms |
| settings | 1.68 ms | 1.27 ms | **1.32×** | 45.48 ms | 243.71 ms | 0.12 ms |
| mixed | 4.21 ms | 2.79 ms | **1.51×** | 7.80 ms | 16.87 ms | 1.13 ms |

## Throughput under load (c=16), one worker each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node req/s | Native req/s | Native / Node | Node p99 | Native p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 653 <sub>(645–654)</sub> | 1,098 <sub>(1,074–1,114)</sub> | **1.68×** | 44.75 ms | 16.30 ms | 4,427 |
| catalog | 348 <sub>(347–352)</sub> | 569 <sub>(565–569)</sub> | **1.64×** | 88.56 ms | 34.79 ms | 3,044 |
| product | 400 <sub>(391–405)</sub> | 663 <sub>(659–676)</sub> | **1.66×** | 76.60 ms | 28.62 ms | 5,513 |
| article | 325 <sub>(318–327)</sub> | 517 <sub>(491–525)</sub> | **1.59×** | 109.66 ms | 35.84 ms | 9,020 |
| report | 336 <sub>(241–336)</sub> | 538 <sub>(537–546)</sub> | **1.60×** | 88.25 ms | 33.55 ms | 1,280 |
| settings | 778 <sub>(709–780)</sub> | 940 <sub>(814–956)</sub> | **1.21×** | 82.75 ms | 177.05 ms | 35,240 |
| mixed | 398 <sub>(390–400)</sub> | 534 <sub>(501–621)</sub> | **1.34×** | 88.42 ms | 114.44 ms | 3,548 |

## Throughput under load (c=16), 4 workers each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node ×4 req/s | Native ×4 req/s | Native / Node | Node ×4 p99 | Native ×4 p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 1,330 <sub>(1,291–1,347)</sub> | 1,940 <sub>(1,887–1,996)</sub> | **1.46×** | 33.81 ms | 21.47 ms | 4,427 |
| catalog | 850 <sub>(843–858)</sub> | 1,205 <sub>(1,187–1,211)</sub> | **1.42×** | 40.35 ms | 28.08 ms | 3,044 |
| product | 1,007 <sub>(955–1,015)</sub> | 1,537 <sub>(1,454–1,543)</sub> | **1.53×** | 38.62 ms | 21.10 ms | 5,513 |
| article | 968 <sub>(954–976)</sub> | 1,412 <sub>(1,329–1,421)</sub> | **1.46×** | 40.21 ms | 19.68 ms | 9,020 |
| report | 644 <sub>(630–647)</sub> | 826 <sub>(814–843)</sub> | **1.28×** | 56.37 ms | 50.70 ms | 1,280 |
| settings | 2,092 <sub>(1,901–2,118)</sub> | 1,723 <sub>(1,540–1,751)</sub> | **0.82×** | 203.71 ms | 666.58 ms | 35,240 |
| mixed | 953 <sub>(950–967)</sub> | 1,169 <sub>(1,157–1,204)</sub> | **1.23×** | 70.29 ms | 235.44 ms | 3,548 |

## CPU and memory (mixed, c=16)

CPU time of the app and the Node SSR server together, per request: what a server pays for each page, whatever its number of cores. Memory is their physical footprint at the end of the run, and its peak since they started (macOS's RSS counts memory that's been freed but not yet taken back, which inflates it under load).

| Variant | CPU per request | of it: app | of it: Node | Cores busy | Memory | of it: app | of it: Node | Peak memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| No SSR | 1.91 ms | 1.91 ms | 0.00 ms | 6.64 | 92 MB | 92 MB | 0 MB | 101 MB |
| Node | 4.34 ms | 1.69 ms | 2.65 ms | 1.71 | 443 MB | 129 MB | 311 MB | 997 MB |
| Native | 3.54 ms | 3.54 ms | 0.00 ms | 1.91 | 241 MB | 241 MB | 0 MB | 1,574 MB |
| Node ×4 | 6.62 ms | 3.07 ms | 3.53 ms | 6.31 | 2,152 MB | 146 MB | 2,007 MB | 4,651 MB |
| Native ×4 | 5.08 ms | 5.08 ms | 0.00 ms | 6.11 | 1,409 MB | 1,409 MB | 0 MB | 4,501 MB |

## Noise and checks

- ⚠ 1 run(s) had responses that failed or weren't rendered on the server: native/mixed/c=16 (139 not rendered, 0 errors).
- Node and native rendered byte-identical HTML for every page.
- Throughput varied between rounds by 1.8% (coefficient of variation, median over all runs), at most 14.7% (node/report/c=16). Below about 5%, differences of more than 10% are real.
- Load average (1 min) before and after each variant: 2.9 to 32.7.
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
| Commit | `acbc708` |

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
