import { useForm, usePage } from '@inertiajs/react';
import { Globe, Mail, Monitor, Shield, Smartphone } from 'lucide-react';

import AppLayout from '@/components/AppLayout';
import { Card } from '@/components/ui';
import { formatRelative } from '@/lib/format';
import type { SharedProps } from '@/types';

interface Props {
    profile: { name: string; email: string; bio: string; timezone: string; locale: string };
    timezones: string[];
    sessions: { id: number; device: string; ip: string; lastActive: string; current: boolean }[];
    preferences: Record<string, string | boolean>;
}

// Creating a formatter takes ICU long, in Node as well, so each time zone's is created once, and kept for later requests,
// as `@/lib/format` does with its formatters.
const timeFormats = new Map<string, Intl.DateTimeFormat>();

function timeIn(timeZone: string, now: string) {
    let format = timeFormats.get(timeZone);

    if (format === undefined) {
        format = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
        timeFormats.set(timeZone, format);
    }

    return format.format(new Date(now));
}

// A light page: a form, and not much to compute.
export default function SettingsProfile({ profile, timezones, sessions, preferences }: Props) {
    const { now } = usePage<SharedProps>().props;
    const form = useForm(profile);

    return (
        <AppLayout title="Profile" breadcrumbs={[{ label: 'Settings' }, { label: 'Profile' }]}>
            <div className="grid max-w-5xl gap-6 xl:grid-cols-[2fr_1fr]">
                <Card title="Personal information">
                    <form
                        className="space-y-4"
                        onSubmit={(event) => {
                            event.preventDefault();
                            form.put('/settings/profile');
                        }}
                    >
                        <label className="block text-sm">
                            <span className="font-medium">Name</span>
                            <input
                                value={form.data.name}
                                onChange={(event) => form.setData('name', event.target.value)}
                                className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2"
                            />
                        </label>
                        <label className="block text-sm">
                            <span className="flex items-center gap-1 font-medium">
                                <Mail className="size-3" /> Email
                            </span>
                            <input
                                type="email"
                                value={form.data.email}
                                onChange={(event) => form.setData('email', event.target.value)}
                                className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2"
                            />
                        </label>
                        <label className="block text-sm">
                            <span className="font-medium">Bio</span>
                            <textarea
                                rows={4}
                                value={form.data.bio}
                                onChange={(event) => form.setData('bio', event.target.value)}
                                className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2"
                            />
                            <span className="text-xs text-zinc-500">{form.data.bio.length} / 500 characters</span>
                        </label>
                        <label className="block text-sm">
                            <span className="flex items-center gap-1 font-medium">
                                <Globe className="size-3" /> Timezone
                            </span>
                            <select
                                value={form.data.timezone}
                                onChange={(event) => form.setData('timezone', event.target.value)}
                                className="mt-1 w-full rounded-md border border-zinc-200 px-3 py-2"
                            >
                                {timezones.map((timezone) => (
                                    <option key={timezone} value={timezone}>
                                        {timezone.replace(/_/g, ' ')} ({timeIn(timezone, now)})
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button
                            disabled={form.processing}
                            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
                        >
                            Save
                        </button>
                    </form>
                </Card>
                <div className="space-y-6">
                    <Card title="Notifications">
                        <ul className="space-y-2 text-sm">
                            {Object.entries(preferences).map(([key, value]) => (
                                <li key={key} className="flex items-center justify-between">
                                    <span>{key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</span>
                                    <span className="text-zinc-500">{typeof value === 'boolean' ? (value ? 'On' : 'Off') : value}</span>
                                </li>
                            ))}
                        </ul>
                    </Card>
                    <Card title="Sessions" actions={<Shield className="size-4 text-zinc-400" />}>
                        <ul className="space-y-3 text-sm">
                            {sessions.map((session) => (
                                <li key={session.id} className="flex items-center gap-3">
                                    {session.device.includes('iPhone') ? (
                                        <Smartphone className="size-4 text-zinc-500" />
                                    ) : (
                                        <Monitor className="size-4 text-zinc-500" />
                                    )}
                                    <div>
                                        <p>
                                            {session.device}
                                            {session.current && <span className="ml-1 text-xs text-green-600">This device</span>}
                                        </p>
                                        <p className="text-xs text-zinc-500">
                                            {session.ip} · {formatRelative(session.lastActive, now)}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </Card>
                </div>
            </div>
        </AppLayout>
    );
}
