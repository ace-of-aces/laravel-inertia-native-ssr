// Downloads the web-platform-tests that `tests/wpt.rs` runs, at the commit below, with the scripts that they include
// and `testharness.js`. Run it with `node tests/wpt/vendor.js` after changing either.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const COMMIT = 'c9d94e6d524849876b44601154fb674b3f62915f';

export const TESTS = [
    'console/console-is-a-namespace.any.js',
    'console/console-label-conversion.any.js',
    'console/console-log-large-array.any.js',
    'console/console-log-symbol.any.js',
    'console/console-namespace-object-class-string.any.js',
    'console/console-tests-historical.any.js',
    'dom/abort/AbortSignal.any.js',
    'dom/abort/abort-signal-any.any.js',
    'dom/abort/event.any.js',
    'dom/abort/timeout.any.js',
    'dom/events/AddEventListenerOptions-once.any.js',
    'dom/events/AddEventListenerOptions-passive.any.js',
    'dom/events/AddEventListenerOptions-signal.any.js',
    'dom/events/Event-constructors.any.js',
    'dom/events/Event-isTrusted.any.js',
    'dom/events/EventTarget-add-remove-listener.any.js',
    'dom/events/EventTarget-addEventListener.any.js',
    'dom/events/EventTarget-constructible.any.js',
    'dom/events/EventTarget-removeEventListener.any.js',
    'encoding/api-basics.any.js',
    'encoding/api-invalid-label.any.js',
    'encoding/api-surrogates-utf8.any.js',
    'encoding/encodeInto-tail-unmodified.any.js',
    'encoding/encodeInto.any.js',
    'encoding/textdecoder-arguments.any.js',
    'encoding/textdecoder-byte-order-marks.any.js',
    'encoding/textdecoder-copy.any.js',
    'encoding/textdecoder-eof.any.js',
    'encoding/textdecoder-fatal-streaming.any.js',
    'encoding/textdecoder-fatal.any.js',
    'encoding/textdecoder-ignorebom.any.js',
    'encoding/textdecoder-streaming.any.js',
    'encoding/textdecoder-utf16-surrogates.any.js',
    'encoding/textencoder-constructor-non-utf.any.js',
    'encoding/textencoder-utf16-surrogates.any.js',
    'encoding/unsupported-encodings.any.js',
    'fetch/api/body/formdata.any.js',
    'fetch/api/body/mime-type.any.js',
    'fetch/api/headers/header-setcookie.any.js',
    'fetch/api/headers/header-values.any.js',
    'fetch/api/headers/headers-basic.any.js',
    'fetch/api/headers/headers-casing.any.js',
    'fetch/api/headers/headers-combine.any.js',
    'fetch/api/headers/headers-errors.any.js',
    'fetch/api/headers/headers-normalize.any.js',
    'fetch/api/headers/headers-record.any.js',
    'fetch/api/headers/headers-structure.any.js',
    'fetch/api/request/forbidden-method.any.js',
    'fetch/api/request/request-constructor-init-body-override.any.js',
    'fetch/api/request/request-consume-empty.any.js',
    'fetch/api/request/request-consume.any.js',
    'fetch/api/request/request-error.any.js',
    'fetch/api/request/request-init-002.any.js',
    'fetch/api/request/request-init-contenttype.any.js',
    'fetch/api/request/request-keepalive.any.js',
    'fetch/api/request/request-structure.any.js',
    'fetch/api/response/json.any.js',
    'fetch/api/response/response-consume-empty.any.js',
    'fetch/api/response/response-error.any.js',
    'fetch/api/response/response-headers-guard.any.js',
    'fetch/api/response/response-init-001.any.js',
    'fetch/api/response/response-init-002.any.js',
    'fetch/api/response/response-init-contenttype.any.js',
    'fetch/api/response/response-static-error.any.js',
    'fetch/api/response/response-static-json.any.js',
    'fetch/api/response/response-static-redirect.any.js',
    'FileAPI/blob/Blob-array-buffer.any.js',
    'FileAPI/blob/Blob-bytes.any.js',
    'FileAPI/blob/Blob-constructor-detached-buffer.any.js',
    'FileAPI/blob/Blob-constructor-endings.any.js',
    'FileAPI/blob/Blob-constructor.any.js',
    'FileAPI/blob/Blob-newobject.any.js',
    'FileAPI/blob/Blob-slice-overflow.any.js',
    'FileAPI/blob/Blob-slice.any.js',
    'FileAPI/blob/Blob-text.any.js',
    'FileAPI/file/File-constructor-endings.any.js',
    'FileAPI/file/File-constructor.any.js',
    'hr-time/basic.any.js',
    'hr-time/monotonic-clock.any.js',
    'user-timing/case-sensitivity.any.js',
    'user-timing/clear_all_marks.any.js',
    'user-timing/clear_all_measures.any.js',
    'user-timing/clear_non_existent_mark.any.js',
    'user-timing/clear_non_existent_measure.any.js',
    'user-timing/clear_one_mark.any.js',
    'user-timing/clear_one_measure.any.js',
    'user-timing/entry_type.any.js',
    'user-timing/mark-entry-constructor.any.js',
    'user-timing/mark-errors.any.js',
    'user-timing/mark-l3.any.js',
    'user-timing/mark-measure-return-objects.any.js',
    'user-timing/mark.any.js',
    'user-timing/measure-l3.any.js',
    'user-timing/measure-with-dict.any.js',
    'user-timing/measure_syntax_err.any.js',
    'user-timing/structured-serialize-detail.any.js',
    'user-timing/user_timing_exists.any.js',
    'webmessaging/message-channels/basics.any.js',
    'webmessaging/message-channels/close.any.js',
    'webmessaging/message-channels/implied-start.any.js',
    'webmessaging/message-channels/no-start.any.js',
    'WebCryptoAPI/digest/digest.https.any.js',
    'WebCryptoAPI/getRandomValues.any.js',
    'WebCryptoAPI/randomUUID.https.any.js',
    'xhr/formdata/append.any.js',
    'xhr/formdata/constructor.any.js',
    'xhr/formdata/delete.any.js',
    'xhr/formdata/foreach.any.js',
    'xhr/formdata/get.any.js',
    'xhr/formdata/has.any.js',
    'xhr/formdata/iteration.any.js',
    'xhr/formdata/set-blob.any.js',
    'xhr/formdata/set.any.js',
];

const BASE = `https://raw.githubusercontent.com/web-platform-tests/wpt/${COMMIT}/`;
const ROOT = `${import.meta.dirname}/`;

async function download(path) {
    const response = await fetch(BASE + path);

    if (!response.ok) {
        throw new Error(`${path}: ${response.status}`);
    }

    const text = await response.text();
    mkdirSync(dirname(ROOT + path), { recursive: true });
    writeFileSync(ROOT + path, text);

    return text;
}

/** The scripts a test includes with `// META: script=`, relative to the repository's root. */
export function scriptsOf(path, source) {
    return [...source.matchAll(/^\/\/ META: script=(.+)$/gm)].map(([, script]) =>
        script.startsWith('/') ? script.slice(1) : new URL(script, `https://wpt.test/${path}`).pathname.slice(1),
    );
}

if (import.meta.main) {
    const downloaded = new Set();

    for (const path of ['LICENSE.md', 'resources/testharness.js', ...TESTS]) {
        const source = await download(path);

        for (const script of path.endsWith('.js') ? scriptsOf(path, source) : []) {
            if (!downloaded.has(script)) {
                downloaded.add(script);
                await download(script);
            }
        }
    }

    writeFileSync(`${ROOT}COMMIT`, `${COMMIT}\n`);
}
