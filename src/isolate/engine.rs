use std::ffi::c_void;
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

/// A V8 isolate that stops when it runs out of memory, where V8 would abort the whole process.
pub struct Engine {
    pub isolate: v8::OwnedIsolate,
    // Dropped after the isolate, which refers to it...
    pub interrupt: Arc<Interrupt>,
    /// The size of the global handles after the last time V8 was told to collect garbage, or less since.
    handles: usize,
}

impl Engine {
    pub fn start(heap_limit: usize) -> Self {
        initialize_v8();

        let mut isolate = v8::Isolate::new(v8::CreateParams::default().heap_limits(0, heap_limit));

        let interrupt = Arc::new(Interrupt {
            isolate: isolate.thread_safe_handle(),
            reason: OnceLock::new(),
        });

        isolate.add_near_heap_limit_callback(stop_near_heap_limit, Arc::as_ptr(&interrupt).cast_mut().cast());

        Self {
            isolate,
            interrupt,
            handles: 0,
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

        let handles = self.isolate.get_heap_statistics().used_global_handles_size();

        if handles > self.handles.saturating_add(HANDLE_GROWTH) {
            self.isolate
                .memory_pressure_notification(v8::MemoryPressureLevel::Moderate);
        }

        if handles > self.handles.saturating_add(HANDLE_GROWTH) || handles < self.handles {
            self.handles = handles;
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

unsafe extern "C" fn stop_near_heap_limit(interrupt: *mut c_void, limit: usize, _initial_limit: usize) -> usize {
    // SAFETY: it's the interrupt of an `Engine`, which keeps it until the isolate that calls this is gone.
    let interrupt = unsafe { &*interrupt.cast::<Interrupt>() };

    interrupt.stop(Interruption::OutOfMemory);

    limit.saturating_add(HEADROOM)
}
