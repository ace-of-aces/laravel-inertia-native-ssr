use laravel::config::Section;

/// What the benchmark switches between.
#[derive(Debug, Clone, Section)]
pub struct Bench {
    /// `native` renders pages with laravel-inertia-native-ssr. Anything else keeps Laravel's default: Inertia's Node SSR
    /// server, over HTTP. `INERTIA_SSR` decides whether pages render on the server at all.
    #[env("BENCH_SSR")]
    pub ssr: Option<String>,
}
