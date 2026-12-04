# @constructive-io/graphql-server-utils

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/graphql-server-utils"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=packages%2Fserver-utils%2Fpackage.json"/></a>
</p>

## Shutdown helpers

- `RequestDrain(httpServer, upgradedSockets?)`: `drain(graceMs)` stops
  accepting connections, closes idle keep-alive connections and the given
  WebSocket sockets, answers in-flight requests with `Connection: close`, and
  destroys whatever is still open after `graceMs`. `server.close()` alone keeps
  serving new requests on open keep-alive connections.
- `stopOnSignals(target, { timings, cleanupMs })`: on SIGTERM or SIGINT, calls
  `target.shutdown({ delayMs, graceMs })` at once (`delayMs` is 0 for SIGINT)
  and exits 0 when it resolves; exits 1 when it rejects, when it takes longer
  than delay + grace + `cleanupMs`, or on a second signal. The target does the
  waiting: it keeps serving for `delayMs`, then drains for up to `graceMs` and
  releases its resources. Install it once per process.
- `refuseUpgrade(socket)`: answers a WebSocket upgrade with 503 while draining.

The GraphQL server and the explorer use these with the `server.shutdown`
settings; see the `@constructive-io/graphql-server` README.
