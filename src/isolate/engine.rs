use std::ffi::c_void;
use std::sync::{Arc, Once, OnceLock};
use std::time::Duration;

use tokio::task::JoinHandle;
use tokio::time;

use crate::error::Interruption;

/// How far to raise the heap limit once it's reached. JavaScript only stops between two allocations, and V8 aborts the
/// process if the one it's at doesn't fit, so this is more than any of them can take.
const HEADROOM: usize = 4 * 1024 * 1024 * 1024;

/// A V8 isolate that stops when it runs out of memory, where V8 would abort the whole process.
pub struct Engine {
    pub isolate: v8::OwnedIsolate,
    // Dropped after the isolate, which refers to it...
    pub interrupt: Arc<Interrupt>,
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

        Self { isolate, interrupt }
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

        // V8's default platform crashes on Linux CPUs with memory protection keys when a thread uses V8 that wasn't
        // started by the one that initialized it. That's the first worker, which doesn't start the others...
        v8::V8::initialize_platform(v8::new_unprotected_default_platform(0, false).make_shared());
        v8::V8::initialize();
    });
}

unsafe extern "C" fn stop_near_heap_limit(interrupt: *mut c_void, limit: usize, _initial_limit: usize) -> usize {
    // SAFETY: it's the interrupt of an `Engine`, which keeps it until the isolate that calls this is gone.
    let interrupt = unsafe { &*interrupt.cast::<Interrupt>() };

    interrupt.stop(Interruption::OutOfMemory);

    limit.saturating_add(HEADROOM)
}
