#!/usr/bin/env node
// Turns a run's `raw.json` into `report.md`. The harness calls it at the end. To redo a report:
//
//   node benchmark/harness/report.mjs benchmark/results/<run>/raw.json

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const cv = (values) => {
    if (values.length < 2) {
        return null;
    }

    const average = mean(values);

    return Math.sqrt(mean(values.map((value) => (value - average) ** 2))) / average;
};

const ms = (us) => (us / 1000).toFixed(2);
const int = (value) => Math.round(value).toLocaleString('en-US');
const pct = (value) => (value === null ? '–' : `${(value * 100).toFixed(1)}%`);

/** The runs of one variant, scenario and concurrency, across rounds. */
function summarize(runs) {
    const rps = runs.map((run) => run.rps);

    return {
        rounds: runs.length,
        rps: median(rps),
        rpsMin: Math.min(...rps),
        rpsMax: Math.max(...rps),
        rpsCv: cv(rps),
        p50: median(runs.map((run) => run.latencyUs.percentiles['50'])),
        p50Min: Math.min(...runs.map((run) => run.latencyUs.percentiles['50'])),
        p50Max: Math.max(...runs.map((run) => run.latencyUs.percentiles['50'])),
        p90: median(runs.map((run) => run.latencyUs.percentiles['90'])),
        p99: median(runs.map((run) => run.latencyUs.percentiles['99'])),
        cpuMsPerRequest: median(runs.map((run) => run.cpuMsPerRequest)),
        cpuMsAppPerRequest: median(runs.map((run) => run.cpuMsApp / Math.max(1, run.requests))),
        cpuMsNodePerRequest: median(runs.map((run) => run.cpuMsNode / Math.max(1, run.requests))),
        coresUsed: median(runs.map((run) => run.coresUsed)),
        memoryMb: median(runs.map((run) => run.memoryMb)),
        memoryAppMb: median(runs.map((run) => run.memoryAppMb)),
        memoryNodeMb: median(runs.map((run) => run.memoryNodeMb)),
        peakMemoryMb: median(runs.map((run) => run.peakMemoryMb)),
        failures: runs.reduce((sum, run) => sum + run.notRendered + run.notOk + run.socketErrors, 0),
    };
}

export function renderReport(raw) {
    const groups = new Map();

    for (const run of raw.runs) {
        const key = `${run.variant}|${run.scenario}|${run.concurrency}`;
        groups.set(key, [...(groups.get(key) ?? []), run]);
    }

    const stats = (variant, scenario, concurrency) => {
        const runs = groups.get(`${variant}|${scenario}|${concurrency}`);

        return runs ? summarize(runs) : null;
    };

    const variants = raw.variants;
    const has = (id) => variants.some((variant) => variant.id === id);
    const label = (id) => variants.find((variant) => variant.id === id)?.label ?? id;
    const scenarios = [...new Set(raw.runs.map((run) => run.scenario))];
    const levels = [...new Set(raw.runs.map((run) => run.concurrency))].sort((a, b) => a - b);
    const serialLevel = levels.find((level) => level === 1);
    const loadLevels = levels.filter((level) => level > 1);
    const nodeParallel = variants.find((variant) => variant.id.startsWith('node-x'))?.id;
    const nativeParallel = variants.find((variant) => variant.id.startsWith('native-x'))?.id;
    const env = raw.environment;
    const lines = [];
    const push = (...items) => lines.push(...items);

    /**
     * How much faster `candidate` is than `baseline`, and whether that's beyond the spread between rounds: with ranges
     * that overlap, the difference may be noise.
     */
    const versus = (baseline, candidate, higherIsBetter) => {
        if (!baseline || !candidate) {
            return '–';
        }

        const ratio = higherIsBetter ? candidate.rps / baseline.rps : baseline.p50 / candidate.p50;
        const overlap = higherIsBetter
            ? candidate.rpsMin <= baseline.rpsMax && baseline.rpsMin <= candidate.rpsMax
            : candidate.p50Min <= baseline.p50Max && baseline.p50Min <= candidate.p50Max;
        const noisy = overlap && raw.config.rounds > 1 ? ' ~' : '';

        return `**${ratio.toFixed(2)}×**${noisy}`;
    };

    const range = (s) => (s.rounds > 1 ? ` <sub>(${int(s.rpsMin)}–${int(s.rpsMax)})</sub>` : '');

    push(
        `# Benchmark: Node SSR vs. native SSR`,
        '',
        `${raw.config.quick ? '**Quick run: not for conclusions.** ' : ''}Run on ${env.model ? `${env.model}, ` : ''}${env.cpu} (${env.cores} cores${env.performanceCores ? `, ${env.performanceCores} performance` : ''}), ${env.memoryGb} GB, ${env.os}, from ${raw.startedAt.slice(0, 16).replace('T', ' ')} UTC to ${raw.finishedAt?.slice(11, 16) ?? '?'}.`,
        '',
        `${raw.config.rounds} round(s); each run lasts ${raw.config.duration} s after a ${raw.config.warmup} s warmup per variant. Variants take turns, in another order each round. The numbers are the medians across rounds; \`~\` marks a difference where the rounds' ranges overlap, which may be noise.`,
        '',
        '| Variant | What renders the pages |',
        '| --- | --- |',
        ...variants.map((variant) => `| ${variant.label} | ${variant.description} |`),
        '',
    );

    if (serialLevel && has('node') && has('native')) {
        push(
            `## Latency of one request at a time (c=1)`,
            '',
            'How long a visitor waits for the page, when the server has nothing else to do.',
            '',
            `| Page | ${label('node')} p50 | ${label('native')} p50 | Native faster by | ${label('node')} p99 | ${label('native')} p99 |${has('csr') ? ` ${label('csr')} p50 |` : ''}`,
            `| --- | ---: | ---: | ---: | ---: | ---: |${has('csr') ? ' ---: |' : ''}`,
        );

        for (const scenario of scenarios) {
            const node = stats('node', scenario, serialLevel);
            const native = stats('native', scenario, serialLevel);
            const csr = stats('csr', scenario, serialLevel);

            if (node && native) {
                push(
                    `| ${scenario} | ${ms(node.p50)} ms | ${ms(native.p50)} ms | ${versus(node, native, false)} | ${ms(node.p99)} ms | ${ms(native.p99)} ms |${has('csr') ? ` ${csr ? `${ms(csr.p50)} ms` : '–'} |` : ''}`,
                );
            }
        }

        push('');
    }

    for (const level of loadLevels) {
        const pairs = [
            ['node', 'native', 'one worker each'],
            [nodeParallel, nativeParallel, `${raw.config.parallel} workers each`],
        ].filter(([a, b]) => a && b && has(a) && has(b) && stats(a, scenarios[0], level));

        for (const [nodeId, nativeId, what] of pairs) {
            push(
                `## Throughput under load (c=${level}), ${what}`,
                '',
                `Requests per second with ${level} connections; the small numbers are the range across rounds.`,
                '',
                `| Page | ${label(nodeId)} req/s | ${label(nativeId)} req/s | Native / Node | ${label(nodeId)} p99 | ${label(nativeId)} p99 |${has('csr') ? ` ${label('csr')} req/s |` : ''}`,
                `| --- | ---: | ---: | ---: | ---: | ---: |${has('csr') ? ' ---: |' : ''}`,
            );

            for (const scenario of scenarios) {
                const node = stats(nodeId, scenario, level);
                const native = stats(nativeId, scenario, level);
                const csr = stats('csr', scenario, level);

                if (node && native) {
                    push(
                        `| ${scenario} | ${int(node.rps)}${range(node)} | ${int(native.rps)}${range(native)} | ${versus(node, native, true)} | ${ms(node.p99)} ms | ${ms(native.p99)} ms |${has('csr') ? ` ${csr ? int(csr.rps) : '–'} |` : ''}`,
                    );
                }
            }

            push('');
        }
    }

    const resourceLevel = loadLevels.at(-1) ?? serialLevel;
    const resourceScenario = scenarios.includes('mixed') ? 'mixed' : scenarios[0];

    push(
        `## CPU and memory (${resourceScenario}, c=${resourceLevel})`,
        '',
        `CPU time of the app and the Node SSR server together, per request: what a server pays for each page, whatever its number of cores. Memory is their ${env.memoryMetric ?? 'RSS'} at the end of the run, and its peak since they started${env.memoryMetric === 'physical footprint' ? " (macOS's RSS counts memory that's been freed but not yet taken back, which inflates it under load)" : ''}.`,
        '',
        '| Variant | CPU per request | of it: app | of it: Node | Cores busy | Memory | of it: app | of it: Node | Peak memory |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    );

    for (const variant of variants) {
        const s = stats(variant.id, resourceScenario, resourceLevel);

        if (s) {
            push(
                `| ${variant.label} | ${s.cpuMsPerRequest.toFixed(2)} ms | ${s.cpuMsAppPerRequest.toFixed(2)} ms | ${s.cpuMsNodePerRequest.toFixed(2)} ms | ${s.coresUsed.toFixed(2)} | ${int(s.memoryMb)} MB | ${int(s.memoryAppMb)} MB | ${int(s.memoryNodeMb)} MB | ${int(s.peakMemoryMb)} MB |`,
            );
        }
    }

    push('');

    // How trustworthy it all is...
    push('## Noise and checks', '');

    const failures = raw.runs.filter((run) => run.notRendered + run.notOk + run.socketErrors > 0);
    push(
        failures.length === 0
            ? `- Every response of every run was a \`200\`, and rendered on the server where it should be.`
            : `- ⚠ ${failures.length} run(s) had responses that failed or weren't rendered on the server: ${failures.map((run) => `${run.variant}/${run.scenario}/c=${run.concurrency} (${run.notRendered} not rendered, ${run.notOk + run.socketErrors} errors)`).join(', ')}.`,
    );

    if (raw.verification.node && raw.verification.native) {
        const different = Object.keys(raw.verification.node).filter(
            (page) => raw.verification.node[page].sha256 !== raw.verification.native?.[page]?.sha256,
        );
        push(
            different.length === 0
                ? `- Node and native rendered byte-identical HTML for every page.`
                : `- ⚠ Node and native rendered different HTML for: ${different.join(', ')}. Compare the files in \`html/\`.`,
        );
    }

    if (raw.config.rounds > 1) {
        const cvs = [...groups.values()].map((runs) => ({ run: runs[0], cv: cv(runs.map((r) => r.rps)) }));
        const worst = cvs.sort((a, b) => b.cv - a.cv)[0];
        const typical = median(cvs.map((entry) => entry.cv));
        push(
            `- Throughput varied between rounds by ${pct(typical)} (coefficient of variation, median over all runs), at most ${pct(worst.cv)} (${worst.run.variant}/${worst.run.scenario}/c=${worst.run.concurrency}). Below about 5%, differences of more than 10% are real.`,
        );
    }

    const loads = raw.conditions.map((condition) => condition.loadavg[0]);
    push(`- Load average (1 min) before and after each variant: ${Math.min(...loads).toFixed(1)} to ${Math.max(...loads).toFixed(1)}.`);

    const power = [...new Set(raw.conditions.map((condition) => condition.power).filter(Boolean))];
    if (power.length) {
        push(`- Power: ${power.join(' / ')}.`);
    }

    const thermal = [...new Set(raw.conditions.map((condition) => condition.thermal).filter(Boolean))];
    if (thermal.length) {
        push(`- Thermal state: ${thermal.join(' / ')}.`);
    }

    push(
        '',
        '## Environment',
        '',
        `| | |`,
        `| --- | --- |`,
        `| Machine | ${env.model ? `${env.model}, ` : ''}${env.cpu}, ${env.cores} cores, ${env.memoryGb} GB |`,
        `| OS | ${env.os} (${env.platform}) |`,
        `| Node | ${env.node} |`,
        `| Rust | ${env.rustc} |`,
        `| Load generator | ${env.wrk} |`,
        `| Inertia / React | ${env.inertia} / ${env.react} |`,
        `| Native SSR bundle | ${int(env.bundleBytes.native / 1024)} KB |`,
        `| Commit | \`${env.commit}\`${env.dirty ? ' (with uncommitted changes)' : ''} |`,
        '',
        '## Pages',
        '',
        '| Scenario | Path | What the components do | HTML |',
        '| --- | --- | --- | ---: |',
        ...raw.pages.map(
            (page) =>
                `| ${page.id} | \`${page.path}\` | ${page.description} | ${raw.verification.native?.[page.id] ? `${int(raw.verification.native[page.id].bytes / 1024)} KB` : '–'} |`,
        ),
        `| mixed | all of the above, in turn | | |`,
        '',
    );

    return lines.join('\n');
}

if (process.argv[1] === import.meta.filename) {
    const file = process.argv[2];

    if (!file) {
        console.error('Usage: node report.mjs <raw.json>');
        process.exit(1);
    }

    const report = renderReport(JSON.parse(readFileSync(file, 'utf8')));
    writeFileSync(join(dirname(file), 'report.md'), report);
    console.log(report);
}
