import { Link, usePage } from '@inertiajs/react';
import { DollarSign, Eye, RotateCcw, ShoppingCart } from 'lucide-react';
import { useMemo } from 'react';

import AppLayout from '@/components/AppLayout';
import { BarChart, LineChart, Sparkline } from '@/components/charts';
import { Badge, Card, Progress, StatCard } from '@/components/ui';
import {
    formatCompact,
    formatCompactMoney,
    formatMoney,
    formatNumber,
    formatPercent,
    formatRelative,
    formatShortDate,
    initials,
} from '@/lib/format';
import { change, groupBy, mean, movingAverage, sum } from '@/lib/stats';
import type { Order, Product, SharedProps } from '@/types';

interface Day {
    date: string;
    visitors: number;
    orders: number;
    revenue: number;
    refunds: number;
}

interface Props {
    series: Day[];
    orders: Order[];
    topProducts: (Product & { unitsSold: number; trend: number[] })[];
    activity: { id: number; actor: string; action: string; subject: string; createdAt: string }[];
    goals: { label: string; current: number; target: number; unit: 'money' | 'count' | 'percent' }[];
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function totals(days: Day[]) {
    const revenue = sum(days.map((day) => day.revenue));
    const orders = sum(days.map((day) => day.orders));
    const visitors = sum(days.map((day) => day.visitors));

    return {
        revenue,
        orders,
        visitors,
        refunds: sum(days.map((day) => day.refunds)),
        conversion: orders / visitors,
        averageOrder: revenue / orders,
    };
}

export default function Dashboard({ series, orders, topProducts, activity, goals }: Props) {
    const { now } = usePage<SharedProps>().props;

    const kpis = useMemo(() => {
        const current = totals(series.slice(-30));
        const previous = totals(series.slice(-60, -30));

        return { current, previous };
    }, [series]);

    const chart = useMemo(() => {
        const recent = series.slice(-90);
        const revenue = recent.map((day) => day.revenue);

        return {
            labels: recent.map((day) => formatShortDate(day.date)),
            revenue,
            average: movingAverage(revenue, 7),
            lastYear: revenue.map((value, i) => value * (0.72 + 0.08 * Math.sin(i / 9))),
        };
    }, [series]);

    const byWeekday = useMemo(() => {
        const groups = groupBy(series, (day) => new Date(day.date).getUTCDay());

        return weekdays.map((label, index) => ({
            label,
            value: Math.round(mean((groups.get(index) ?? []).map((day) => day.orders))),
        }));
    }, [series]);

    const ordersByStatus = useMemo(() => {
        const groups = groupBy(orders, (order) => order.status);

        return [...groups.entries()]
            .map(([status, list]) => ({ status, count: list.length, total: sum(list.map((order) => order.total)) }))
            .sort((a, b) => b.total - a.total);
    }, [orders]);

    const ranked = useMemo(
        () => [...topProducts].sort((a, b) => b.unitsSold * b.price - a.unitsSold * a.price),
        [topProducts],
    );

    const { current, previous } = kpis;

    return (
        <AppLayout title="Dashboard" breadcrumbs={[{ label: 'Home' }, { label: 'Dashboard' }]}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                    label="Revenue"
                    value={formatCompactMoney(current.revenue)}
                    change={change(current.revenue, previous.revenue)}
                    icon={<DollarSign className="size-4" />}
                />
                <StatCard
                    label="Orders"
                    value={formatNumber(current.orders)}
                    change={change(current.orders, previous.orders)}
                    icon={<ShoppingCart className="size-4" />}
                />
                <StatCard
                    label="Conversion"
                    value={formatPercent(current.conversion)}
                    change={change(current.conversion, previous.conversion)}
                    icon={<Eye className="size-4" />}
                />
                <StatCard
                    label="Refunds"
                    value={formatCompactMoney(current.refunds)}
                    change={change(current.refunds, previous.refunds)}
                    icon={<RotateCcw className="size-4" />}
                />
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-3">
                <Card title="Revenue, last 90 days" className="xl:col-span-2">
                    <LineChart
                        labels={chart.labels}
                        formatValue={formatCompactMoney}
                        series={[
                            { label: 'Revenue', values: chart.revenue, color: '#2563eb', area: true },
                            { label: '7-day average', values: chart.average, color: '#18181b' },
                            { label: 'Last year', values: chart.lastYear, color: '#a1a1aa', dashed: true },
                        ]}
                    />
                    <p className="mt-2 text-xs text-zinc-500">
                        Average order {formatMoney(current.averageOrder)} · {formatCompact(current.visitors)} visitors
                    </p>
                </Card>
                <Card title="Orders by weekday">
                    <BarChart bars={byWeekday} />
                    <ul className="mt-4 space-y-2 text-sm">
                        {ordersByStatus.map((row) => (
                            <li key={row.status} className="flex items-center justify-between">
                                <Badge tone={row.status}>{row.status}</Badge>
                                <span className="tabular-nums text-zinc-600">
                                    {row.count} · {formatMoney(row.total)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </Card>
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-3">
                <Card title="Recent orders" className="xl:col-span-2" actions={<Link href="/">View all</Link>}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="text-xs text-zinc-500 uppercase">
                                <tr>
                                    <th className="py-2">Order</th>
                                    <th>Customer</th>
                                    <th>Items</th>
                                    <th>Status</th>
                                    <th className="text-right">Total</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-100">
                                {orders.map((order) => (
                                    <tr key={order.id}>
                                        <td className="py-2.5">
                                            <p className="font-medium">{order.number}</p>
                                            <p className="text-xs text-zinc-500">
                                                {formatRelative(order.createdAt, now)} · {order.channel}
                                            </p>
                                        </td>
                                        <td>
                                            <div className="flex items-center gap-2">
                                                <span className="flex size-7 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-semibold">
                                                    {initials(order.customer.name)}
                                                </span>
                                                <div>
                                                    <p>{order.customer.name}</p>
                                                    <p className="text-xs text-zinc-500">{order.customer.email}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="text-zinc-600">
                                            {order.items
                                                .map((item) => `${item.quantity}× ${item.name}`)
                                                .join(', ')}
                                        </td>
                                        <td>
                                            <Badge tone={order.status}>{order.status}</Badge>
                                        </td>
                                        <td className="text-right font-medium tabular-nums">
                                            {formatMoney(order.total)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
                <div className="space-y-6">
                    <Card title="Goals">
                        <ul className="space-y-4 text-sm">
                            {goals.map((goal) => {
                                const format = (value: number) =>
                                    goal.unit === 'money'
                                        ? formatCompactMoney(value)
                                        : goal.unit === 'percent'
                                          ? `${value}%`
                                          : formatNumber(value);

                                return (
                                    <li key={goal.label}>
                                        <div className="mb-1 flex justify-between">
                                            <span>{goal.label}</span>
                                            <span className="text-zinc-500 tabular-nums">
                                                {format(goal.current)} / {format(goal.target)}
                                            </span>
                                        </div>
                                        <Progress
                                            value={goal.current / goal.target}
                                            className={goal.current >= goal.target ? 'bg-green-500' : undefined}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                    <Card title="Activity">
                        <ol className="space-y-3 text-sm">
                            {activity.slice(0, 12).map((event) => (
                                <li key={event.id} className="flex gap-2">
                                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-zinc-400" />
                                    <p>
                                        <span className="font-medium">{event.actor}</span> {event.action}{' '}
                                        <span className="font-medium">{event.subject}</span>
                                        <span className="block text-xs text-zinc-500">
                                            {formatRelative(event.createdAt, now)}
                                        </span>
                                    </p>
                                </li>
                            ))}
                        </ol>
                    </Card>
                </div>
            </div>

            <Card title="Top products" className="mt-6">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {ranked.map((product, index) => {
                        const trendChange = change(
                            mean(product.trend.slice(-7)),
                            mean(product.trend.slice(0, 7)),
                        );

                        return (
                            <Link
                                key={product.id}
                                href={`/products/${product.id}`}
                                className="flex items-center gap-3 rounded-lg border border-zinc-100 p-3"
                            >
                                <span className="text-xs text-zinc-400 tabular-nums">#{index + 1}</span>
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium">{product.name}</p>
                                    <p className="text-xs text-zinc-500">
                                        {formatNumber(product.unitsSold)} sold ·{' '}
                                        {formatCompactMoney(product.unitsSold * product.price)}
                                    </p>
                                </div>
                                <Sparkline values={product.trend} color={trendChange >= 0 ? '#16a34a' : '#dc2626'} />
                            </Link>
                        );
                    })}
                </div>
            </Card>
        </AppLayout>
    );
}
