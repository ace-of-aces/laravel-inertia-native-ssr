import { Deferred, Form, Head, Link, useForm, usePage, usePoll, WhenVisible } from '@inertiajs/react';

export default function Dashboard({ name }) {
    const { url } = usePage();
    const form = useForm('search', { search: 'café' });

    usePoll(1000);

    return (
        <main>
            <Head>
                <meta name="description" content={`The dashboard of ${name}`} />
            </Head>
            <h1>{`Hello, ${name}`}</h1>
            <p>{url}</p>
            <Link href="/search?page=1" data={form.data} prefetch="mount">
                Search
            </Link>
            <Form action="/profile" method="post">
                {({ processing }) => <button disabled={processing}>Save</button>}
            </Form>
            <Deferred data="stats" fallback="Loading">
                Loaded
            </Deferred>
            <WhenVisible data="comments" fallback="Scroll">
                Seen
            </WhenVisible>
        </main>
    );
}
