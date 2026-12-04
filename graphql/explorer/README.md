# @constructive-io/graphql-explorer

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/graphql-explorer"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=graphql%2Fexplorer%2Fpackage.json"/></a>
</p>

## Shutdown

`GraphQLExplorer()` stops on SIGTERM and SIGINT the same way as the GraphQL
server, with the same settings (`GRAPHQL_SHUTDOWN_DELAY_MS`,
`GRAPHQL_SHUTDOWN_GRACE_MS`, or `server.shutdown`): it keeps serving through
the delay after SIGTERM, refuses new connections, lets in-flight requests
finish within the grace period, closes its Graphile instances and PostgreSQL
pools, and exits. See the `@constructive-io/graphql-server` README.
