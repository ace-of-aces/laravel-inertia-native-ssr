import { useMemo } from 'react';

import AppLayout from '@/components/AppLayout';
import { Donut, LineChart } from '@/components/charts';
import { Card, Progress } from '@/components/ui';
import { formatCompactMoney, formatMoney, formatMonth, formatNumber, formatPercent, formatShortDate } from '@/lib/format';
import { groupBy, interpolateColor, percentile, standardDeviation, sum } from '@/lib/stats';

interface Line {
    id: number;
    date: string;
    region: string;
    channel: string;
    category: string;
    rep: string;
    units: number;
    revenue: number;
    cost: number;
}

interface Props {
    lines: Line[];
    targets: { region: string; target: number }[];
}

const channelColors = ['#2563eb', '#16a34a', '#f59e0b', '#db2777'];

export default function ReportsSales({ lines, targets }: Props) {
    const report = useMemo(() => {
        const months = [...new Set(lines.map((line) => line.date.slice(0, 7)))].sort();
        const regions = [...new Set(lines.map((line) => line.region))].sort();
        const cells = new Map<string, number>();

        for (const line of lines) {
            const key = `${line.date.slice(0, 7)}|${line.region}`;
            cells.set(key, (cells.get(key) ?? 0) + line.revenue);
        }

        const values = [...cells.values()];
        const max = Math.max(...values);
        const monthTotals = months.map((month) => sum(regions.map((region) => cells.get(`${month}|${region}`) ?? 0)));
        const regionTotals = regions.map((region) => sum(months.map((month) => cells.get(`${month}|${region}`) ?? 0)));

        return { months, regions, cells, max, monthTotals, regionTotals };
    }, [lines]);

    const summary = useMemo(() => {
        const revenue = sum(lines.map((line) => line.revenue));
        const cost = sum(lines.map((line) => line.cost));
        const values = lines.map((line) => line.revenue);

        return {
            revenue,
            cost,
            margin: (revenue - cost) / revenue,
            units: sum(lines.map((line) => line.units)),
            median: percentile(values, 0.5),
            p90: percentile(values, 0.9),
            p99: percentile(values, 0.99),
            deviation: standardDeviation(values),
        };
    }, [lines]);

    const reps = useMemo(
        () =>
            [...groupBy(lines, (line) => line.rep).entries()]
                .map(([rep, list]) => {
                    const revenue = sum(list.map((line) => line.revenue));

                    return {
                        rep,
                        deals: list.length,
                        revenue,
                        margin: (revenue - sum(list.map((line) => line.cost))) / revenue,
                    };
                })
                .sort((a, b) => b.revenue - a.revenue)
                .slice(0, 12),
        [lines],
    );

    const channels = useMemo(
        () =>
            [...groupBy(lines, (line) => line.channel).entries()]
                .map(([label, list], i) => ({
                    label,
                    value: sum(list.map((line) => line.revenue)),
                    color: channelColors[i % channelColors.length],
                }))
                .sort((a, b) => b.value - a.value),
        [lines],
    );

    const categories = useMemo(
        () =>
            [...groupBy(lines, (line) => line.category).entries()]
                .map(([category, list]) => {
                    const byMonth = groupBy(list, (line) => line.date.slice(0, 7));
                    const recent = sum((byMonth.get(report.months.at(-1) ?? '') ?? []).map((line) => line.revenue));
                    const before = sum((byMonth.get(report.months.at(-2) ?? '') ?? []).map((line) => line.revenue));

                    return {
                        category,
                        revenue: sum(list.map((line) => line.revenue)),
                        units: sum(list.map((line) => line.units)),
                        momentum: before === 0 ? 0 : (recent - before) / before,
                    };
                })
                .sort((a, b) => b.revenue - a.revenue),
        [lines, report.months],
    );

    const largest = useMemo(() => [...lines].sort((a, b) => b.revenue - a.revenue).slice(0, 40), [lines]);

    return (
        <AppLayout title="Sales report" breadcrumbs={[{ label: 'Reports' }, { label: 'Sales, last 12 months' }]}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                    ['Revenue', formatCompactMoney(summary.revenue)],
                    ['Gross margin', formatPercent(summary.margin)],
                    ['Units', formatNumber(summary.units)],
                    ['Median deal · p90 · p99', `${formatCompactMoney(summary.median)} · ${formatCompactMoney(summary.p90)} · ${formatCompactMoney(summary.p99)}`],
                ].map(([label, value]) => (
                    <Card key={label}>
                        <p className="text-sm text-zinc-500">{label}</p>
                        <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
                    </Card>
                ))}
            </div>

            <Card title="Revenue by month" className="mt-6">
                <LineChart
                    labels={report.months.map((month) => formatMonth(`${month}-01`))}
                    formatValue={formatCompactMoney}
                    series={[{ label: 'Revenue', values: report.monthTotals, color: '#2563eb', area: true }]}
                    height={200}
                />
            </Card>

            <Card title="Revenue by region and month" className="mt-6">
                <div className="overflow-x-auto">
                    <table className="w-full text-xs tabular-nums">
                        <thead>
                            <tr className="text-zinc-500">
                                <th className="py-2 text-left">Region</th>
                                {report.months.map((month) => (
                                    <th key={month} className="px-1 font-medium">
                                        {formatMonth(`${month}-01`)}
                                    </th>
                                ))}
                                <th className="text-right">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {report.regions.map((region, r) => (
                                <tr key={region}>
                                    <td className="py-1 pr-2 whitespace-nowrap">{region}</td>
                                    {report.months.map((month) => {
                                        const value = report.cells.get(`${month}|${region}`) ?? 0;

                                        return (
                                            <td
                                                key={month}
                                                className="px-1 py-1 text-center"
                                                style={{
                                                    backgroundColor: interpolateColor([239, 246, 255], [29, 78, 216], value / report.max),
                                                    color: value / report.max > 0.55 ? 'white' : undefined,
                                                }}
                                            >
                                                {formatCompactMoney(value)}
                                            </td>
                                        );
                                    })}
                                    <td className="pl-2 text-right font-medium">{formatCompactMoney(report.regionTotals[r])}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>

            <div className="mt-6 grid gap-6 xl:grid-cols-3">
                <Card title="Targets">
                    <ul className="space-y-4 text-sm">
                        {targets.map((target) => {
                            const index = report.regions.indexOf(target.region);
                            const actual = report.regionTotals[index] ?? 0;

                            return (
                                <li key={target.region}>
                                    <div className="mb-1 flex justify-between">
                                        <span>{target.region}</span>
                                        <span className="text-zinc-500">{formatPercent(actual / target.target)}</span>
                                    </div>
                                    <Progress
                                        value={actual / target.target}
                                        className={actual >= target.target ? 'bg-green-500' : 'bg-blue-600'}
                                    />
                                </li>
                            );
                        })}
                    </ul>
                </Card>
                <Card title="Channels">
                    <div className="flex items-center gap-6">
                        <Donut slices={channels} />
                        <ul className="space-y-2 text-sm">
                            {channels.map((channel) => (
                                <li key={channel.label} className="flex items-center gap-2">
                                    <span className="size-2.5 rounded-full" style={{ backgroundColor: channel.color }} />
                                    {channel.label}
                                    <span className="text-zinc-500">{formatPercent(channel.value / summary.revenue)}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                </Card>
                <Card title="Categories">
                    <ul className="space-y-2 text-sm">
                        {categories.map((category) => (
                            <li key={category.category} className="flex justify-between">
                                <span>{category.category}</span>
                                <span className="tabular-nums">
                                    {formatCompactMoney(category.revenue)}{' '}
                                    <span className={category.momentum >= 0 ? 'text-green-600' : 'text-red-600'}>
                                        {category.momentum >= 0 ? '▲' : '▼'} {formatPercent(Math.abs(category.momentum))}
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </Card>
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
                <Card title="Top reps">
                    <table className="w-full text-sm">
                        <thead className="text-xs text-zinc-500">
                            <tr>
                                <th className="py-1 text-left">Rep</th>
                                <th className="text-right">Deals</th>
                                <th className="text-right">Revenue</th>
                                <th className="text-right">Margin</th>
                            </tr>
                        </thead>
                        <tbody className="tabular-nums">
                            {reps.map((rep) => (
                                <tr key={rep.rep} className="border-t border-zinc-100">
                                    <td className="py-1.5">{rep.rep}</td>
                                    <td className="text-right">{rep.deals}</td>
                                    <td className="text-right">{formatMoney(rep.revenue)}</td>
                                    <td className="text-right">{formatPercent(rep.margin)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Card>
                <Card title="Largest deals">
                    <table className="w-full text-sm">
                        <thead className="text-xs text-zinc-500">
                            <tr>
                                <th className="py-1 text-left">Date</th>
                                <th className="text-left">Region</th>
                                <th className="text-left">Category</th>
                                <th className="text-right">Units</th>
                                <th className="text-right">Revenue</th>
                            </tr>
                        </thead>
                        <tbody className="tabular-nums">
                            {largest.map((line) => (
                                <tr key={line.id} className="border-t border-zinc-100">
                                    <td className="py-1.5">{formatShortDate(line.date)}</td>
                                    <td>{line.region}</td>
                                    <td>{line.category}</td>
                                    <td className="text-right">{line.units}</td>
                                    <td className="text-right">{formatMoney(line.revenue)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Card>
            </div>
        </AppLayout>
    );
}
