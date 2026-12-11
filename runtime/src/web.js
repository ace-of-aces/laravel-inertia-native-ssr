// The web APIs that Inertia and its adapters need and core-js doesn't have, as far as they need them.

globalThis.TextEncoder = class TextEncoder {
    encode(text = '') {
        const bytes = encodeURIComponent(String(text).toWellFormed()).match(/%..|./g) ?? [];

        return Uint8Array.from(bytes, (byte) =>
            byte.length === 1 ? byte.charCodeAt() : Number.parseInt(byte.slice(1), 16),
        );
    }
};

// Inertia checks whether data is one of these...
globalThis.Blob = class Blob {};
globalThis.File = class File extends Blob {};
globalThis.FormData = class FormData {};
