import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig, lazyPlugins } from 'vite-plus';

// Which SSR bundle `vp build --ssr` makes:
//
// - `native`: for laravel-inertia-native-ssr, with the plugin from its README, in `bootstrap/ssr`.
// - `node`: Inertia's own Node SSR server, as the starter kit builds it, in `bootstrap/ssr-node`.
// - `node-cluster`: the same, with Inertia's `cluster` option, in `bootstrap/ssr-node-cluster`.
const target = process.env.SSR_TARGET ?? 'native';

const outputs: Record<string, string> = {
    native: 'bootstrap/ssr',
    node: 'bootstrap/ssr-node',
    'node-cluster': 'bootstrap/ssr-node-cluster',
};

if (!(target in outputs)) {
    throw new Error(`Unknown SSR_TARGET "${target}"`);
}

const nativeSsr = {
    name: 'native-ssr',
    apply: 'build' as const,
    config: () => ({
        ssr: {
            noExternal: true,
            target: 'webworker' as const,
            resolve: { conditions: ['worker', 'browser'] },
        },
    }),
};

export default defineConfig({
    plugins: lazyPlugins(() => [
        laravel({
            input: 'resources/js/app.tsx',
            ssrOutputDirectory: outputs[target],
            refresh: ['resources/views/**'],
            detectTls: false,
        }),
        inertia({ ssr: { cluster: target === 'node-cluster' } }),
        react(),
        tailwindcss(),
        ...(target === 'native' ? [nativeSsr] : []),
    ]),
    resolve: {
        alias: { '@': `${import.meta.dirname}/resources/js` },
    },
    server: {
        host: 'localhost',
        watch: { ignored: ['**/storage/**', '**/target/**'] },
    },
});
