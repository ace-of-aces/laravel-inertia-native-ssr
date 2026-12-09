import { Link, usePage } from '@inertiajs/react';
import { Clock, MessageSquare, ThumbsUp } from 'lucide-react';
import { useMemo } from 'react';

import AppLayout from '@/components/AppLayout';
import { Card } from '@/components/ui';
import { formatDate, formatRelative, initials } from '@/lib/format';
import { renderMarkdown } from '@/lib/markdown';
import type { SharedProps } from '@/types';

interface Comment {
    id: number;
    parentId: number | null;
    author: string;
    body: string;
    createdAt: string;
    likes: number;
}

interface Thread extends Comment {
    replies: Thread[];
    score: number;
}

interface Props {
    article: {
        slug: string;
        title: string;
        excerpt: string;
        author: { name: string; role: string };
        publishedAt: string;
        tags: string[];
        body: string;
    };
    comments: Comment[];
}

/** Nest the flat comments, and rank each level by the likes in its whole thread. */
function buildThreads(comments: Comment[]): Thread[] {
    const byId = new Map<number, Thread>();
    const roots: Thread[] = [];

    for (const comment of comments) {
        byId.set(comment.id, { ...comment, replies: [], score: 0 });
    }

    for (const thread of byId.values()) {
        const parent = thread.parentId === null ? undefined : byId.get(thread.parentId);

        (parent ? parent.replies : roots).push(thread);
    }

    const rank = (thread: Thread): number => {
        thread.score = thread.likes + thread.replies.reduce((sum, reply) => sum + rank(reply), 0) * 0.5;
        thread.replies.sort((a, b) => b.score - a.score);

        return thread.score;
    };

    roots.forEach(rank);

    return roots.sort((a, b) => b.score - a.score);
}

function CommentThread({ thread, depth, now }: { thread: Thread; depth: number; now: string }) {
    return (
        <li className={depth > 0 ? 'mt-4 border-l-2 border-zinc-100 pl-4' : 'py-4'}>
            <div className="flex items-center gap-2 text-sm">
                <span className="flex size-7 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-semibold">
                    {initials(thread.author)}
                </span>
                <span className="font-medium">{thread.author}</span>
                <time dateTime={thread.createdAt} className="text-xs text-zinc-500">
                    {formatRelative(thread.createdAt, now)}
                </time>
            </div>
            <p className="mt-2 text-sm text-zinc-700">{thread.body}</p>
            <div className="mt-1 flex gap-4 text-xs text-zinc-500">
                <span className="inline-flex items-center gap-1">
                    <ThumbsUp className="size-3" /> {thread.likes}
                </span>
                <button className="inline-flex items-center gap-1">
                    <MessageSquare className="size-3" /> Reply
                </button>
            </div>
            {thread.replies.length > 0 && (
                <ul>
                    {thread.replies.map((reply) => (
                        <CommentThread key={reply.id} thread={reply} depth={depth + 1} now={now} />
                    ))}
                </ul>
            )}
        </li>
    );
}

export default function BlogShow({ article, comments }: Props) {
    const { now } = usePage<SharedProps>().props;
    const content = useMemo(() => renderMarkdown(article.body), [article.body]);
    const threads = useMemo(() => buildThreads(comments), [comments]);
    const minutes = Math.max(1, Math.round(content.words / 230));

    return (
        <AppLayout title={article.title} breadcrumbs={[{ label: 'Blog', href: '/blog/' + article.slug }, { label: 'Article' }]}>
            <div className="grid gap-8 xl:grid-cols-[1fr_16rem]">
                <article className="min-w-0">
                    <header className="mb-6 flex items-center gap-3 text-sm text-zinc-500">
                        <span className="flex size-10 items-center justify-center rounded-full bg-zinc-900 font-semibold text-white">
                            {initials(article.author.name)}
                        </span>
                        <div>
                            <p className="font-medium text-zinc-900">{article.author.name}</p>
                            <p>
                                {article.author.role} · {formatDate(article.publishedAt)} ·{' '}
                                <Clock className="inline size-3" /> {minutes} min read
                            </p>
                        </div>
                    </header>
                    <p className="mb-6 text-lg text-zinc-600">{article.excerpt}</p>
                    <div className="prose prose-zinc max-w-none" dangerouslySetInnerHTML={{ __html: content.html }} />
                    <ul className="mt-8 flex flex-wrap gap-2">
                        {article.tags.map((tag) => (
                            <li key={tag}>
                                <Link href={`/products?q=${tag}`} className="rounded-full bg-zinc-100 px-3 py-1 text-xs">
                                    #{tag}
                                </Link>
                            </li>
                        ))}
                    </ul>
                    <Card title={`${comments.length} comments`} className="mt-10">
                        <ul className="divide-y divide-zinc-100">
                            {threads.map((thread) => (
                                <CommentThread key={thread.id} thread={thread} depth={0} now={now} />
                            ))}
                        </ul>
                    </Card>
                </article>
                <aside className="hidden xl:block">
                    <nav className="sticky top-6 text-sm">
                        <p className="mb-2 font-semibold">On this page</p>
                        <ul className="space-y-1">
                            {content.headings.map((heading) => (
                                <li key={heading.id} className={heading.depth === 3 ? 'pl-3' : undefined}>
                                    <a href={`#${heading.id}`} className="text-zinc-600 hover:text-zinc-900">
                                        {heading.text}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    </nav>
                </aside>
            </div>
        </AppLayout>
    );
}
