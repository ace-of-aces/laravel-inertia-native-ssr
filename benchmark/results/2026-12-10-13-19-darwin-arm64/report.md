# Benchmark: Node SSR vs. native SSR

Run on MacBookPro17,1, Apple M1 (8 cores, 4 performance), 16 GB, macOS 27.2.1, from 2026-12-10 13:19 UTC to 13:50.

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
| dashboard | 3.10 ms | 2.09 ms | **1.48×** | 3.84 ms | 2.63 ms | 1.11 ms |
| catalog | 4.96 ms | 3.32 ms | **1.49×** | 5.53 ms | 4.80 ms | 1.47 ms |
| product | 3.97 ms | 2.49 ms | **1.59×** | 4.78 ms | 3.28 ms | 0.89 ms |
| article | 4.14 ms | 2.52 ms | **1.64×** | 5.84 ms | 3.36 ms | 0.57 ms |
| report | 6.83 ms | 5.11 ms | **1.33×** | 7.59 ms | 6.24 ms | 3.27 ms |
| settings | 1.67 ms | 0.51 ms | **3.27×** | 43.86 ms | 2.27 ms | 0.11 ms |
| mixed | 4.23 ms | 2.86 ms | **1.48×** | 7.38 ms | 6.00 ms | 1.13 ms |

## Throughput under load (c=16), one worker each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node req/s | Native req/s | Native / Node | Node p99 | Native p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 650 <sub>(637–654)</sub> | 1,049 <sub>(963–1,149)</sub> | **1.61×** | 46.07 ms | 26.27 ms | 4,404 |
| catalog | 351 <sub>(335–353)</sub> | 512 <sub>(499–567)</sub> | **1.46×** | 88.36 ms | 41.16 ms | 2,804 |
| product | 396 <sub>(379–404)</sub> | 659 <sub>(616–685)</sub> | **1.66×** | 83.42 ms | 31.44 ms | 5,174 |
| article | 324 <sub>(317–335)</sub> | 539 <sub>(519–543)</sub> | **1.67×** | 96.88 ms | 33.48 ms | 7,023 |
| report | 341 <sub>(330–341)</sub> | 525 <sub>(522–548)</sub> | **1.54×** | 84.77 ms | 33.70 ms | 1,261 |
| settings | 790 <sub>(776–795)</sub> | 3,531 <sub>(3,404–3,637)</sub> | **4.47×** | 80.04 ms | 7.11 ms | 34,791 |
| mixed | 391 <sub>(386–407)</sub> | 673 <sub>(539–684)</sub> | **1.72×** | 78.05 ms | 34.00 ms | 3,496 |

## Throughput under load (c=16), 4 workers each

Requests per second with 16 connections; the small numbers are the range across rounds.

| Page | Node ×4 req/s | Native ×4 req/s | Native / Node | Node ×4 p99 | Native ×4 p99 | No SSR req/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| dashboard | 1,318 <sub>(898–1,418)</sub> | 1,974 <sub>(1,401–2,015)</sub> | **1.50×** ~ | 27.83 ms | 21.55 ms | 4,404 |
| catalog | 793 <sub>(604–829)</sub> | 1,215 <sub>(967–1,244)</sub> | **1.53×** | 76.84 ms | 26.50 ms | 2,804 |
| product | 1,015 <sub>(736–1,019)</sub> | 1,575 <sub>(1,139–1,593)</sub> | **1.55×** | 39.82 ms | 21.00 ms | 5,174 |
| article | 983 <sub>(679–987)</sub> | 1,461 <sub>(1,180–1,507)</sub> | **1.49×** | 35.80 ms | 20.32 ms | 7,023 |
| report | 620 <sub>(437–632)</sub> | 836 <sub>(823–859)</sub> | **1.35×** | 62.61 ms | 50.30 ms | 1,261 |
| settings | 2,145 <sub>(1,229–2,381)</sub> | 7,665 <sub>(7,638–7,699)</sub> | **3.57×** | 223.77 ms | 3.96 ms | 34,791 |
| mixed | 967 <sub>(674–984)</sub> | 1,428 <sub>(1,270–1,458)</sub> | **1.48×** | 54.51 ms | 24.15 ms | 3,496 |

## CPU and memory (mixed, c=16)

CPU time of the app and the Node SSR server together, per request: what a server pays for each page, whatever its number of cores. Memory is their physical footprint at the end of the run, and its peak since they started (macOS's RSS counts memory that's been freed but not yet taken back, which inflates it under load).

| Variant | CPU per request | of it: app | of it: Node | Cores busy | Memory | of it: app | of it: Node | Peak memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| No SSR | 1.88 ms | 1.88 ms | 0.00 ms | 6.58 | 95 MB | 95 MB | 0 MB | 106 MB |
| Node | 4.50 ms | 1.70 ms | 2.80 ms | 1.74 | 467 MB | 140 MB | 323 MB | 746 MB |
| Native | 3.14 ms | 3.14 ms | 0.00 ms | 2.11 | 197 MB | 197 MB | 0 MB | 209 MB |
| Node ×4 | 6.62 ms | 3.11 ms | 3.57 ms | 6.41 | 3,885 MB | 143 MB | 3,732 MB | 4,379 MB |
| Native ×4 | 4.71 ms | 4.71 ms | 0.00 ms | 6.61 | 422 MB | 422 MB | 0 MB | 464 MB |

## Noise and checks

- Every response of every run was a `200`, and rendered on the server where it should be.
- Node and native rendered byte-identical HTML for every page.
- Throughput varied between rounds by 2.6% (coefficient of variation, median over all runs), at most 25.9% (node-x4/settings/c=16). Below about 5%, differences of more than 10% are real.
- Load average (1 min) before and after each variant: 3.2 to 58.4.
- Power: Battery Power / AC Power.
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
| Commit | `799928a` |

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
