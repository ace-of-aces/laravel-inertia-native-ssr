<script setup>
import { Deferred, Form, Head, Link, useForm, usePage, usePoll, WhenVisible } from '@inertiajs/vue3';

defineProps({ name: String });

const page = usePage();
const form = useForm('search', { search: 'café' });

usePoll(1000);
</script>

<template>
    <main>
        <Head>
            <meta name="description" :content="`The dashboard of ${name}`" />
        </Head>
        <h1>Hello, {{ name }}</h1>
        <p>{{ page.url }}</p>
        <Link href="/search?page=1" :data="form.data()" prefetch="mount">Search</Link>
        <Form action="/profile" method="post" #default="{ processing }">
            <button :disabled="processing">Save</button>
        </Form>
        <Deferred data="stats">
            <template #fallback>Loading</template>
            Loaded
        </Deferred>
        <WhenVisible data="comments">
            <template #fallback>Scroll</template>
            Seen
        </WhenVisible>
    </main>
</template>
