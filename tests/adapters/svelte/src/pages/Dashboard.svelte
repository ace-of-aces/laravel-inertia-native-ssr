<script>
    import { Deferred, Form, Link, page, useForm, usePoll, WhenVisible } from '@inertiajs/svelte';

    let { name } = $props();

    const form = useForm('search', { search: 'café' });

    usePoll(1000);
</script>

<svelte:head>
    <meta name="description" content="The dashboard of {name}" />
</svelte:head>

<main>
    <h1>Hello, {name}</h1>
    <p>{page.url}</p>
    <Link href="/search?page=1" data={{ search: form.search }} prefetch="mount">Search</Link>
    <Form action="/profile" method="post">
        {#snippet children({ processing })}
            <button disabled={processing}>Save</button>
        {/snippet}
    </Form>
    <Deferred data="stats">
        {#snippet fallback()}Loading{/snippet}
        Loaded
    </Deferred>
    <WhenVisible data="comments">
        {#snippet fallback()}Scroll{/snippet}
        Seen
    </WhenVisible>
</main>
