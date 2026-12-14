# Multipass introspection comparison

PostGraphile's multipass introspection fetches only the catalog entries reachable
from the exposed schemas, so a small API in a large database does not retain the
rest of the catalog. This runner compares it with stock single-pass
introspection (`gather.pgMultipassIntrospection: false`) on the same fixture.

## Method

- The target schema stays fixed at 9 tables and 8 functions. Each unrelated schema adds 21 tables and 20 functions; the runner measures 0, 10 and 50 unrelated schemas.
- Each scale discards one stock/multipass warm-up pair, then measures seven fresh Node processes per case, interleaved with seed `20260910`. Database caches are warm.
- Both cases use the upstream `makePgService` and its default session settings; only the gather option differs.
- `buildMs` measures `makeSchema` only; module loading, process startup, runtime verification, and service release are outside that interval.
- Every sample must pass actual table, relation, and function queries, and both cases must produce the same schema hash. Retained heap is measured after validation and forced GC; peak RSS is read at that point, before service release.
- Results come from a synthetic fixture on whatever host runs them. Report them with the environment file and do not read them as a production speedup.

The stock/scoped comparison this runner replaced, with its 2026-09-10 results, is
in the Git history of `benchmarks/scoped-introspection.md`.

## Reproduce

Use the repository development instructions to load a test-admin PostgreSQL connection through the standard `PG*` environment. The runner creates a temporary database through `pgsql-test` and cleans it up.

```sh
pnpm install --frozen-lockfile
pnpm -r --filter '@constructive-io/perf-harness...' run build
pnpm --filter @constructive-io/perf-harness multipass:introspection
```

By default, outputs are written under `packages/perf-harness/benchmarks/multipass-introspection/results/`; append `--output <directory>` to the runner command to choose another directory. The output contains `environment.json`, `warmup-{0,10,50}.json` and `report-{0,10,50}.json`. The default results directory is ignored by Git.
