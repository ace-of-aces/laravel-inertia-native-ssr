import { clearTimers } from './timers.js';

/**
 * Render a page like Inertia's own SSR server does, from JSON. The page is returned as is: Rust reads it, which is much
 * faster than writing its HTML into JSON and reading it from there.
 *
 * @param {(page: object) => Promise<{ head?: string[], body: string } | null | undefined>} renderPage
 * @param {string} json
 */
export async function render(renderPage, json) {
    // The last page may have left some, such as when it failed...
    clearTimers();

    return renderPage(parsePage(json));
}

function parsePage(json) {
    const page = JSON.parse(json);

    return page.preserveBigIntegers ? JSON.parse(json, reviveBigInteger) : page;
}

function reviveBigInteger(_, value) {
    return typeof value?.$bigint === 'string' ? BigInt(value.$bigint) : value;
}
