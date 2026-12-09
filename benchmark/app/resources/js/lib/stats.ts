// The number crunching that dashboards and reports do in their components.

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export const mean = (values: number[]) => (values.length === 0 ? 0 : sum(values) / values.length);

export function change(current: number, previous: number): number {
    return previous === 0 ? 0 : (current - previous) / previous;
}

export function movingAverage(values: number[], window: number): number[] {
    const result: number[] = [];
    let running = 0;

    values.forEach((value, index) => {
        running += value;

        if (index >= window) {
            running -= values[index - window];
        }

        result.push(running / Math.min(index + 1, window));
    });

    return result;
}

export function percentile(values: number[], p: number): number {
    if (values.length === 0) {
        return 0;
    }

    const sorted = [...values].sort((a, b) => a - b);
    const rank = (sorted.length - 1) * p;
    const low = Math.floor(rank);
    const high = Math.ceil(rank);

    return sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
}

export function standardDeviation(values: number[]): number {
    const average = mean(values);

    return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

export function groupBy<T, K extends string | number>(items: T[], key: (item: T) => K): Map<K, T[]> {
    const groups = new Map<K, T[]>();

    for (const item of items) {
        const group = key(item);
        const list = groups.get(group);

        if (list) {
            list.push(item);
        } else {
            groups.set(group, [item]);
        }
    }

    return groups;
}

export function countBy<T>(items: T[], key: (item: T) => string | string[]): Record<string, number> {
    const counts: Record<string, number> = {};

    for (const item of items) {
        const keys = key(item);

        for (const k of Array.isArray(keys) ? keys : [keys]) {
            counts[k] = (counts[k] ?? 0) + 1;
        }
    }

    return counts;
}

export function linearScale([d0, d1]: [number, number], [r0, r1]: [number, number]) {
    const span = d1 - d0 || 1;

    return (value: number) => r0 + ((value - d0) / span) * (r1 - r0);
}

/** Round axis ticks, like d3's `ticks()`. */
export function niceTicks(min: number, max: number, count = 5): number[] {
    const span = max - min || 1;
    const step0 = span / count;
    const magnitude = 10 ** Math.floor(Math.log10(step0));
    const residual = step0 / magnitude;
    const step = (residual >= 5 ? 10 : residual >= 2 ? 5 : residual >= 1 ? 2 : 1) * magnitude;
    const ticks: number[] = [];

    for (let tick = Math.ceil(min / step) * step; tick <= max + step / 2; tick += step) {
        ticks.push(Math.round(tick * 1e6) / 1e6);
    }

    return ticks;
}

/** A color between two, for heatmaps. */
export function interpolateColor(from: [number, number, number], to: [number, number, number], t: number): string {
    const clamped = Math.max(0, Math.min(1, t));
    const [r, g, b] = from.map((channel, i) => Math.round(channel + (to[i] - channel) * clamped));

    return `rgb(${r} ${g} ${b})`;
}
