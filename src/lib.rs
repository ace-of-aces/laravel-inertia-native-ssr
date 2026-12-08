#![doc = include_str!("../README.md")]

mod config;
mod error;
mod gateway;
mod isolate;
mod pool;
mod provider;

pub use config::NativeSsrConfig;
pub use gateway::NativeSsr;
pub use provider::NativeSsrServiceProvider;
