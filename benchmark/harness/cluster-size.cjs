// Inertia's SSR server forks one process per CPU with its `cluster` option, and has no setting for how many. Preloaded
// with `node --require`, this makes it fork `BENCH_NODE_WORKERS` instead, to match the native renderer's workers.

const os = require('node:os');
const { syncBuiltinESMExports } = require('node:module');

const workers = Number(process.env.BENCH_NODE_WORKERS);

if (workers > 0) {
    os.availableParallelism = () => workers;
    syncBuiltinESMExports();
}
