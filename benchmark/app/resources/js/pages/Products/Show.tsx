import { Link, useForm, usePage } from '@inertiajs/react';
import clsx from 'clsx';
import { BadgeCheck, Heart, Minus, Plus, Share2, ThumbsUp, Truck } from 'lucide-react';
import { useMemo } from 'react';

import AppLayout from '@/components/AppLayout';
import { Card, Progress, Stars } from '@/components/ui';
import { formatDate, formatMoney, formatNumber, formatRelative, initials } from '@/lib/format';
import { renderMarkdown } from '@/lib/markdown';
import { countBy, groupBy, mean } from '@/lib/stats';
import type { Product, SharedProps } from '@/types';

interface Props {
    product: Product & {
        description: string;
        specs: { group: string; label: string; value: string }[];
        variants: { size: string; color: string; stock: number; sku: string }[];
    };
    reviews: {
        id: number;
        author: string;
        rating: number;
        title: string;
        body: string;
        createdAt: string;
        helpful: number;
        verified: boolean;
    }[];
    related: Product[];
}

export default function ProductsShow({ product, reviews, related }: Props) {
    const { now } = usePage<SharedProps>().props;
    const form = useForm({ size: product.variants[0]?.size ?? 'M', color: product.colors[0], quantity: 1 });

    const description = useMemo(() => renderMarkdown(product.description), [product.description]);

    const ratings = useMemo(() => {
        const counts = countBy(reviews, (review) => String(review.rating));

        return {
            average: mean(reviews.map((review) => review.rating)),
            distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: counts[stars] ?? 0 })),
        };
    }, [reviews]);

    const sortedReviews = useMemo(
        () =>
            [...reviews]
                .sort((a, b) => b.helpful - a.helpful || b.createdAt.localeCompare(a.createdAt))
                .slice(0, 20),
        [reviews],
    );

    const matrix = useMemo(() => {
        const sizes = [...new Set(product.variants.map((variant) => variant.size))];
        const byColor = groupBy(product.variants, (variant) => variant.color);

        return { sizes, rows: [...byColor.entries()] };
    }, [product.variants]);

    const specGroups = useMemo(() => [...groupBy(product.specs, (spec) => spec.group).entries()], [product.specs]);
    const totalStock = product.variants.reduce((sum, variant) => sum + variant.stock, 0);

    return (
        <AppLayout
            title={product.name}
            breadcrumbs={[
                { label: 'Products', href: '/products' },
                { label: product.category, href: `/products?category=${product.category}` },
                { label: product.sku },
            ]}
            actions={
                <div className="flex gap-2">
                    <button className="rounded-md border border-zinc-200 bg-white p-2" aria-label="Save">
                        <Heart className="size-4" />
                    </button>
                    <button className="rounded-md border border-zinc-200 bg-white p-2" aria-label="Share">
                        <Share2 className="size-4" />
                    </button>
                </div>
            }
        >
            <div className="grid gap-8 xl:grid-cols-2">
                <div className="grid grid-cols-4 gap-3">
                    <div className="col-span-4 flex aspect-[4/3] items-center justify-center rounded-xl bg-gradient-to-br from-zinc-100 to-zinc-300 text-7xl font-bold text-zinc-400">
                        {initials(product.name)}
                    </div>
                    {product.colors.concat(product.colors).slice(0, 4).map((color, i) => (
                        <div key={i} className="aspect-square rounded-lg bg-zinc-100 ring-1 ring-zinc-200" title={color} />
                    ))}
                </div>

                <div>
                    <div className="flex items-center gap-2 text-sm text-zinc-500">
                        <Stars rating={ratings.average} />
                        {ratings.average.toFixed(1)} · {formatNumber(product.reviewCount)} reviews
                    </div>
                    <p className="mt-4 flex items-baseline gap-3">
                        <span className="text-3xl font-semibold">{formatMoney(product.price)}</span>
                        {product.compareAtPrice && (
                            <span className="text-lg text-zinc-400 line-through">
                                {formatMoney(product.compareAtPrice)}
                            </span>
                        )}
                    </p>
                    <form className="mt-6 space-y-5" onSubmit={(event) => event.preventDefault()}>
                        <fieldset>
                            <legend className="mb-2 text-sm font-medium">Color</legend>
                            <div className="flex gap-2">
                                {product.colors.map((color) => (
                                    <button
                                        key={color}
                                        type="button"
                                        onClick={() => form.setData('color', color)}
                                        className={clsx(
                                            'rounded-md border px-3 py-1.5 text-sm capitalize',
                                            form.data.color === color ? 'border-zinc-900' : 'border-zinc-200',
                                        )}
                                    >
                                        {color}
                                    </button>
                                ))}
                            </div>
                        </fieldset>
                        <fieldset>
                            <legend className="mb-2 text-sm font-medium">Size</legend>
                            <div className="flex gap-2">
                                {matrix.sizes.map((size) => {
                                    const variant = product.variants.find(
                                        (v) => v.size === size && v.color === form.data.color,
                                    );

                                    return (
                                        <button
                                            key={size}
                                            type="button"
                                            disabled={!variant || variant.stock === 0}
                                            onClick={() => form.setData('size', size)}
                                            className={clsx(
                                                'w-12 rounded-md border py-1.5 text-sm disabled:opacity-40',
                                                form.data.size === size ? 'border-zinc-900' : 'border-zinc-200',
                                            )}
                                        >
                                            {size}
                                        </button>
                                    );
                                })}
                            </div>
                        </fieldset>
                        <div className="flex gap-3">
                            <div className="flex items-center rounded-md border border-zinc-200">
                                <button type="button" className="p-2" aria-label="Fewer">
                                    <Minus className="size-4" />
                                </button>
                                <span className="w-8 text-center">{form.data.quantity}</span>
                                <button type="button" className="p-2" aria-label="More">
                                    <Plus className="size-4" />
                                </button>
                            </div>
                            <button className="flex-1 rounded-md bg-zinc-900 py-2.5 font-medium text-white">
                                Add to cart · {formatMoney(product.price * form.data.quantity)}
                            </button>
                        </div>
                        <p className="flex items-center gap-2 text-sm text-zinc-600">
                            <Truck className="size-4" /> {formatNumber(totalStock)} in stock · ships in 1–2 days
                        </p>
                    </form>
                    <article
                        className="prose prose-zinc mt-8 max-w-none text-sm"
                        dangerouslySetInnerHTML={{ __html: description.html }}
                    />
                </div>
            </div>

            <div className="mt-8 grid gap-6 xl:grid-cols-2">
                <Card title="Specifications">
                    {specGroups.map(([group, specs]) => (
                        <dl key={group} className="mb-4 text-sm">
                            <dt className="mb-1 font-medium">{group}</dt>
                            {specs.map((spec) => (
                                <dd key={spec.label} className="flex justify-between border-b border-zinc-100 py-1">
                                    <span className="text-zinc-500 capitalize">{spec.label}</span>
                                    <span className="tabular-nums">{spec.value}</span>
                                </dd>
                            ))}
                        </dl>
                    ))}
                </Card>
                <Card title="Stock by variant">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-xs text-zinc-500">
                                <th className="text-left">Color</th>
                                {matrix.sizes.map((size) => (
                                    <th key={size}>{size}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {matrix.rows.map(([color, variants]) => (
                                <tr key={color} className="border-t border-zinc-100">
                                    <td className="py-1.5 capitalize">{color}</td>
                                    {variants.map((variant) => (
                                        <td
                                            key={variant.sku}
                                            title={variant.sku}
                                            className={clsx(
                                                'text-center tabular-nums',
                                                variant.stock === 0 && 'text-red-600',
                                                variant.stock > 0 && variant.stock < 5 && 'text-amber-600',
                                            )}
                                        >
                                            {variant.stock}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Card>
            </div>

            <Card title="Customer reviews" className="mt-6">
                <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
                    <div className="space-y-2 text-sm">
                        <p className="text-4xl font-semibold">{ratings.average.toFixed(1)}</p>
                        <Stars rating={ratings.average} />
                        {ratings.distribution.map(({ stars, count }) => (
                            <div key={stars} className="flex items-center gap-2">
                                <span className="w-3">{stars}</span>
                                <div className="flex-1">
                                    <Progress value={count / reviews.length} className="bg-amber-400" />
                                </div>
                                <span className="w-6 text-right text-zinc-500 tabular-nums">{count}</span>
                            </div>
                        ))}
                    </div>
                    <ul className="divide-y divide-zinc-100">
                        {sortedReviews.map((review) => (
                            <li key={review.id} className="py-4">
                                <div className="flex items-center gap-2 text-sm">
                                    <Stars rating={review.rating} size="size-3" />
                                    <span className="font-medium">{review.title}</span>
                                </div>
                                <p className="mt-1 text-xs text-zinc-500">
                                    {review.author}
                                    {review.verified && (
                                        <span className="ml-1 inline-flex items-center gap-0.5 text-green-600">
                                            <BadgeCheck className="size-3" /> Verified purchase
                                        </span>
                                    )}{' '}
                                    · <time dateTime={review.createdAt}>{formatDate(review.createdAt)}</time> (
                                    {formatRelative(review.createdAt, now)})
                                </p>
                                <p className="mt-2 text-sm text-zinc-700">{review.body}</p>
                                <button className="mt-2 inline-flex items-center gap-1 text-xs text-zinc-500">
                                    <ThumbsUp className="size-3" /> Helpful ({review.helpful})
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            </Card>

            <h2 className="mt-8 mb-4 text-lg font-semibold">More in {product.category}</h2>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {related.map((item) => (
                    <li key={item.id}>
                        <Link href={`/products/${item.id}`} className="block rounded-xl border border-zinc-200 bg-white p-4">
                            <p className="font-medium">{item.name}</p>
                            <p className="text-sm text-zinc-500">{formatMoney(item.price)}</p>
                            <Stars rating={item.rating} size="size-3" />
                        </Link>
                    </li>
                ))}
            </ul>
        </AppLayout>
    );
}
