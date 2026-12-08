#![doc = include_str!("../README.md")]

mod config;
mod error;
mod gateway;
mod isolate;
mod pool;
mod provider;

pub use config::NativeSsrConfig;
pub use error::{Error, Interruption};
pub use gateway::NativeSsr;
pub use provider::NativeSsrServiceProvider;
