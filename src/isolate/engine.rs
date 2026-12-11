use std::alloc::{self, Layout};
use std::ffi::c_void;
use std::ptr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Once, OnceLock};
use std::time::Duration;

use tokio::task::JoinHandle;
use tokio::time;

use crate::error::Interruption;

/// How far to raise the heap limit once it's reached. JavaScript only stops between two allocations, and V8 aborts the
/// process if the one it's at doesn't fit, so this is more than any of them can take.
const HEADROOM: usize = 4 * 1024 * 1024 * 1024;

/// How much the global handles may grow between two renders before V8 is told to collect garbage. These mostly hold
/// native objects, such as `Intl`'s formatters, whose memory V8 doesn't see. It would leave them to pile up until a full
/// GC comes by for other reasons, by when they can take gigabytes, and freeing them stalls a page for hundreds of
/// milliseconds.
const HANDLE_GROWTH: usize = 256 * 1024;

/// V8's platform, which runs its background work, and keeps the tasks for each isolate's thread.
static PLATFORM: OnceLock<v8::SharedRef<v8::Platform>> = OnceLock::new();

/// How much the memory outside of V8's heap, mostly the bytes of `ArrayBuffer`s, may grow between two renders before V8
/// is told to collect all garbage. The heap only holds the small objects that own them, so a page that leaves large
/// buffers behind would otherwise keep their memory until a full GC comes by for other reasons. V8 collects garbage on
/// its own as they grow by about as much while pages render.
const EXTERNAL_GROWTH: usize = 64 * 1024 * 1024;

/// A V8 isolate that stops when it runs out of memory, where V8 would abort the whole process.
pub struct Engine {
    pub isolate: v8::OwnedIsolate,
    // Dropped after the isolate, which refers to it...
    pub interrupt: Arc<Interrupt>,
    /// The size of the global handles after the last time V8 was told to collect garbage, or less since.
    handles: usize,
    /// The memory outside of V8's heap after the last time V8 was told to collect garbage, or less since.
    external: usize,
}

impl Engine {
    /// An isolate whose JavaScript may use `heap_limit` bytes for its objects, and as many again for the bytes of its
    /// `ArrayBuffer`s.
    pub fn start(heap_limit: usize) -> Self {
        initialize_v8();

        let buffers = Arc::new(Buffers {
            used: AtomicUsize::new(0),
            limit: heap_limit,
        });

        // The allocator keeps the `Arc`, and drops it with `drop_buffers`...
        let allocator = unsafe { v8::new_rust_allocator(Arc::into_raw(buffers), &BUFFERS) };

        let mut isolate = v8::Isolate::new(
            v8::CreateParams::default()
                .heap_limits(0, heap_limit)
                .array_buffer_allocator(allocator),
        );

        let interrupt = Arc::new(Interrupt {
            isolate: isolate.thread_safe_handle(),
            reason: OnceLock::new(),
        });

        isolate.add_near_heap_limit_callback(stop_near_heap_limit, Arc::as_ptr(&interrupt).cast_mut().cast());
        isolate.set_allow_wasm_code_generation_callback(disallow_wasm);

        Self {
            isolate,
            interrupt,
            handles: 0,
            external: 0,
        }
    }

    /// Run the tasks that V8 left for the isolate's thread, such as finalizing the garbage it collected, and let it
    /// collect garbage when it wouldn't on its own. Otherwise, both happen during the next render, which waits for them.
    pub fn housekeep(&mut self) {
        if let Some(platform) = PLATFORM.get() {
            while v8::Platform::pump_message_loop(platform, &self.isolate, false) {
                if self.interrupt.reason().is_some() {
                    return;
                }
            }
        }

        let statistics = self.isolate.get_heap_statistics();
        let (handles, external) = (statistics.used_global_handles_size(), statistics.external_memory());
        let handles_grew = handles > self.handles.saturating_add(HANDLE_GROWTH);
        let external_grew = external > self.external.saturating_add(EXTERNAL_GROWTH);

        if handles_grew {
            self.isolate
                .memory_pressure_notification(v8::MemoryPressureLevel::Moderate);
        }

        if handles_grew || handles < self.handles {
            self.handles = handles;
        }

        // After moderate pressure, the bytes of buffers would wait for a full GC that pages which allocate little may not
        // cause for a long time. Critical pressure collects all garbage at once, between renders...
        if external_grew {
            self.isolate
                .memory_pressure_notification(v8::MemoryPressureLevel::Critical);
            self.external = self.isolate.get_heap_statistics().external_memory();
        } else if external < self.external {
            self.external = external;
        }
    }

    /// Interrupt the JavaScript if it takes too long, until the watchdog is dropped.
    pub fn watch(&self, timeout: Duration, reason: Interruption) -> Watchdog {
        let interrupt = Arc::clone(&self.interrupt);

        Watchdog(tokio::spawn(async move {
            time::sleep(timeout).await;
            interrupt.stop(reason);
        }))
    }
}

pub struct Watchdog(JoinHandle<()>);

impl Drop for Watchdog {
    fn drop(&mut self) {
        self.0.abort();
    }
}

/// Stops the JavaScript in an isolate, from any thread. It's in an unknown state then, so it shouldn't run any more.
pub struct Interrupt {
    isolate: v8::IsolateHandle,
    reason: OnceLock<Interruption>,
}

impl Interrupt {
    pub fn stop(&self, reason: Interruption) {
        let _ = self.reason.set(reason);

        self.isolate.terminate_execution();
    }

    /// Why the JavaScript was stopped, if it was.
    pub fn reason(&self) -> Option<Interruption> {
        self.reason.get().copied()
    }
}

/// The bytes of an isolate's `ArrayBuffer`s, and how many it may have. A buffer larger than that is a `RangeError`. Once
/// they're all taken, V8 collects all the garbage it can, and then calls `stop_near_heap_limit`, as when its heap is
/// full.
///
/// V8 reserves the bytes of resizable and growable buffers itself, without the allocator, so these only can't be larger
/// than the limit each.
struct Buffers {
    used: AtomicUsize,
    limit: usize,
}

impl Buffers {
    fn reserve(&self, length: usize) -> bool {
        self.used
            .try_update(Ordering::Relaxed, Ordering::Relaxed, |used| {
                used.checked_add(length).filter(|&total| total <= self.limit)
            })
            .is_ok()
    }

    fn release(&self, length: usize) {
        self.used.fetch_sub(length, Ordering::Relaxed);
    }
}

/// The isolates' allocator for the bytes of `ArrayBuffer`s, which counts them. These functions are called from V8, so
/// they mustn't panic: that would abort the process.
static BUFFERS: v8::RustAllocatorVtable<Buffers> = v8::RustAllocatorVtable {
    allocate: allocate_zeroed,
    allocate_uninitialized,
    free,
    drop: drop_buffers,
    max_allocation_size: Some(max_allocation_size),
};

/// How the bytes are aligned, as `malloc` aligns them, which V8's own allocator uses.
const BUFFER_ALIGNMENT: usize = 16;

/// The layout of a buffer's bytes. A buffer without any still takes one, as Rust's allocator can't allocate nothing.
fn layout(length: usize) -> Option<Layout> {
    Layout::from_size_align(length.max(1), BUFFER_ALIGNMENT).ok()
}

/// Allocate the bytes of a buffer, if the isolate may have that many more. Null tells V8 that it can't.
fn allocate(buffers: &Buffers, length: usize, zeroed: bool) -> *mut c_void {
    let Some(layout) = layout(length) else {
        return ptr::null_mut();
    };

    if !buffers.reserve(length) {
        return ptr::null_mut();
    }

    // The layout's size isn't zero, which Rust's allocator needs...
    let data = unsafe {
        if zeroed {
            alloc::alloc_zeroed(layout)
        } else {
            alloc::alloc(layout)
        }
    };

    if data.is_null() {
        buffers.release(length);
    }

    data.cast()
}

unsafe extern "C" fn allocate_zeroed(buffers: &Buffers, length: usize) -> *mut c_void {
    allocate(buffers, length, true)
}

unsafe extern "C" fn allocate_uninitialized(buffers: &Buffers, length: usize) -> *mut c_void {
    allocate(buffers, length, false)
}

unsafe extern "C" fn free(buffers: &Buffers, data: *mut c_void, length: usize) {
    let Some(layout) = layout(length) else {
        return;
    };

    if data.is_null() {
        return;
    }

    // V8 frees what `allocate` allocated, with the same length...
    unsafe { alloc::dealloc(data.cast(), layout) };
    buffers.release(length);
}

unsafe extern "C" fn max_allocation_size(buffers: &Buffers) -> usize {
    buffers.limit
}

unsafe extern "C" fn drop_buffers(buffers: *const Buffers) {
    // It's the `Arc` that `Engine::start` gave the allocator...
    drop(unsafe { Arc::from_raw(buffers) });
}

fn initialize_v8() {
    static INITIALIZED: Once = Once::new();

    INITIALIZED.call_once(|| {
        if let Err(code) = v8::icu::set_common_data_78(deno_core_icudata::ICU_DATA) {
            tracing::error!(code, "V8 can't read its locale data");
        }

        // As the isolates' tasks run between renders, incremental marking would take its steps there, as tasks, and
        // start about three times as many full GCs. Without them, it steps along as the JavaScript allocates...
        v8::V8::set_flags_from_string("--no-incremental-marking-task");

        // V8's default platform crashes on Linux CPUs with memory protection keys when a thread uses V8 that wasn't
        // started by the one that initialized it. That's the first worker, which doesn't start the others...
        let platform = PLATFORM.get_or_init(|| v8::new_unprotected_default_platform(0, false).make_shared());
        v8::V8::initialize_platform(platform.clone());
        v8::V8::initialize();
    });
}

/// WebAssembly isn't for pages: V8 doesn't take its memory from the allocator, so no limit would hold it, and it's where
/// many of V8's security bugs are. The runtime removes the `WebAssembly` global too.
unsafe extern "C" fn disallow_wasm(_: v8::Local<'_, v8::Context>, _: v8::Local<'_, v8::String>) -> bool {
    false
}

unsafe extern "C" fn stop_near_heap_limit(interrupt: *mut c_void, limit: usize, _initial_limit: usize) -> usize {
    // SAFETY: it's the interrupt of an `Engine`, which keeps it until the isolate that calls this is gone.
    let interrupt = unsafe { &*interrupt.cast::<Interrupt>() };

    interrupt.stop(Interruption::OutOfMemory);

    limit.saturating_add(HEADROOM)
}
