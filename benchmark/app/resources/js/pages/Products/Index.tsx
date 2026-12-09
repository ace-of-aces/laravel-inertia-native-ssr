import { Link, router } from '@inertiajs/react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, SlidersHorizontal, Tag } from 'lucide-react';
import { useMemo } from 'react';

import AppLayout from '@/components/AppLayout';
import { Card, Stars } from '@/components/ui';
import { formatMoney, formatNumber, formatPercent } from '@/lib/format';
import { countBy, percentile } from '@/lib/stats';
import type { Product } from '@/types';

interface Props {
    products: Product[];
    filters: { q: string; category: string | null; sort: string; page: number };
}

const PER_PAGE = 24;

const sorts: Record<string, { label: string; compare: (a: Product, b: Product) => number }> = {
    featured: {
        label: 'Featured',
        compare: (a, b) => Number(b.featured) - Number(a.featured) || b.reviewCount - a.reviewCount,
    },
    'price-asc': { label: 'Price: low to high', compare: (a, b) => a.price - b.price },
    'price-desc': { label: 'Price: high to low', compare: (a, b) => b.price - a.price },
    rating: { label: 'Top rated', compare: (a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount },
    newest: { label: 'Newest', compare: (a, b) => b.createdAt.localeCompare(a.createdAt) },
    name: { label: 'Name', compare: (a, b) => a.name.localeCompare(b.name, 'en') },
};

const swatches: Record<string, string> = {
    black: '#18181b',
    white: '#fafafa',
    silver: '#d4d4d8',
    navy: '#1e3a8a',
    red: '#dc2626',
    green: '#16a34a',
    sand: '#d6c6a5',
    graphite: '#52525b',
};

function href(filters: Props['filters'], changes: Partial<Props['filters']>) {
    const params = new URLSearchParams();

    for (const [key, value] of Object.entries({ ...filters, ...changes })) {
        if (value !== null && value !== '' && !(key === 'page' && value === 1) && !(key === 'sort' && value === 'featured')) {
            params.set(key, String(value));
        }
    }

    const query = params.toString();

    return query ? `/products?${query}` : '/products';
}

export default function ProductsIndex({ products, filters }: Props) {
    const search = filters.q.trim().toLowerCase();

    const matching = useMemo(
        () =>
            products.filter(
                (product) =>
                    search === '' ||
                    product.name.toLowerCase().includes(search) ||
                    product.sku.toLowerCase().includes(search) ||
                    product.tags.some((tag) => tag.includes(search)),
            ),
        [products, search],
    );

    const categories = useMemo(() => countBy(matching, (product) => product.category), [matching]);
    const tags = useMemo(() => countBy(matching, (product) => product.tags), [matching]);

    const filtered = useMemo(() => {
        const list = filters.category ? matching.filter((product) => product.category === filters.category) : matching;

        return [...list].sort((sorts[filters.sort] ?? sorts.featured).compare);
    }, [matching, filters.category, filters.sort]);

    const priceStats = useMemo(() => {
        const prices = filtered.map((product) => product.price);
        const buckets = Array.from({ length: 10 }, () => 0);
        const max = Math.max(...prices, 1);

        prices.forEach((price) => buckets[Math.min(9, Math.floor((price / max) * 10))]++);

        return { median: percentile(prices, 0.5), p90: percentile(prices, 0.9), buckets, max };
    }, [filtered]);

    const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    const page = Math.min(filters.page, pages);
    const visible = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    const highest = Math.max(...priceStats.buckets, 1);

    return (
        <AppLayout
            title="Products"
            breadcrumbs={[{ label: 'Catalog', href: '/products' }, { label: 'Products' }]}
            actions={
                <select
                    defaultValue={filters.sort}
                    onChange={(event) => router.get(href(filters, { sort: event.target.value, page: 1 }))}
                    className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm"
                >
                    {Object.entries(sorts).map(([value, sort]) => (
                        <option key={value} value={value}>
                            {sort.label}
                        </option>
                    ))}
                </select>
            }
        >
            <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
                <aside className="space-y-6">
                    <Card title="Categories" actions={<SlidersHorizontal className="size-4 text-zinc-400" />}>
                        <ul className="space-y-1 text-sm">
                            <li>
                                <Link
                                    href={href(filters, { category: null, page: 1 })}
                                    className={clsx('flex justify-between', !filters.category && 'font-semibold')}
                                >
                                    All <span className="text-zinc-400">{matching.length}</span>
                                </Link>
                            </li>
                            {Object.entries(categories)
                                .sort(([a], [b]) => a.localeCompare(b))
                                .map(([category, count]) => (
                                    <li key={category}>
                                        <Link
                                            href={href(filters, { category, page: 1 })}
                                            className={clsx(
                                                'flex justify-between',
                                                filters.category === category && 'font-semibold',
                                            )}
                                        >
                                            {category} <span className="text-zinc-400">{count}</span>
                                        </Link>
                                    </li>
                                ))}
                        </ul>
                    </Card>
                    <Card title="Prices">
                        <div className="flex h-16 items-end gap-1">
                            {priceStats.buckets.map((count, i) => (
                                <div
                                    key={i}
                                    className="flex-1 rounded-t bg-zinc-300"
                                    style={{ height: `${(count / highest) * 100}%` }}
                                />
                            ))}
                        </div>
                        <p className="mt-2 text-xs text-zinc-500">
                            Median {formatMoney(priceStats.median)} · 90% under {formatMoney(priceStats.p90)}
                        </p>
                    </Card>
                    <Card title="Tags">
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(tags)
                                .sort(([, a], [, b]) => b - a)
                                .map(([tag, count]) => (
                                    <Link
                                        key={tag}
                                        href={href(filters, { q: tag, page: 1 })}
                                        className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-xs"
                                    >
                                        <Tag className="size-3" /> {tag} ({count})
                                    </Link>
                                ))}
                        </div>
                    </Card>
                </aside>

                <div>
                    <p className="mb-4 text-sm text-zinc-500">
                        Showing {formatNumber(visible.length)} of {formatNumber(filtered.length)} products
                        {filters.q && <> matching “{filters.q}”</>}
                    </p>
                    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                        {visible.map((product) => {
                            const discount = product.compareAtPrice
                                ? 1 - product.price / product.compareAtPrice
                                : 0;

                            return (
                                <li key={product.id} className="rounded-xl border border-zinc-200 bg-white p-4">
                                    <Link href={`/products/${product.id}`} className="block">
                                        <div className="relative mb-3 flex aspect-square items-center justify-center rounded-lg bg-gradient-to-br from-zinc-100 to-zinc-200 text-3xl font-bold text-zinc-400">
                                            {product.name.split(' ').at(-1)?.[0]}
                                            {discount > 0 && (
                                                <span className="absolute top-2 left-2 rounded bg-red-600 px-1.5 py-0.5 text-xs text-white">
                                                    −{formatPercent(discount)}
                                                </span>
                                            )}
                                            {product.featured && (
                                                <span className="absolute top-2 right-2 rounded bg-zinc-900 px-1.5 py-0.5 text-xs text-white">
                                                    Featured
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-zinc-500">
                                            {product.category} · {product.sku}
                                        </p>
                                        <h3 className="font-medium">{product.name}</h3>
                                    </Link>
                                    <div className="mt-1 flex items-center gap-1 text-xs text-zinc-500">
                                        <Stars rating={product.rating} size="size-3" />
                                        {product.rating.toFixed(1)} ({formatNumber(product.reviewCount)})
                                    </div>
                                    <div className="mt-2 flex items-baseline gap-2">
                                        <span className="font-semibold">{formatMoney(product.price)}</span>
                                        {product.compareAtPrice && (
                                            <span className="text-sm text-zinc-400 line-through">
                                                {formatMoney(product.compareAtPrice)}
                                            </span>
                                        )}
                                    </div>
                                    <div className="mt-3 flex items-center justify-between">
                                        <div className="flex gap-1">
                                            {product.colors.map((color) => (
                                                <span
                                                    key={color}
                                                    title={color}
                                                    className="size-4 rounded-full ring-1 ring-zinc-300"
                                                    style={{ backgroundColor: swatches[color] }}
                                                />
                                            ))}
                                        </div>
                                        <span
                                            className={clsx(
                                                'text-xs',
                                                product.stock === 0
                                                    ? 'text-red-600'
                                                    : product.stock < 20
                                                      ? 'text-amber-600'
                                                      : 'text-green-600',
                                            )}
                                        >
                                            {product.stock === 0
                                                ? 'Out of stock'
                                                : product.stock < 20
                                                  ? `Only ${product.stock} left`
                                                  : 'In stock'}
                                        </span>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    <nav className="mt-6 flex items-center justify-center gap-1 text-sm">
                        <Link
                            href={href(filters, { page: Math.max(1, page - 1) })}
                            className="rounded-md p-2 hover:bg-zinc-100"
                        >
                            <ChevronLeft className="size-4" aria-label="Previous" />
                        </Link>
                        {Array.from({ length: pages }, (_, i) => i + 1).map((number) => (
                            <Link
                                key={number}
                                href={href(filters, { page: number })}
                                className={clsx(
                                    'rounded-md px-3 py-1.5',
                                    number === page ? 'bg-zinc-900 text-white' : 'hover:bg-zinc-100',
                                )}
                            >
                                {number}
                            </Link>
                        ))}
                        <Link
                            href={href(filters, { page: Math.min(pages, page + 1) })}
                            className="rounded-md p-2 hover:bg-zinc-100"
                        >
                            <ChevronRight className="size-4" aria-label="Next" />
                        </Link>
                    </nav>
                </div>
            </div>
        </AppLayout>
    );
}
