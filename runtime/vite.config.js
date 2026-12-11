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
                // Classes keep their names, for V8's messages, but `./idl.js` names the web's interfaces anyway, as
                // bundling renames those that clash with globals...
                minify: {
                    compress: { keepNames: { function: false, class: true } },
                    mangle: { keepNames: { function: false, class: true } },
                    codegen: true,
                },
                postBanner: `/*!
This file includes core-js:

${license.trim()}
*/`,
            },
        },
    },
});
