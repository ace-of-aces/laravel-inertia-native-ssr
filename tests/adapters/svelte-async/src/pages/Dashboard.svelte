<script>
    let { name } = $props();

    // Svelte awaits this on the server, which it does with `AsyncLocalStorage` from `node:async_hooks`...
    const greeting = await new Promise((resolve) => setTimeout(() => resolve(`Hello, ${name}`), 10));
</script>

<svelte:head>
    <meta name="description" content="The dashboard of {name}" />
</svelte:head>

<main>
    <h1>{greeting}</h1>
</main>
