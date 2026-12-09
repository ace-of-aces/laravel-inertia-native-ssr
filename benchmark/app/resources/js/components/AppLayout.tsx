import { Head, Link, usePage } from '@inertiajs/react';
import clsx from 'clsx';
import {
    Bell,
    ChartColumn,
    ChevronRight,
    LayoutDashboard,
    LogOut,
    type LucideIcon,
    Menu,
    Newspaper,
    Package,
    Search,
    Settings,
    ShoppingCart,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { formatRelative, initials } from '@/lib/format';
import type { SharedProps } from '@/types';

const icons: Record<string, LucideIcon> = {
    'layout-dashboard': LayoutDashboard,
    package: Package,
    'shopping-cart': ShoppingCart,
    'bar-chart': ChartColumn,
    newspaper: Newspaper,
    settings: Settings,
};

interface Props {
    title: string;
    breadcrumbs?: { label: string; href?: string }[];
    actions?: ReactNode;
    children: ReactNode;
}

export default function AppLayout({ title, breadcrumbs = [], actions, children }: Props) {
    const { props, url } = usePage<SharedProps>();
    const { auth, navigation, notifications, now, name } = props;
    const unread = notifications.filter((notification) => !notification.read);
    const path = url.split('?')[0];

    return (
        // The benchmark checks for `data-bench-ssr` to tell pages rendered on the server from fallbacks.
        <div data-bench-ssr="rendered" className="flex min-h-screen bg-zinc-50 text-zinc-900">
            <Head title={`${title} · ${name}`}>
                <meta name="description" content={`${title} in the ${auth.user.team} admin`} />
            </Head>
            <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
                <div className="flex h-16 items-center gap-2 border-b border-zinc-200 px-6 font-semibold">
                    <span className="flex size-8 items-center justify-center rounded-md bg-zinc-900 text-white">A</span>
                    {auth.user.team}
                </div>
                <nav className="flex-1 space-y-1 p-4">
                    {navigation.map((item) => {
                        const Icon = icons[item.icon] ?? LayoutDashboard;
                        const active = item.href === '/' ? path === '/' : path.startsWith(item.href);

                        return (
                            <Link
                                key={item.label}
                                href={item.href}
                                className={clsx(
                                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium',
                                    active ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-600 hover:bg-zinc-50',
                                )}
                            >
                                <Icon className="size-4" aria-hidden />
                                <span className="flex-1">{item.label}</span>
                                {item.badge !== undefined && (
                                    <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs tabular-nums">
                                        {item.badge}
                                    </span>
                                )}
                            </Link>
                        );
                    })}
                </nav>
                <div className="flex items-center gap-3 border-t border-zinc-200 p-4">
                    <span
                        className="flex size-9 items-center justify-center rounded-full text-sm font-semibold text-white"
                        style={{ backgroundColor: auth.user.avatarColor }}
                    >
                        {initials(auth.user.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{auth.user.name}</p>
                        <p className="truncate text-xs text-zinc-500">{auth.user.email}</p>
                    </div>
                    <Link href="/logout" method="post" as="button" className="text-zinc-400 hover:text-zinc-600">
                        <LogOut className="size-4" aria-label="Log out" />
                    </Link>
                </div>
            </aside>
            <div className="flex min-w-0 flex-1 flex-col">
                <header className="flex h-16 items-center gap-4 border-b border-zinc-200 bg-white px-6">
                    <button className="lg:hidden" aria-label="Open navigation">
                        <Menu className="size-5" />
                    </button>
                    <label className="relative max-w-md flex-1">
                        <Search className="absolute top-2.5 left-3 size-4 text-zinc-400" aria-hidden />
                        <input
                            type="search"
                            placeholder="Search orders, products, customers…"
                            className="w-full rounded-md border border-zinc-200 py-2 pr-3 pl-9 text-sm"
                        />
                    </label>
                    <details className="relative ml-auto">
                        <summary className="relative flex cursor-pointer list-none items-center">
                            <Bell className="size-5 text-zinc-600" aria-label="Notifications" />
                            {unread.length > 0 && (
                                <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-red-500 text-[10px] text-white">
                                    {unread.length}
                                </span>
                            )}
                        </summary>
                        <ul className="absolute right-0 z-10 mt-2 w-80 divide-y divide-zinc-100 rounded-md border border-zinc-200 bg-white shadow-lg">
                            {notifications.map((notification) => (
                                <li key={notification.id} className="flex gap-3 p-3 text-sm">
                                    <span
                                        className={clsx(
                                            'mt-1.5 size-2 shrink-0 rounded-full',
                                            notification.read ? 'bg-zinc-200' : 'bg-blue-500',
                                        )}
                                    />
                                    <div>
                                        <p>{notification.title}</p>
                                        <p className="text-xs text-zinc-500 capitalize">
                                            {notification.kind} · {formatRelative(notification.createdAt, now)}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </details>
                </header>
                <main className="flex-1 p-6 lg:p-8">
                    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
                        <div>
                            {breadcrumbs.length > 0 && (
                                <ol className="mb-1 flex items-center gap-1 text-sm text-zinc-500">
                                    {breadcrumbs.map((crumb, index) => (
                                        <li key={crumb.label} className="flex items-center gap-1">
                                            {index > 0 && <ChevronRight className="size-3" aria-hidden />}
                                            {crumb.href ? <Link href={crumb.href}>{crumb.label}</Link> : crumb.label}
                                        </li>
                                    ))}
                                </ol>
                            )}
                            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
                        </div>
                        {actions}
                    </div>
                    {children}
                </main>
                <footer className="border-t border-zinc-200 px-6 py-4 text-xs text-zinc-500">
                    © {new Date(now).getUTCFullYear()} {auth.user.team}. All rights reserved.
                </footer>
            </div>
        </div>
    );
}
