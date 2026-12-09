import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Star } from 'lucide-react';
import type { ReactNode } from 'react';

import { formatChange } from '@/lib/format';

export function Card({ title, actions, className, children }: {
    title?: string;
    actions?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    return (
        <section className={clsx('rounded-xl border border-zinc-200 bg-white p-5 shadow-xs', className)}>
            {title && (
                <header className="mb-4 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-zinc-700">{title}</h2>
                    {actions}
                </header>
            )}
            {children}
        </section>
    );
}

export function StatCard({ label, value, change, icon }: {
    label: string;
    value: string;
    change: number;
    icon: ReactNode;
}) {
    const positive = change >= 0;

    return (
        <Card>
            <div className="flex items-center justify-between text-sm text-zinc-500">
                {label}
                {icon}
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
            <p className={clsx('mt-1 flex items-center gap-1 text-xs', positive ? 'text-green-600' : 'text-red-600')}>
                {positive ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
                {formatChange(change)} vs. previous 30 days
            </p>
        </Card>
    );
}

const badgeColors: Record<string, string> = {
    paid: 'bg-green-50 text-green-700 ring-green-600/20',
    shipped: 'bg-blue-50 text-blue-700 ring-blue-600/20',
    pending: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    refunded: 'bg-zinc-100 text-zinc-700 ring-zinc-600/20',
    cancelled: 'bg-red-50 text-red-700 ring-red-600/20',
};

export function Badge({ tone, children }: { tone: string; children: ReactNode }) {
    return (
        <span
            className={clsx(
                'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset',
                badgeColors[tone] ?? badgeColors.refunded,
            )}
        >
            {children}
        </span>
    );
}

export function Stars({ rating, size = 'size-4' }: { rating: number; size?: string }) {
    return (
        <span className="inline-flex" aria-label={`${rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((star) => (
                <Star
                    key={star}
                    className={clsx(size, star <= Math.round(rating) ? 'fill-amber-400 text-amber-400' : 'text-zinc-300')}
                    aria-hidden
                />
            ))}
        </span>
    );
}

export function Progress({ value, className }: { value: number; className?: string }) {
    return (
        <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
            <div
                className={clsx('h-full rounded-full', className ?? 'bg-zinc-900')}
                style={{ width: `${Math.min(100, Math.max(0, value * 100)).toFixed(1)}%` }}
            />
        </div>
    );
}
