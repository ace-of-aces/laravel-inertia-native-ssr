// Builds an SSR bundle with each of Inertia's adapters, for `tests/adapters.rs` to render pages with.

import inertia from '@inertiajs/vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import { build } from 'vite';

// As the README has it...
const nativeSsr = {
    name: 'native-ssr',
    apply: 'build',
    config: () => ({
        ssr: {
            noExternal: true,
            target: 'webworker',
            resolve: { conditions: ['worker', 'browser'] },
        },
    }),
};

const adapters = {
    react: react(),
    svelte: svelte(),
    // Svelte's async rendering, which needs `AsyncLocalStorage`...
    'svelte-async': svelte({ compilerOptions: { experimental: { async: true } } }),
    vue: vue(),
};

for (const [name, adapter] of Object.entries(adapters)) {
    await build({
        root: `${import.meta.dirname}/${name}`,
        configFile: false,
        logLevel: 'warn',
        plugins: [inertia(), adapter, nativeSsr],
        build: { ssr: true, outDir: `../dist/${name}`, emptyOutDir: true },
    });
}
