# Multi-tenant GraphQL server performance

Measure one running CNC GraphQL server through its public Host-based tenant routing.
Each benchmark tenant has a separate database metadata ID, API, hostname, PG schema
and marker row in one physical test database. Every HTTP 200 is checked against
the expected GraphQL data for that Host. The driver uses only Node 22 built-ins.
Database setup, the server and the driver run in separate processes. The package
scripts are `http:fixture`, `http:local`, `http:load` and `http:analyze`.

## Local run

From the workspace root, use the repository's PostgreSQL test setup (postgres-plus,
bootstrapped client and test roles, and the administrator PG connection variables).
Install the dependencies pinned in pgpm.json as in CI. Build once before measuring.

```sh
pnpm install --frozen-lockfile
pnpm --workspace-concurrency=1 -r --filter @constructive-io/graphql-server... --filter pgpm... --filter @constructive-io/perf-harness... run build
pnpm fixtures:install
bench=packages/perf-harness/benchmarks/multitenant-http
mkdir -p "$bench/results"
node "$bench/fixture.mjs" "$bench/results/config.json" 6
```

Keep the fixture process running. It prints its temporary PGDATABASE and writes a
driver configuration without database credentials. The server gets its own login,
as in production and in server-test: NOBYPASSRLS and a member of the request roles
only, never of administrator, which a production server refuses to serve through.
The fixture writes that login and the database name to `server.env` next to the
driver configuration (mode 0600). In another terminal, retain PGHOST and PGPORT and
load `server.env`. Stop the fixture process after the server trials to release the
database and drop the login.

```sh
bench=packages/perf-harness/benchmarks/multitenant-http
set -a; . "$bench/results/server.env"; set +a
export NODE_ENV=production GRAPHILE_ENV=production API_IS_PUBLIC=true
export GRAPHILE_CACHE_MAX=3 GRAPHILE_BUILD_CONCURRENCY=1
export GRAPHILE_BUILD_QUEUE_MAX=1 GRAPHILE_BUILD_QUEUE_WAIT_MS=500
node "$bench/local.mjs" --repetitions 2 --rss-mib 200 "$bench/results/config.json" capacity "$bench/results/capacity"
node "$bench/local.mjs" --repetitions 2 "$bench/results/config.json" impact "$bench/results/impact"
```

Each repetition starts a fresh loopback server on an available port. The runner
samples whole-host CPU every second, checks available CPU before startup and
aborts a trial after two consecutive samples above the budget (default 50%,
configurable with `--cpu-percent`). This is a sampled cutoff. Short spikes and
unrelated processes contribute to the measurements. Run one trial at a time.
The result directory must be new. Each repetition saves the SHA, working tree
status, CPU samples, effective driver config, server log, client samples and a
JSON analysis. Use `--checkout PATH` to measure another built revision with the
same server tracing patch. Keep the fixture running across revisions and alternate
their order. PostgreSQL caches stay warm across fresh server processes.

## Workloads

- **capacity** visits new hosts sequentially at each increasing entry in `levels`,
  then rotates across the active set for `durationMs`. A checked request at the
  end samples memory and handler count. After the last level it revisits the
  first level's hosts. Put levels both below and above the configured cache limit.
- **impact** warms the first `hotCount` hosts, establishes a hot baseline, then
  introduces the remaining hosts in groups of `coldBatch`, with up to
  `coldConcurrency` initial requests or retries in flight. Hot requests continue
  at the same offered rate through the batch and its retries. Each impact phase
  lasts at least `durationMs`. A cold HTTP 503 gets one retry if its Retry-After
  in seconds fits within `timeoutMs`. Initial and retry outcomes are recorded separately.

`rps` is the per-driver offered rate for steady/hot traffic. Cold requests are
additional. `maxInFlight` bounds the steady/hot requests. A saturated driver
or missed scheduling deadline counts as a missed send. `timeoutMs` is a deadline
for each HTTP request. The fixture-generated config also specifies `query`,
`target`, `tenants: [{host, expectedData}]`, `runId` and `clientId`. Adjust the
tier sizes, tenant inventory and duration to the deployment. Size a phase for
multiple full passes over its working set and enough hot requests for meaningful
tail percentiles. Small local samples are suitable for checking the experiment.

## Separate driver machines

Start the server normally with `GRAPHQL_PERF_RUN_ID` set to the experiment's
runId and capture stdout in a file. The machine-readable records begin with
`{"format":"cnc-perf-v1",`. The run ID selects requests for tracing. Sampling
records memory once per second. Existing debug endpoints retain their usual
access rules. Request bodies, credentials and routing headers are excluded from
the trace.

Copy `load.mjs` and the config to each driver. Set `target` to the benchmark
server's reachable GraphQL URL, including its port. It receives the tenant Host
header for each request. Give drivers distinct client IDs, the same run ID and
a future UTC `startAt` to coordinate startup on synchronized clocks. Allocate
disjoint cold host lists so two drivers cannot both label the first visit to one
host as cold. The sum of per-driver rates is the offered hot rate. Phase times
can diverge as individual drivers finish their batches. The server's one-second
windows show the actual overlap.

```sh
node load.mjs config-driver1.json impact driver1.json
# After all drivers finish, on the analysis machine:
node analyze.mjs my-run server.log driver1.json driver2.json > summary.json
```

The analyzer also accepts the server log alone. It reports received/completed
requests, HTTP errors/503s, aborted responses, p50/p95/p99, build counts and
build-slot wait by phase, group and one-second window. Handler build duration
covers work after acquiring the slot through cache admission. Requests sharing
one in-flight build produce one build event. Success latency includes HTTP 2xx;
client reports independently verify the payload, including GraphQL errors served
as 200s, and show timeouts and missed sends. Supply all driver reports to reconcile
sent and received counts. Unmatched events, trace loss, or failed reconciliation
produce a diagnostic and nonzero exit status.

Memory values are bytes. RSS is resident process memory and heapUsed is live V8
usage at sampling time under normal GC. Both include server overhead. Capacity
summaries with `--rss-mib N` identify the highest tested resident tier fitting
the sampled RSS budget, with all expected handlers present at the checkpoint
and no observed steady-state rebuilds or HTTP errors. Use a dedicated, freshly
started server for this inference. For several drivers supply all manifests
through their client reports to count distinct expected hosts. Inspect each
tier's checkpoint, missed sends, build counts and sampled peaks alongside it.
