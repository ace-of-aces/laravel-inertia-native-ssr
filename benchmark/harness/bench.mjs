#!/usr/bin/env node
// Benchmarks Inertia's Node SSR server against laravel-inertia-native-ssr, on the app in `../app`.
//
//   node benchmark/harness/bench.mjs [--quick] [--build] [--rounds 3] [--duration 10] ...
//
// See ../README.md for what it measures and how.

import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';

import { renderChart } from './chart.mjs';
import { renderReport } from './report.mjs';

const run = promisify(execFile);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const HARNESS = import.meta.dirname;
const ROOT = resolve(HARNESS, '..');
const APP = join(ROOT, 'app');
const BINARY = join(APP, 'target/release/bench-app');
const PORT = 8123;
const BASE = `http://127.0.0.1:${PORT}`;

const PAGES = [
    { id: 'dashboard', path: '/', description: 'KPIs, SVG charts, orders table, sparklines' },
    { id: 'catalog', path: '/products', description: '240 products: facets, sorting, pagination' },
    { id: 'product', path: '/products/7', description: 'Markdown, variant matrix, 48 reviews' },
    { id: 'article', path: '/blog/rendering-pages-on-the-server', description: 'Markdown with highlighted code, 72 nested comments' },
    { id: 'report', path: '/reports/sales', description: '720 sales lines: pivot, percentiles, heatmap' },
    { id: 'settings', path: '/settings/profile', description: 'A light form page' },
];
const SCENARIOS = [
    ...PAGES.map((page) => ({ id: page.id, paths: [page.path] })),
    { id: 'mixed', paths: PAGES.map((page) => page.path) },
];

const { values: options } = parseArgs({
    options: {
        quick: { type: 'boolean', default: false },
        build: { type: 'boolean', default: false },
        rounds: { type: 'string' },
        duration: { type: 'string' },
        warmup: { type: 'string' },
        cooldown: { type: 'string' },
        concurrency: { type: 'string' },
        parallel: { type: 'string', default: '4' },
        variants: { type: 'string' },
        scenarios: { type: 'string' },
        out: { type: 'string' },
    },
});

const quick = options.quick;
const config = {
    rounds: Number(options.rounds ?? (quick ? 1 : 3)),
    duration: Number(options.duration ?? (quick ? 3 : 10)),
    warmup: Number(options.warmup ?? (quick ? 2 : 5)),
    cooldown: Number(options.cooldown ?? (quick ? 1 : 5)),
    concurrency: (options.concurrency ?? '1,16').split(',').map(Number),
    parallel: Number(options.parallel),
};

// Every variant runs the same binary and the same pages. Only how pages are rendered differs.
const P = config.parallel;
const ALL_VARIANTS = [
    {
        id: 'csr',
        label: 'No SSR',
        description: 'INERTIA_SSR=false: the ceiling, what the app does without rendering pages on the server',
        env: { INERTIA_SSR: 'false' },
        expectSsr: false,
        serial: true,
    },
    {
        id: 'node',
        label: 'Node',
        description: "Laravel's default gateway and Inertia's SSR server, `node bootstrap/ssr-node/app.js`",
        env: { INERTIA_SSR: 'true' },
        node: { bundle: 'bootstrap/ssr-node/app.js' },
        expectSsr: true,
        serial: true,
    },
    {
        id: 'native',
        label: 'Native',
        description: 'laravel-inertia-native-ssr with INERTIA_SSR_WORKERS=1',
        env: { INERTIA_SSR: 'true', BENCH_SSR: 'native', INERTIA_SSR_WORKERS: '1' },
        expectSsr: true,
        serial: true,
    },
    {
        id: `node-x${P}`,
        label: `Node ×${P}`,
        description: `Inertia's SSR server with its \`cluster\` option, forking ${P} processes`,
        env: { INERTIA_SSR: 'true' },
        node: { bundle: 'bootstrap/ssr-node-cluster/app.js', workers: P },
        expectSsr: true,
        serial: false,
    },
    {
        id: `native-x${P}`,
        label: `Native ×${P}`,
        description: `laravel-inertia-native-ssr with INERTIA_SSR_WORKERS=${P}`,
        env: { INERTIA_SSR: 'true', BENCH_SSR: 'native', INERTIA_SSR_WORKERS: String(P) },
        expectSsr: true,
        serial: false,
    },
];

const variants = options.variants
    ? options.variants.split(',').map((id) => ALL_VARIANTS.find((variant) => variant.id === id) ?? fail(`Unknown variant ${id}`))
    : ALL_VARIANTS;
const scenarios = options.scenarios
    ? options.scenarios.split(',').map((id) => SCENARIOS.find((scenario) => scenario.id === id) ?? fail(`Unknown scenario ${id}`))
    : SCENARIOS;

// The same environment for every variant, apart from its own. Nothing from `.env`: the app has none.
const BASE_ENV = {
    APP_NAME: 'Bench',
    APP_ENV: 'production',
    APP_DEBUG: 'false',
    // A fixed key, for this benchmark only.
    APP_KEY: 'base64:YmVuY2htYXJrLWtleS1mb3ItbG9jYWwtdXNlLW9ubHk=',
    APP_URL: BASE,
    SERVER_HOST: '127.0.0.1',
    SERVER_PORT: String(PORT),
    LOG_CHANNEL: 'stderr',
    LOG_LEVEL: 'warn',
    SESSION_DRIVER: 'cookie',
    CACHE_STORE: 'memory',
    OTEL_SDK_DISABLED: 'true',
    INERTIA_SSR_TIMEOUT: '10',
};

function fail(message) {
    console.error(`\n✖ ${message}`);
    process.exit(1);
}

function log(message) {
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
}

async function main() {
    await checkTools();

    if (options.build) {
        await build();
    }

    checkArtifacts();

    const startedAt = new Date();
    const outDir = resolve(
        options.out ?? join(ROOT, 'results', `${startedAt.toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${os.platform()}-${os.arch()}${quick ? '-quick' : ''}`),
    );
    mkdirSync(join(outDir, 'logs'), { recursive: true });

    const environment = await describeEnvironment();
    warnAboutNoise(environment);

    const runsPerRound = variants.reduce(
        (total, variant) => total + scenarios.length * levelsFor(variant).length,
        0,
    );
    const estimate =
        config.rounds *
        (runsPerRound * (config.duration + 0.5) + variants.length * (config.warmup + config.cooldown + 4));
    log(
        `${variants.length} variants × ${scenarios.length} scenarios, ${config.rounds} round(s) of ${runsPerRound} runs of ${config.duration}s: about ${Math.ceil(estimate / 60)} minutes`,
    );
    log(`Results go to ${relative(process.cwd(), outDir)}`);

    const raw = {
        version: 1,
        startedAt: startedAt.toISOString(),
        config: { ...config, quick },
        environment,
        pages: PAGES,
        variants: variants.map(({ id, label, description, serial }) => ({ id, label, description, serial })),
        verification: {},
        conditions: [],
        runs: [],
    };
    const save = () => writeFileSync(join(outDir, 'raw.json'), JSON.stringify(raw, null, 2));

    for (let round = 0; round < config.rounds; round++) {
        // Each round starts with another variant, so that none always runs first or last...
        const order = variants.map((_, i) => variants[(i + round) % variants.length]);

        for (const variant of order) {
            log(`Round ${round + 1}/${config.rounds}: ${variant.label}`);
            raw.conditions.push({ round, variant: variant.id, phase: 'start', ...(await conditions()) });

            const servers = await start(variant, join(outDir, 'logs', `${variant.id}-round${round + 1}`));

            try {
                raw.verification[variant.id] ??= await verify(variant, outDir);
                await load({ paths: PAGES.map((page) => page.path), concurrency: Math.max(...config.concurrency), duration: config.warmup, expectSsr: variant.expectSsr });

                for (const concurrency of levelsFor(variant)) {
                    for (const scenario of scenarios) {
                        const result = await measure(variant, scenario, concurrency, servers);
                        raw.runs.push({ round, variant: variant.id, scenario: scenario.id, concurrency, ...result });
                        log(
                            `  ${scenario.id.padEnd(9)} c=${String(concurrency).padEnd(3)} ${result.rps.toFixed(0).padStart(6)} req/s  p50 ${(result.latencyUs.percentiles['50'] / 1000).toFixed(2)} ms  p99 ${(result.latencyUs.percentiles['99'] / 1000).toFixed(2)} ms  cpu ${result.cpuMsPerRequest.toFixed(2)} ms/req  mem ${result.memoryMb.toFixed(0)} MB (peak ${result.peakMemoryMb.toFixed(0)})${result.notRendered ? `  ⚠ ${result.notRendered} not rendered` : ''}${result.notOk || result.socketErrors ? `  ⚠ ${result.notOk + result.socketErrors} errors` : ''}`,
                        );
                    }
                }
            } finally {
                await stop(servers);
            }

            raw.conditions.push({ round, variant: variant.id, phase: 'end', ...(await conditions()) });
            save();
            await sleep(config.cooldown * 1000);
        }
    }

    raw.finishedAt = new Date().toISOString();
    save();

    const report = renderReport(raw);
    writeFileSync(join(outDir, 'report.md'), report);
    writeFileSync(join(outDir, 'summary.svg'), renderChart(raw, { reportPath: relative(resolve(ROOT, '..'), join(outDir, 'report.md')) }));
    log(`Done. Report: ${relative(process.cwd(), join(outDir, 'report.md'))}`);
    console.log(`\n${report}`);
}

/** Serial runs (c=1) only make sense for the variants with one worker. */
function levelsFor(variant) {
    return variant.serial ? config.concurrency : config.concurrency.filter((level) => level > 1);
}

async function checkTools() {
    for (const [tool, args] of [
        ['wrk', ['-v']],
        ['cargo', ['--version']],
        ['pnpm', ['--version']],
    ]) {
        try {
            await run(tool, args);
        } catch (error) {
            // `wrk -v` exits with 1...
            if (error.code === 'ENOENT') {
                fail(`\`${tool}\` isn't installed`);
            }
        }
    }
}

async function build() {
    const steps = [
        ['pnpm', ['install', '--frozen-lockfile']],
        ['pnpm', ['run', 'build:all']],
        ['cargo', ['build', '--release']],
    ];

    for (const [command, args] of steps) {
        log(`Building: ${command} ${args.join(' ')}`);
        await new Promise((done, reject) => {
            spawn(command, args, { cwd: APP, stdio: 'inherit' }).on('exit', (code) =>
                code === 0 ? done() : reject(new Error(`${command} ${args.join(' ')} failed`)),
            );
        });
    }
}

function checkArtifacts() {
    for (const file of [
        BINARY,
        join(APP, 'public/build/manifest.json'),
        join(APP, 'bootstrap/ssr/app.js'),
        join(APP, 'bootstrap/ssr-node/app.js'),
        join(APP, 'bootstrap/ssr-node-cluster/app.js'),
    ]) {
        if (!existsSync(file)) {
            fail(`${relative(ROOT, file)} is missing. Run with --build first.`);
        }
    }
}

async function start(variant, logPrefix) {
    const servers = { app: null, node: null };

    if (variant.node) {
        const out = openSync(`${logPrefix}-node.log`, 'w');
        servers.node = spawn(
            'node',
            [...(variant.node.workers ? ['--require', join(HARNESS, 'cluster-size.cjs')] : []), variant.node.bundle],
            {
                cwd: APP,
                env: { ...process.env, NODE_ENV: 'production', BENCH_NODE_WORKERS: String(variant.node.workers ?? '') },
                stdio: ['ignore', out, out],
                detached: true,
            },
        );
        await waitFor('http://127.0.0.1:13714/health', 'the Node SSR server');

        if (variant.node.workers) {
            // The primary starts listening before all its workers do...
            await waitForWorkers(servers.node.pid, variant.node.workers);
        }
    }

    const out = openSync(`${logPrefix}-app.log`, 'w');
    servers.app = spawn(BINARY, [], {
        cwd: APP,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, ...BASE_ENV, ...variant.env },
        stdio: ['ignore', out, out],
        detached: true,
    });
    await waitFor(`${BASE}/up`, 'the app');

    return servers;
}

async function stop(servers) {
    for (const child of [servers.app, servers.node]) {
        if (!child || child.exitCode !== null) {
            continue;
        }

        const exited = new Promise((done) => child.once('exit', done));

        try {
            // The whole group, to take the Node cluster's workers along...
            process.kill(-child.pid, 'SIGTERM');
        } catch {}

        if (!(await Promise.race([exited.then(() => true), sleep(10_000).then(() => false)]))) {
            try {
                process.kill(-child.pid, 'SIGKILL');
            } catch {}
        }
    }

    await sleep(500);
}

async function waitFor(url, name) {
    const deadline = Date.now() + 30_000;

    while (Date.now() < deadline) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(1000) });

            if (response.ok) {
                return;
            }
        } catch {}

        await sleep(100);
    }

    fail(`${name} didn't start. See the logs in the results directory.`);
}

async function waitForWorkers(pid, count) {
    const deadline = Date.now() + 30_000;

    while (Date.now() < deadline) {
        const table = await processTable();

        if (table.filter((row) => row.ppid === pid).length >= count) {
            await sleep(1000);
            return;
        }

        await sleep(100);
    }

    fail(`The Node cluster didn't fork ${count} workers.`);
}

/**
 * Fetch every page once: each has to render on the server (or not, for `csr`), and the HTML is kept, to compare the
 * renderers' with each other.
 */
async function verify(variant, outDir) {
    const pages = {};

    for (const page of PAGES) {
        const response = await fetch(BASE + page.path);
        const html = await response.text();
        const rendered = html.includes('data-bench-ssr');

        if (response.status !== 200) {
            fail(`${variant.label}: ${page.path} responded with ${response.status}`);
        }

        if (rendered !== variant.expectSsr) {
            fail(`${variant.label}: ${page.path} was ${rendered ? '' : 'not '}rendered on the server`);
        }

        const dir = join(outDir, 'html', variant.id);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${page.id}.html`), html);

        pages[page.id] = { bytes: Buffer.byteLength(html), sha256: createHash('sha256').update(html).digest('hex') };
    }

    return pages;
}

async function measure(variant, scenario, concurrency, servers) {
    const roots = [servers.app.pid, servers.node?.pid].filter(Boolean);
    const before = await cpuTime(roots);
    // On macOS, RSS includes the memory that allocators have freed but the kernel hasn't taken back yet, which inflates it a
    // lot under load. The physical footprint, which Activity Monitor shows, doesn't, and the kernel tracks its peak.
    const sampler = os.platform() === 'darwin' ? null : sampleMemory(roots);
    const result = await load({ paths: scenario.paths, concurrency, duration: config.duration, expectSsr: variant.expectSsr });
    const memory = sampler ? await sampler.stop() : await footprints(roots);
    const after = await cpuTime(roots);

    const cpuMs = after.total - before.total;
    const seconds = result.durationUs / 1e6;

    return {
        requests: result.requests,
        durationS: seconds,
        rps: result.requests / seconds,
        latencyUs: result.latencyUs,
        notRendered: result.notRendered,
        notOk: result.notOk,
        socketErrors: result.errors.connect + result.errors.read + result.errors.write + result.errors.timeout,
        bytes: result.bytes,
        cpuMs,
        cpuMsApp: after.app - before.app,
        cpuMsNode: after.node - before.node,
        cpuMsPerRequest: cpuMs / Math.max(1, result.requests),
        coresUsed: cpuMs / 1000 / seconds,
        memoryMb: (memory.app + memory.node) / 1024,
        memoryAppMb: memory.app / 1024,
        memoryNodeMb: memory.node / 1024,
        peakMemoryMb: (memory.peakApp + memory.peakNode) / 1024,
        peakMemoryAppMb: memory.peakApp / 1024,
        peakMemoryNodeMb: memory.peakNode / 1024,
    };
}

async function load({ paths, concurrency, duration, expectSsr }) {
    const threads = Math.min(concurrency, 4);
    const { stdout } = await run(
        'wrk',
        ['-t', String(threads), '-c', String(concurrency), '-d', `${duration}s`, '--timeout', '15s', '-s', join(HARNESS, 'wrk.lua'), BASE],
        { env: { ...process.env, WRK_PATHS: paths.join('\n'), WRK_EXPECT_SSR: expectSsr ? '1' : '0' }, maxBuffer: 1 << 24 },
    );
    const line = stdout.split('\n').find((l) => l.startsWith('BENCH_JSON '));

    if (!line) {
        fail(`wrk printed no results:\n${stdout}`);
    }

    return JSON.parse(line.slice('BENCH_JSON '.length));
}

/** Every process with its parent, memory (KB) and CPU time (ms). */
async function processTable() {
    if (os.platform() === 'linux') {
        const { stdout } = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=']);
        const ticks = 100;

        return stdout
            .trim()
            .split('\n')
            .map((line) => {
                const [pid, ppid, rss] = line.trim().split(/\s+/).map(Number);
                let cpu = 0;

                try {
                    // utime and stime, after the command in parentheses...
                    const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
                    cpu = ((Number(fields[11]) + Number(fields[12])) / ticks) * 1000;
                } catch {}

                return { pid, ppid, rss, cpu };
            });
    }

    const { stdout } = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=,time=']);

    return stdout
        .trim()
        .split('\n')
        .map((line) => {
            const [pid, ppid, rss, time] = line.trim().split(/\s+/);
            // [[hh:]mm:]ss.cc
            const cpu = time.split(':').reduce((total, part) => total * 60 + Number(part), 0) * 1000;

            return { pid: Number(pid), ppid: Number(ppid), rss: Number(rss), cpu };
        });
}

/** The processes of the app and of the Node SSR server, with their children. */
function trees(table, roots) {
    const children = new Map();

    for (const row of table) {
        children.set(row.ppid, [...(children.get(row.ppid) ?? []), row]);
    }

    return roots.map((root) => {
        const found = table.filter((row) => row.pid === root);

        for (let i = 0; i < found.length; i++) {
            found.push(...(children.get(found[i].pid) ?? []));
        }

        return found;
    });
}

async function cpuTime(roots) {
    const [app = [], node = []] = trees(await processTable(), roots);
    const total = (rows) => rows.reduce((sum, row) => sum + row.cpu, 0);

    return { app: total(app), node: total(node), total: total(app) + total(node) };
}

/** The RSS (KB) of the app and of the Node SSR server, sampled during a run: the last, and the peak. */
function sampleMemory(roots) {
    const memory = { app: 0, node: 0, peakApp: 0, peakNode: 0 };
    let running = true;

    const loop = (async () => {
        while (running) {
            const [app = [], node = []] = trees(await processTable(), roots);
            const rss = (rows) => rows.reduce((sum, row) => sum + row.rss, 0);

            memory.app = rss(app);
            memory.node = rss(node);
            memory.peakApp = Math.max(memory.peakApp, memory.app);
            memory.peakNode = Math.max(memory.peakNode, memory.node);
            await sleep(250);
        }
    })();

    return {
        async stop() {
            running = false;
            await loop;

            return memory;
        },
    };
}

/** The physical footprint (KB) of the app and of the Node SSR server, now and at its peak since they started. */
async function footprints(roots) {
    const [app = [], node = []] = trees(await processTable(), roots);
    const pids = [...app, ...node].map((row) => row.pid);
    const { stdout } = await run('footprint', ['-f', 'bytes', '--noCategories', ...pids.flatMap((pid) => ['-p', String(pid)])]);
    const byPid = new Map();

    for (const block of stdout.split(/^=+$/m)) {
        const pid = block.match(/\[(\d+)\]:/)?.[1];

        if (pid) {
            byPid.set(Number(pid), { current: 0, peak: 0, pending: true });
        }

        const current = block.match(/phys_footprint: (\d+) B/)?.[1];
        const peak = block.match(/phys_footprint_peak: (\d+) B/)?.[1];
        const last = [...byPid.values()].at(-1);

        if (last && current) {
            last.current = Number(current) / 1024;
            last.peak = Number(peak) / 1024;
        }
    }

    const total = (rows, key) => rows.reduce((sum, row) => sum + (byPid.get(row.pid)?.[key] ?? 0), 0);

    return { app: total(app, 'current'), node: total(node, 'current'), peakApp: total(app, 'peak'), peakNode: total(node, 'peak') };
}

async function conditions() {
    const result = { at: new Date().toISOString(), loadavg: os.loadavg(), freeMemMb: Math.round(os.freemem() / 2 ** 20) };

    if (os.platform() === 'darwin') {
        result.power = (await output('pmset', ['-g', 'batt'])).split('\n')[0].replace(/^Now drawing from /, '').replace(/'/g, '');
        result.thermal = (await output('pmset', ['-g', 'therm'])).trim().split('\n').filter((line) => line.trim()).join('; ');
    }

    return result;
}

async function output(command, args) {
    try {
        return (await run(command, args)).stdout;
    } catch (error) {
        return error.stdout ?? '';
    }
}

async function describeEnvironment() {
    const cpus = os.cpus();
    const darwin = os.platform() === 'darwin';

    return {
        platform: `${os.platform()} ${os.release()}`,
        os: darwin
            ? `macOS ${(await output('sw_vers', ['-productVersion'])).trim()}`
            : (await output('sh', ['-c', '. /etc/os-release && echo "$PRETTY_NAME"'])).trim(),
        model: darwin ? (await output('sysctl', ['-n', 'hw.model'])).trim() : null,
        cpu: cpus[0]?.model,
        cores: cpus.length,
        performanceCores: darwin ? Number((await output('sysctl', ['-n', 'hw.perflevel0.physicalcpu'])).trim()) || null : null,
        memoryGb: Math.round(os.totalmem() / 2 ** 30),
        memoryMetric: darwin ? 'physical footprint' : 'RSS',
        node: process.version,
        rustc: (await output('rustc', ['--version'])).trim(),
        wrk: (await output('wrk', ['-v'])).split('\n')[0].trim(),
        commit: (await output('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'])).trim(),
        dirty: (await output('git', ['-C', ROOT, 'status', '--porcelain', '--', '../src', '../runtime', '.'])).trim() !== '',
        inertia: JSON.parse(readFileSync(join(APP, 'node_modules/@inertiajs/react/package.json'), 'utf8')).version,
        react: JSON.parse(readFileSync(join(APP, 'node_modules/react/package.json'), 'utf8')).version,
        bundleBytes: {
            native: readFileSync(join(APP, 'bootstrap/ssr/app.js')).length,
        },
        ...(await conditions()),
    };
}

function warnAboutNoise(environment) {
    const warnings = [];

    if (environment.power && !environment.power.includes('AC')) {
        warnings.push(`The machine runs on ${environment.power}: plug it in, as macOS slows the CPU down on battery.`);
    }

    if (environment.loadavg[0] > environment.cores / 2) {
        warnings.push(
            `The load average is ${environment.loadavg[0].toFixed(1)} on ${environment.cores} cores: other processes will add noise.`,
        );
    }

    for (const warning of warnings) {
        console.warn(`⚠ ${warning}`);
    }
}

main().catch((error) => fail(error.stack ?? String(error)));
