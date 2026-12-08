import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const license = readFileSync(`${import.meta.dirname}/../node_modules/core-js/LICENSE`, 'utf8');

export default defineConfig({
    root: import.meta.dirname,
    build: {
        lib: { entry: 'src/index.js', formats: ['es'], fileName: 'runtime' },
        target: 'esnext',
        rolldownOptions: {
            output: {
                minify: true,
                postBanner: `/*!
This file includes core-js:

${license.trim()}
*/`,
            },
        },
    },
});
