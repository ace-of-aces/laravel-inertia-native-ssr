// WebAssembly isn't for pages. `src/isolate/engine.rs` has V8 compile none, and without the global, pages can't make
// its memories either, which V8 doesn't take from the allocator that limits buffers.

delete globalThis.WebAssembly;
