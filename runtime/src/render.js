import { clearTimers } from './timers.js';

/**
 * Render a page like Inertia's own SSR server does, from JSON to JSON.
 *
 * @param {(page: object) => Promise<{ head: string[], body: string } | null>} renderPage
 * @param {string} json
 */
export async function render(renderPage, json) {
    // The last page may have left some, such as when it failed...
    clearTimers();

    return JSON.stringify((await renderPage(parsePage(json))) ?? null);
}

function parsePage(json) {
    const page = JSON.parse(json);

    return page.preserveBigIntegers ? JSON.parse(json, reviveBigInteger) : page;
}

function reviveBigInteger(_, value) {
    return typeof value?.$bigint === 'string' ? BigInt(value.$bigint) : value;
}
