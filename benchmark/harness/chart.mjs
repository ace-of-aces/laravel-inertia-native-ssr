#!/usr/bin/env node
// Draws the headline results of a run as one compact SVG, for the top of the README. The harness writes one into each
// run's directory. To update the README's from a run:
//
//   node benchmark/harness/chart.mjs benchmark/results/<run>/raw.json [benchmark/summary.svg]

import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

const WIDTH = 960;
const PANEL_WIDTH = 210;
const GUTTER = 24;
const LEFT = 24;
const BAR = 20;
const BAR_GAP = 8;
const LABEL_ROOM = 64;

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);

    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const round = (value) => Math.round(value * 10) / 10;

/** A metric of one variant, scenario and concurrency, across rounds: the median, and the range. */
function measure(raw, variant, scenario, concurrency, metric) {
    const values = raw.runs
        .filter((run) => run.variant === variant && run.scenario === scenario && run.concurrency === concurrency)
        .map(metric);

    return values.length ? { value: median(values), min: Math.min(...values), max: Math.max(...values) } : null;
}

/** The comparisons that matter most, as far as the run has them. */
function panels(raw) {
    const scenario = raw.runs.some((run) => run.scenario === 'mixed') ? 'mixed' : raw.runs[0].scenario;
    const levels = [...new Set(raw.runs.map((run) => run.concurrency))];
    const load = Math.max(...levels);
    const parallel = raw.config.parallel;
    const p50 = (run) => run.latencyUs.percentiles['50'] / 1000;
    const rps = (run) => run.rps;
    const memory = (run) => run.memoryMb;

    const definitions = [
        levels.includes(1) && {
            title: 'Response time, idle server',
            subtitle: 'median, one request at a time',
            node: measure(raw, 'node', scenario, 1, p50),
            native: measure(raw, 'native', scenario, 1, p50),
            format: (value) => `${value.toFixed(2)} ms`,
            lowerIsBetter: true,
        },
        load > 1 && {
            title: 'Throughput, 1 worker',
            subtitle: `requests/s, ${load} connections`,
            node: measure(raw, 'node', scenario, load, rps),
            native: measure(raw, 'native', scenario, load, rps),
            format: (value) => Math.round(value).toLocaleString('en-US'),
        },
        load > 1 && {
            title: `Throughput, ${parallel} workers`,
            subtitle: `requests/s, ${load} connections`,
            node: measure(raw, `node-x${parallel}`, scenario, load, rps),
            native: measure(raw, `native-x${parallel}`, scenario, load, rps),
            format: (value) => Math.round(value).toLocaleString('en-US'),
        },
        // With one worker, what's left after a run depends a lot on when V8 last collected garbage, so the rounds differ
        // widely. With more, that evens out.
        {
            title: 'Memory after load',
            subtitle: `app + Node, ${parallel} workers`,
            node: measure(raw, `node-x${parallel}`, scenario, load, memory),
            native: measure(raw, `native-x${parallel}`, scenario, load, memory),
            format: (value) => `${Math.round(value).toLocaleString('en-US')} MB`,
            lowerIsBetter: true,
            asSavings: true,
        },
    ];

    return definitions.filter((panel) => panel && panel.node && panel.native);
}

/** What the panel says in big: how much better (or worse) native does, and whether that's beyond the noise. */
function headline(panel, rounds) {
    const { node, native } = panel;
    const noisy = rounds > 1 && native.min <= node.max && node.min <= native.max;

    if (panel.asSavings) {
        const savings = 1 - native.value / node.value;

        return { text: savings >= 0 ? `${Math.round(savings * 100)}% less` : `${Math.round(-savings * 100)}% more`, noisy };
    }

    const ratio = panel.lowerIsBetter ? node.value / native.value : native.value / node.value;

    if (panel.lowerIsBetter) {
        return { text: ratio >= 1 ? `${ratio.toFixed(2)}× faster` : `${(1 / ratio).toFixed(2)}× slower`, noisy };
    }

    return { text: ratio >= 1 ? `${ratio.toFixed(2)}× more` : `${ratio.toFixed(2)}× as many`, noisy };
}

/** A horizontal bar from the baseline, square there and rounded at its end. */
function bar(x, y, length, height) {
    const r = Math.min(4, length / 2, height / 2);

    return `M${round(x)},${round(y)}H${round(x + length - r)}A${r},${r} 0 0 1 ${round(x + length)},${round(y + r)}V${round(y + height - r)}A${r},${r} 0 0 1 ${round(x + length - r)},${round(y + height)}H${round(x)}Z`;
}

function describe(env) {
    const machine = env.model?.startsWith('MacBookPro') ? `MacBook Pro, ${env.cpu}` : env.model ?? env.cpu;

    return `${machine}, ${env.cores} cores`;
}

export function renderChart(raw, { reportPath } = {}) {
    const list = panels(raw);
    const rounds = raw.config.rounds;
    const top = 64;
    const height = 252;
    const parts = [];

    list.forEach((panel, index) => {
        const x = LEFT + index * (PANEL_WIDTH + GUTTER);
        const max = Math.max(panel.node.value, panel.native.value);
        const scale = (value) => (value / max) * (PANEL_WIDTH - LABEL_ROOM);
        const { text, noisy } = headline(panel, rounds);
        const barsTop = top + 84;

        parts.push(
            `<text x="${x}" y="${top + 12}" class="title">${escape(panel.title)}</text>`,
            `<text x="${x}" y="${top + 28}" class="secondary">${escape(panel.subtitle)}</text>`,
            `<text x="${x}" y="${top + 62}" class="headline">${escape(text)}${noisy ? `<tspan class="note" dx="6">within noise</tspan>` : ''}</text>`,
        );

        [
            ['node', panel.node],
            ['native', panel.native],
        ].forEach(([variant, measured], row) => {
            const y = barsTop + row * (BAR + BAR_GAP);
            const length = Math.max(2, scale(measured.value));

            parts.push(
                `<path d="${bar(x, y, length, BAR)}" class="${variant}"><title>${variant === 'node' ? 'Node' : 'Native'}: ${escape(panel.format(measured.value))}</title></path>`,
                `<text x="${round(x + length + 6)}" y="${y + BAR / 2 + 4}" class="value">${escape(panel.format(measured.value))}</text>`,
            );
        });

        parts.push(
            `<line x1="${x}" x2="${x}" y1="${barsTop - 4}" y2="${barsTop + 2 * BAR + BAR_GAP + 4}" class="axis"/>`,
        );
    });

    const legendX = WIDTH - LEFT;
    const env = raw.environment;
    const footer = [
        describe(env),
        `${rounds} round${rounds === 1 ? '' : 's'} of ${raw.config.duration} s`,
        'all benchmark pages in turn',
        raw.config.quick ? 'quick run, not for conclusions' : null,
        reportPath ? `details: ${reportPath}` : null,
    ]
        .filter(Boolean)
        .join(' · ');

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="chart-title chart-description">
<title id="chart-title">laravel-inertia-native-ssr vs. Inertia's Node SSR server</title>
<desc id="chart-description">${escape(
        list
            .map((panel) => `${panel.title}: Node ${panel.format(panel.node.value)}, native ${panel.format(panel.native.value)}`)
            .join('. '),
    )}.</desc>
<style>
  svg { font-family: system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  .surface { fill: #ffffff; stroke: rgba(11, 11, 11, 0.10); }
  .heading { fill: #191919; font-size: 17px; font-weight: 600; }
  .title { fill: #191919; font-size: 13px; font-weight: 600; }
  .headline { fill: #191919; font-size: 24px; font-weight: 600; }
  .secondary, .note, .legend, .footer { fill: #666666; }
  .secondary, .legend { font-size: 12px; }
  .note { font-size: 12px; font-weight: 400; }
  .footer { font-size: 11px; }
  .value { fill: #191919; font-size: 12px; font-variant-numeric: tabular-nums; }
  .axis { stroke: #c2c2c2; stroke-width: 1; }
  .native { fill: #257de0; }
  .node { fill: #8f8f8f; }
  @media (prefers-color-scheme: dark) {
    .surface { fill: #191919; stroke: rgba(255, 255, 255, 0.10); }
    .heading, .title, .headline, .value { fill: #efefef; }
    .secondary, .note, .legend, .footer { fill: #9c9c9c; }
    .axis { stroke: #474747; }
    .native { fill: #338ced; }
    .node { fill: #6e6e6e; }
  }
</style>
<rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="10" class="surface"/>
<text x="${LEFT}" y="38" class="heading">Native SSR vs. Inertia's Node SSR server</text>
<g transform="translate(${legendX} 0)">
  <rect x="-196" y="27" width="12" height="12" rx="3" class="node"/>
  <text x="-178" y="37.5" class="legend">Node SSR server</text>
  <rect x="-66" y="27" width="12" height="12" rx="3" class="native"/>
  <text x="-48" y="37.5" class="legend">Native</text>
</g>
${parts.join('\n')}
<text x="${LEFT}" y="${height - 18}" class="footer">${escape(footer)}</text>
</svg>
`;
}

if (process.argv[1] === import.meta.filename) {
    const file = process.argv[2];

    if (!file) {
        console.error('Usage: node chart.mjs <raw.json> [out.svg]');
        process.exit(1);
    }

    const out = resolve(process.argv[3] ?? join(ROOT, 'summary.svg'));
    const reportPath = relative(resolve(ROOT, '..'), join(resolve(file, '..'), 'report.md'));

    writeFileSync(out, renderChart(JSON.parse(readFileSync(file, 'utf8')), { reportPath }));
    console.log(`Wrote ${relative(process.cwd(), out)}`);
}
