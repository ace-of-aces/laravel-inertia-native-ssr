-- Load for one scenario: requests the paths in `WRK_PATHS` (one per line) in turn, and counts the responses that weren't
-- rendered on the server when `WRK_EXPECT_SSR=1`. A page that falls back to client-side rendering is much cheaper, so
-- such fallbacks would make a renderer look faster than it is. `done` prints the results as one line of JSON.

local paths = {}
for path in string.gmatch(os.getenv("WRK_PATHS") or "/", "[^\n]+") do
    table.insert(paths, path)
end

local expect_ssr = os.getenv("WRK_EXPECT_SSR") == "1"
local marker = "data-bench-ssr"
local threads = {}

-- Per thread, read back in `done`...
counter = 0
not_rendered = 0
not_ok = 0

function setup(thread)
    thread:set("id", #threads)
    table.insert(threads, thread)
end

function init(args)
    -- Each thread starts at another path, so that a mixed load isn't in lockstep.
    counter = id % #paths
end

function request()
    counter = counter % #paths + 1
    return wrk.format("GET", paths[counter])
end

function response(status, headers, body)
    if status ~= 200 then
        not_ok = not_ok + 1
    elseif expect_ssr and not string.find(body, marker, 1, true) then
        not_rendered = not_rendered + 1
    end
end

function done(summary, latency, requests)
    local rendered_failures, status_failures = 0, 0
    for _, thread in ipairs(threads) do
        rendered_failures = rendered_failures + thread:get("not_rendered")
        status_failures = status_failures + thread:get("not_ok")
    end

    local percentiles = {}
    for _, p in ipairs({ 50, 75, 90, 99, 99.9 }) do
        table.insert(percentiles, string.format('"%s":%d', tostring(p), latency:percentile(p)))
    end

    io.write(string.format(
        'BENCH_JSON {"requests":%d,"durationUs":%d,"bytes":%d,' ..
        '"errors":{"connect":%d,"read":%d,"write":%d,"status":%d,"timeout":%d},' ..
        '"notRendered":%d,"notOk":%d,' ..
        '"latencyUs":{"min":%d,"max":%d,"mean":%.1f,"stdev":%.1f,"percentiles":{%s}}}\n',
        summary.requests, summary.duration, summary.bytes,
        summary.errors.connect, summary.errors.read, summary.errors.write, summary.errors.status, summary.errors.timeout,
        rendered_failures, status_failures,
        latency.min, latency.max, latency.mean, latency.stdev, table.concat(percentiles, ",")
    ))
end
