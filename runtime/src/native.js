// The functions that Rust provides, in `src/isolate/native.rs`, which the runtime takes from `globalThis` before the
// bundle can see them.

export const native = globalThis.__native;

delete globalThis.__native;
