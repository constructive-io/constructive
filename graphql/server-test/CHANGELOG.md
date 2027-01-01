# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.55.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.55.1...graphql-server-test@3.55.2) (2027-01-01)

### Bug Fixes

- **uploads:** match text media types by whole name ([#2326](https://github.com/constructive-io/constructive/issues/2326)) ([f799a18](https://github.com/constructive-io/constructive/commit/f799a18b508fa738c90a08a537b7a82339d12095))

## [3.55.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.55.0...graphql-server-test@3.55.1) (2026-12-30)

**Note:** Version bump only for package graphql-server-test

# [3.55.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.54.4...graphql-server-test@3.55.0) (2026-12-29)

**Note:** Version bump only for package graphql-server-test

## [3.54.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.54.3...graphql-server-test@3.54.4) (2026-12-29)

**Note:** Version bump only for package graphql-server-test

## [3.54.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.54.2...graphql-server-test@3.54.3) (2026-12-29)

**Note:** Version bump only for package graphql-server-test

## [3.54.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.54.1...graphql-server-test@3.54.2) (2026-12-28)

**Note:** Version bump only for package graphql-server-test

## [3.54.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.54.0...graphql-server-test@3.54.1) (2026-12-27)

### Bug Fixes

- **graphql:** remove /flush endpoints and API_FLUSH_TOKEN ([#2306](https://github.com/constructive-io/constructive/issues/2306)) ([0a8ed67](https://github.com/constructive-io/constructive/commit/0a8ed67d58df3054ee00b0aa689e671556da692c))

# [3.54.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.53.1...graphql-server-test@3.54.0) (2026-12-26)

### Features

- **agentic:** add thread status helper, approval waiting writers, and chat route status ([#2278](https://github.com/constructive-io/constructive/issues/2278)) ([a81a7e3](https://github.com/constructive-io/constructive/commit/a81a7e3b86e8ff0579b2e6d2b97ec4b8a3196dfe))
- **auth:** forward passkey user verification and MFA challenges ([#2296](https://github.com/constructive-io/constructive/issues/2296)) ([75a1cb3](https://github.com/constructive-io/constructive/commit/75a1cb3d8ad3ba458cb745949f1e40276bae0ec9))
- **graphile:** move site uploads to storage, reserve config path, add _meta.apis ([#2293](https://github.com/constructive-io/constructive/issues/2293)) ([d088c76](https://github.com/constructive-io/constructive/commit/d088c76a42d03dad118d9800828c1d1a6ff3f3b0))

## [3.53.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.53.0...graphql-server-test@3.53.1) (2026-12-25)

### Bug Fixes

- **server:** enforce Origin checks on cookie-authenticated requests ([#2281](https://github.com/constructive-io/constructive/issues/2281)) ([0c4479d](https://github.com/constructive-io/constructive/commit/0c4479d8a844184dca47295080f1dc017c598839))

# [3.53.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.52.0...graphql-server-test@3.53.0) (2026-12-25)

**Note:** Version bump only for package graphql-server-test

# [3.52.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.51.0...graphql-server-test@3.52.0) (2026-12-25)

### Bug Fixes

- **graphql-server:** refuse foreign and private tenant schemas ([#2275](https://github.com/constructive-io/constructive/issues/2275)) ([9bc0adf](https://github.com/constructive-io/constructive/commit/9bc0adfb3daa849a726a3b76d648149236a5951d))

### Features

- **graphql:** add opt-in generation-aware placement pool routing ([#2277](https://github.com/constructive-io/constructive/issues/2277)) ([cc42d6c](https://github.com/constructive-io/constructive/commit/cc42d6c4ce833deec03e62dc1bbe6381258b19d0))
- **graphql:** add shadow-read route comparison against router database ([#2272](https://github.com/constructive-io/constructive/issues/2272)) ([5f25588](https://github.com/constructive-io/constructive/commit/5f25588224504f72915adf8ddef34dd0f2a1d723))

# [3.51.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.50.0...graphql-server-test@3.51.0) (2026-12-25)

### Features

- **graphql:** add optional router database connection config ([#2263](https://github.com/constructive-io/constructive/issues/2263)) ([4082982](https://github.com/constructive-io/constructive/commit/4082982fa8ed2e4a0e727f00e1b84d34e4e0d9ee))

# [3.50.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.49.1...graphql-server-test@3.50.0) (2026-12-24)

### Features

- **graphile:** file.artifact(kind) field and artifactId on ragQuery sources ([#2245](https://github.com/constructive-io/constructive/issues/2245)) ([9e91f16](https://github.com/constructive-io/constructive/commit/9e91f16c42a72261368882d5aad2f3862624c408))

## [3.49.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.49.0...graphql-server-test@3.49.1) (2026-12-24)

**Note:** Version bump only for package graphql-server-test

# [3.49.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.8...graphql-server-test@3.49.0) (2026-12-23)

### Features

- **llm:** enable RAG in ConstructivePreset and route agentic router via AGENTIC_SERVER_URL ([#2242](https://github.com/constructive-io/constructive/issues/2242)) ([5303def](https://github.com/constructive-io/constructive/commit/5303deff06b8d3824b4b1d9131718fbff54ae7db))

## [3.48.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.7...graphql-server-test@3.48.8) (2026-12-22)

**Note:** Version bump only for package graphql-server-test

## [3.48.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.6...graphql-server-test@3.48.7) (2026-12-22)

### Bug Fixes

- **graphql-server,pg-cache:** reset each pooled connection before another request uses it ([#2226](https://github.com/constructive-io/constructive/issues/2226)) ([a78c009](https://github.com/constructive-io/constructive/commit/a78c009c065fcc9b403a8c56cdf4ebf066926835))
- **graphql-server:** answer a delete that matches no row as NOT_FOUND ([#2213](https://github.com/constructive-io/constructive/issues/2213)) ([23ead0d](https://github.com/constructive-io/constructive/commit/23ead0d68637d5201f6ddc2611aa192dc885b20a))

## [3.48.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.5...graphql-server-test@3.48.6) (2026-12-21)

**Note:** Version bump only for package graphql-server-test

## [3.48.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.4...graphql-server-test@3.48.5) (2026-12-21)

**Note:** Version bump only for package graphql-server-test

## [3.48.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.3...graphql-server-test@3.48.4) (2026-12-19)

**Note:** Version bump only for package graphql-server-test

## [3.48.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.2...graphql-server-test@3.48.3) (2026-12-19)

**Note:** Version bump only for package graphql-server-test

## [3.48.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.1...graphql-server-test@3.48.2) (2026-12-18)

### Bug Fixes

- **server:** answer a retryable 503 when a service keeps changing during its handler builds ([#2184](https://github.com/constructive-io/constructive/issues/2184)) ([49df04b](https://github.com/constructive-io/constructive/commit/49df04bbf5516d6ac08c9e39d552db6ad2de6bec))
- **server:** log structured GraphQL request summaries and quiet [auth] trace noise ([#2186](https://github.com/constructive-io/constructive/issues/2186)) ([21b2760](https://github.com/constructive-io/constructive/commit/21b2760513c5367105820eb396fe78009417166e))
- **server:** return retryable 503 on route-resolution race and stop double-eviction in flushService ([#2185](https://github.com/constructive-io/constructive/issues/2185)) ([b452015](https://github.com/constructive-io/constructive/commit/b452015a67985c94eee0111c91a140e05f031a3c))

## [3.48.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.48.0...graphql-server-test@3.48.1) (2026-12-15)

### Bug Fixes

- **graphile-cache:** give each realtime manager its own listener node ([#2167](https://github.com/constructive-io/constructive/issues/2167)) ([d949215](https://github.com/constructive-io/constructive/commit/d94921536b197d49ee68109c2e9add20b4d2279b))

# [3.48.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.7...graphql-server-test@3.48.0) (2026-12-14)

### Features

- **graphile:** replace CNC scoped introspection with PostGraphile 5.3 multipass introspection ([#2113](https://github.com/constructive-io/constructive/issues/2113)) ([2b9dbfd](https://github.com/constructive-io/constructive/commit/2b9dbfdba22f52ac2127b6f6d6519216a6a59f1b)), closes [#1910](https://github.com/constructive-io/constructive/issues/1910) [graphile/crystal#3288](https://github.com/graphile/crystal/issues/3288) [#3288](https://github.com/constructive-io/constructive/issues/3288) [#3288](https://github.com/constructive-io/constructive/issues/3288)

## [3.47.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.6...graphql-server-test@3.47.7) (2026-12-14)

**Note:** Version bump only for package graphql-server-test

## [3.47.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.5...graphql-server-test@3.47.6) (2026-12-14)

**Note:** Version bump only for package graphql-server-test

## [3.47.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.4...graphql-server-test@3.47.5) (2026-12-11)

### Bug Fixes

- **server:** reconnect realtime clients when their PostgreSQL listener is lost ([#2157](https://github.com/constructive-io/constructive/issues/2157)) ([b2f5ac3](https://github.com/constructive-io/constructive/commit/b2f5ac3e832878e832e9ef6228c3da1294a5fade)), closes [#2137](https://github.com/constructive-io/constructive/issues/2137) [constructive-db-integration-tests#141](https://github.com/constructive-db-integration-tests/issues/141)

## [3.47.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.3...graphql-server-test@3.47.4) (2026-12-09)

**Note:** Version bump only for package graphql-server-test

## [3.47.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.2...graphql-server-test@3.47.3) (2026-12-09)

**Note:** Version bump only for package graphql-server-test

## [3.47.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.1...graphql-server-test@3.47.2) (2026-12-09)

**Note:** Version bump only for package graphql-server-test

## [3.47.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.47.0...graphql-server-test@3.47.1) (2026-12-09)

**Note:** Version bump only for package graphql-server-test

# [3.47.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.46.2...graphql-server-test@3.47.0) (2026-12-05)

### Features

- **server:** webauthnStepUpBegin/Finish mark the session MFA-verified after a passkey tap ([#2145](https://github.com/constructive-io/constructive/issues/2145)) ([f5e50ae](https://github.com/constructive-io/constructive/commit/f5e50ae2a1818b90cdebdd8541dc8b02659e67ed))

## [3.46.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.46.1...graphql-server-test@3.46.2) (2026-12-05)

**Note:** Version bump only for package graphql-server-test

## [3.46.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.46.0...graphql-server-test@3.46.1) (2026-12-04)

**Note:** Version bump only for package graphql-server-test

# [3.46.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.6...graphql-server-test@3.46.0) (2026-12-04)

### Bug Fixes

- **captcha:** verify Turnstile tokens and gate the calls that send ([#2117](https://github.com/constructive-io/constructive/issues/2117)) ([a55f549](https://github.com/constructive-io/constructive/commit/a55f5492466913b2672ece0e7d7108088474685a))

### Features

- **captcha:** serve the challenge page the desktop app loads ([#2119](https://github.com/constructive-io/constructive/issues/2119)) ([8bec0dd](https://github.com/constructive-io/constructive/commit/8bec0dd15ea4ebbaf045369890fa32370b30c170)), closes [#2117](https://github.com/constructive-io/constructive/issues/2117)

## [3.45.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.5...graphql-server-test@3.45.6) (2026-12-04)

### Bug Fixes

- **codegen:** generated CLI parses JSON args, fails on rejected commands, keeps big numbers exact ([#2141](https://github.com/constructive-io/constructive/issues/2141)) ([670b9d0](https://github.com/constructive-io/constructive/commit/670b9d07c2715e29d373f4b2006827342f4aa20b))

## [3.45.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.4...graphql-server-test@3.45.5) (2026-12-04)

### Bug Fixes

- **graphql-server,graphql-env:** re-check the credentials of open WebSockets ([#2138](https://github.com/constructive-io/constructive/issues/2138)) ([ce48a0b](https://github.com/constructive-io/constructive/commit/ce48a0b33722055c3bacc0ef81b8eaa6f7c104e1))
- **graphql-server:** close a retired handler's WebSockets so clients resubscribe ([#2137](https://github.com/constructive-io/constructive/issues/2137)) ([4cdb9e1](https://github.com/constructive-io/constructive/commit/4cdb9e1d1954294538ead4ed350450409dcada3b))

## [3.45.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.3...graphql-server-test@3.45.4) (2026-12-04)

### Bug Fixes

- **graphile-search:** read BM25 indexes from each build's own introspection ([#2118](https://github.com/constructive-io/constructive/issues/2118)) ([941729d](https://github.com/constructive-io/constructive/commit/941729d744368b4799013a566fb1d8b70a4d9e9e))
- **graphql-server:** keep open WebSockets out of the HTTP request budget ([#2132](https://github.com/constructive-io/constructive/issues/2132)) ([0ab7e4c](https://github.com/constructive-io/constructive/commit/0ab7e4c301041a59b51302b534e22d843f16e132))

## [3.45.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.2...graphql-server-test@3.45.3) (2026-12-04)

### Bug Fixes

- **graphql-server,express-context:** keep read_only credentials from writing ([#2130](https://github.com/constructive-io/constructive/issues/2130)) ([e913347](https://github.com/constructive-io/constructive/commit/e913347a2f1ae904e4369585edfb4cd8273cd338))
- **graphql-server,graphql-explorer,pg-cache:** drain requests on SIGTERM before closing the pools ([#2123](https://github.com/constructive-io/constructive/issues/2123)) ([fdc9451](https://github.com/constructive-io/constructive/commit/fdc945155dfd03641dbf241c7d36b509a5cc6f0d)), closes [constructive-io/constructive-planning#1693](https://github.com/constructive-io/constructive-planning/issues/1693)

## [3.45.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.1...graphql-server-test@3.45.2) (2026-12-03)

### Bug Fixes

- **pg-cache,graphql-server:** give up on a database connection that went silent ([#2120](https://github.com/constructive-io/constructive/issues/2120)) ([c9d0eec](https://github.com/constructive-io/constructive/commit/c9d0eec1be58fdbd3524115fa8c349e3f2914140))

## [3.45.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.45.0...graphql-server-test@3.45.1) (2026-12-02)

**Note:** Version bump only for package graphql-server-test

# [3.45.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.44.2...graphql-server-test@3.45.0) (2026-12-02)

### Features

- **graphile-meta:** expose companion tables as derivedFrom/companions in _meta ([#2125](https://github.com/constructive-io/constructive/issues/2125)) ([b6c2cbd](https://github.com/constructive-io/constructive/commit/b6c2cbd3bc74e5f87f68aa67b05646a9a79cdd72))

## [3.44.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.44.1...graphql-server-test@3.44.2) (2026-11-30)

### Bug Fixes

- **presigned-url:** skip file URL fields that collide with a column's name (planning[#2609](https://github.com/constructive-io/constructive/issues/2609)) ([#2111](https://github.com/constructive-io/constructive/issues/2111)) ([154af4b](https://github.com/constructive-io/constructive/commit/154af4b468b4f082e07bd67cde22c1f09a29f7ec))

## [3.44.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.44.0...graphql-server-test@3.44.1) (2026-11-29)

**Note:** Version bump only for package graphql-server-test

# [3.44.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.9...graphql-server-test@3.44.0) (2026-11-28)

### Bug Fixes

- **deps:** bump inquirerer to 4.9.7 ([#2098](https://github.com/constructive-io/constructive/issues/2098)) ([ab0cd00](https://github.com/constructive-io/constructive/commit/ab0cd009d7fbae17da660ae0251474d1f449c2aa))
- **graphql-server:** bound concurrent cold schema builds and answer refusals with 503 ([#2092](https://github.com/constructive-io/constructive/issues/2092)) ([fa2cf31](https://github.com/constructive-io/constructive/commit/fa2cf310f7fced03d39d3249863c0c6eb423cd84))

## [3.43.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.8...graphql-server-test@3.43.9) (2026-11-26)

### Bug Fixes

- **pg-cache:** keep the server alive when a checked-out connection drops ([#2085](https://github.com/constructive-io/constructive/issues/2085)) ([b714bee](https://github.com/constructive-io/constructive/commit/b714beed620d523c61c5035c7462c46e93d48c4f))

## [3.43.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.7...graphql-server-test@3.43.8) (2026-11-26)

### Bug Fixes

- **presigned-url-plugin:** drop logical_key_retired, treat superseded as non-live ([#2070](https://github.com/constructive-io/constructive/issues/2070)) ([6db3646](https://github.com/constructive-io/constructive/commit/6db364658ed02cad58f5963475828567c41e506b))

## [3.43.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.6...graphql-server-test@3.43.7) (2026-11-26)

### Bug Fixes

- **presigned-url-plugin:** return coded errors for upload input refusals ([#2084](https://github.com/constructive-io/constructive/issues/2084)) ([0ff62e6](https://github.com/constructive-io/constructive/commit/0ff62e6fde4165502b00435a7c2d92898f50b0e6))

## [3.43.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.5...graphql-server-test@3.43.6) (2026-11-26)

### Bug Fixes

- **server:** mask raw PostgreSQL error text in GraphQL responses ([#2080](https://github.com/constructive-io/constructive/issues/2080)) ([0242696](https://github.com/constructive-io/constructive/commit/02426968c375cf7f6f51bef197ea5dfa96047162))

## [3.43.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.4...graphql-server-test@3.43.5) (2026-11-24)

**Note:** Version bump only for package graphql-server-test

## [3.43.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.3...graphql-server-test@3.43.4) (2026-11-24)

**Note:** Version bump only for package graphql-server-test

## [3.43.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.2...graphql-server-test@3.43.3) (2026-11-23)

### Bug Fixes

- **storage:** sign uploads for server-allocated object keys ([#2014](https://github.com/constructive-io/constructive/issues/2014)) ([bf443e9](https://github.com/constructive-io/constructive/commit/bf443e955a92c46ded652f36162162a81767bfe5))

### Reverts

- Revert "fix(storage): sign uploads for server-allocated object keys (#2014)" (#2064) ([f2e1ca9](https://github.com/constructive-io/constructive/commit/f2e1ca9b1eea00678242974d2a9e991ce6ec1f64)), closes [#2014](https://github.com/constructive-io/constructive/issues/2014) [#2064](https://github.com/constructive-io/constructive/issues/2064)

## [3.43.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.1...graphql-server-test@3.43.2) (2026-11-23)

**Note:** Version bump only for package graphql-server-test

## [3.43.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.43.0...graphql-server-test@3.43.1) (2026-11-23)

### Features

- **presigned-url:** download a stored image version by name ([#2053](https://github.com/constructive-io/constructive/issues/2053)) ([696dfd0](https://github.com/constructive-io/constructive/commit/696dfd002d59d7f600746a4ce788849c25c9176f))

# [3.43.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.13...graphql-server-test@3.43.0) (2026-11-22)

### Bug Fixes

- **server:** release a cached API's LISTEN client when its last subscription ends ([#2049](https://github.com/constructive-io/constructive/issues/2049)) ([3b80491](https://github.com/constructive-io/constructive/commit/3b804911e10c12d9dcf87bd3f0b21df6e19b5a22))

### Features

- **graphile-meta:** expose a file column's bucket binding on MetaFileField ([#2050](https://github.com/constructive-io/constructive/issues/2050)) ([334996e](https://github.com/constructive-io/constructive/commit/334996e5e1badbb156c926de24d81e5bc1015c40)), closes [constructive-io/constructive-planning#2565](https://github.com/constructive-io/constructive-planning/issues/2565)

## [3.42.13](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.12...graphql-server-test@3.42.13) (2026-11-21)

### Bug Fixes

- **search:** pick the tsvector query config from the request language ([#2047](https://github.com/constructive-io/constructive/issues/2047)) ([5a13201](https://github.com/constructive-io/constructive/commit/5a1320140fcfb01c58912ff7c131cd3f60c9dfed))

## [3.42.12](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.11...graphql-server-test@3.42.12) (2026-11-21)

### Bug Fixes

- **i18n:** localized reads on tenant APIs (physical table names + request languages) ([#2045](https://github.com/constructive-io/constructive/issues/2045)) ([836796e](https://github.com/constructive-io/constructive/commit/836796ef9ca06aaf91bbaf3e88f3110a1cd4dd20))

## [3.42.11](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.10...graphql-server-test@3.42.11) (2026-11-21)

**Note:** Version bump only for package graphql-server-test

## [3.42.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.9...graphql-server-test@3.42.10) (2026-11-21)

**Note:** Version bump only for package graphql-server-test

## [3.42.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.8...graphql-server-test@3.42.9) (2026-11-21)

**Note:** Version bump only for package graphql-server-test

## [3.42.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.7...graphql-server-test@3.42.8) (2026-11-21)

### Bug Fixes

- **realtime:** serve tenant GraphQL subscriptions over WS and generate them from endpoint schemas ([#2037](https://github.com/constructive-io/constructive/issues/2037)) ([56476d5](https://github.com/constructive-io/constructive/commit/56476d5843466571544392f710c476dfcbb2a01d))

## [3.42.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.6...graphql-server-test@3.42.7) (2026-11-19)

**Note:** Version bump only for package graphql-server-test

## [3.42.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.5...graphql-server-test@3.42.6) (2026-11-19)

**Note:** Version bump only for package graphql-server-test

## [3.42.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.4...graphql-server-test@3.42.5) (2026-11-18)

### Bug Fixes

- **express-context:** read the auth surface, compute and events modules through the database's login-only readers ([#2023](https://github.com/constructive-io/constructive/issues/2023)) ([d193aac](https://github.com/constructive-io/constructive/commit/d193aac3b619b6cc3aaec621b1ac14f5cab00112)), closes [constructive-db#4411](https://github.com/constructive-db/issues/4411)
- **express-context:** resolve agent chat from the org-scope agent module, through the login-only reader ([#2024](https://github.com/constructive-io/constructive/issues/2024)) ([2ce6deb](https://github.com/constructive-io/constructive/commit/2ce6deb24930c0ecaa836734194c47d38c91c49f))
- **graphql-server:** a flush makes rebuilt hosts read their settings again ([#2018](https://github.com/constructive-io/constructive/issues/2018)) ([278e12c](https://github.com/constructive-io/constructive/commit/278e12c2c32180583cd46cf8bb94c00ff7d3822c)), closes [constructive-planning#2539](https://github.com/constructive-planning/issues/2539)
- **server:** a refused credential on a REST route answers its HTTP status with a JSON error ([#2028](https://github.com/constructive-io/constructive/issues/2028)) ([29b71f0](https://github.com/constructive-io/constructive/commit/29b71f0a25bf160da98c056ca712ed49f8d2fcbb))
- **server:** chat routes carry the acting principal, write actor_id, survive a second turn, and report RLS and provider failures ([#2026](https://github.com/constructive-io/constructive/issues/2026)) ([0559e25](https://github.com/constructive-io/constructive/commit/0559e25277db0dc2fbd7fb89d88b84047ad37c5e))
- **server:** chat routes resolve an entity to the agent module of its own scope ([#2027](https://github.com/constructive-io/constructive/issues/2027)) ([eae302c](https://github.com/constructive-io/constructive/commit/eae302cb7aec48c74a387c470ae7c67d79d40f03))
- **server:** gate captcha on the mutation fields that execute ([#2022](https://github.com/constructive-io/constructive/issues/2022)) ([d32d3ab](https://github.com/constructive-io/constructive/commit/d32d3ab97c95162764d3e83a7e2aef9c2bfed0b1))
- **server:** return document-gate refusals with their registered error code ([#2025](https://github.com/constructive-io/constructive/issues/2025)) ([bbe2567](https://github.com/constructive-io/constructive/commit/bbe2567e0f249b03a2bb671563def01278e7c2e9))

## [3.42.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.3...graphql-server-test@3.42.4) (2026-11-17)

**Note:** Version bump only for package graphql-server-test

## [3.42.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.2...graphql-server-test@3.42.3) (2026-11-17)

**Note:** Version bump only for package graphql-server-test

## [3.42.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.1...graphql-server-test@3.42.2) (2026-11-17)

**Note:** Version bump only for package graphql-server-test

## [3.42.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.42.0...graphql-server-test@3.42.1) (2026-11-17)

**Note:** Version bump only for package graphql-server-test

# [3.42.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.41.0...graphql-server-test@3.42.0) (2026-11-16)

### Features

- **presigned-url:** one URL mechanism for every file-reference column ([a1ba7c6](https://github.com/constructive-io/constructive/commit/a1ba7c6c4c1d049f4eeebc7ce454dbba4faa6cb5))
- **presigned-url:** URLs for an image column and its own rendered versions ([3f72c41](https://github.com/constructive-io/constructive/commit/3f72c419cd4dc4e6628d69294925dcfdd3df1bde))

# [3.41.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.6...graphql-server-test@3.41.0) (2026-11-16)

### Features

- **graphile-meta:** grid metadata for keys, relations, files and type limits ([4c15806](https://github.com/constructive-io/constructive/commit/4c15806bab797746149640edea0c3967689f8b03))

## [3.40.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.5...graphql-server-test@3.40.6) (2026-11-16)

**Note:** Version bump only for package graphql-server-test

## [3.40.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.4...graphql-server-test@3.40.5) (2026-11-14)

### Bug Fixes

- **graphql:** recover schema caches after listener interruptions ([425c725](https://github.com/constructive-io/constructive/commit/425c725d3d1ee2393819d7474a0213f4dc69b781))

## [3.40.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.3...graphql-server-test@3.40.4) (2026-11-12)

**Note:** Version bump only for package graphql-server-test

## [3.40.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.2...graphql-server-test@3.40.3) (2026-11-11)

**Note:** Version bump only for package graphql-server-test

## [3.40.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.1...graphql-server-test@3.40.2) (2026-11-11)

**Note:** Version bump only for package graphql-server-test

## [3.40.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.40.0...graphql-server-test@3.40.1) (2026-11-11)

**Note:** Version bump only for package graphql-server-test

# [3.40.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.39.1...graphql-server-test@3.40.0) (2026-11-10)

### Features

- **uploads:** bind presigned PUT URLs to the file's SHA-256 checksum ([8df8ea6](https://github.com/constructive-io/constructive/commit/8df8ea64be5fb97ac29223ba32e35c0e507fea94))

## [3.39.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.39.0...graphql-server-test@3.39.1) (2026-11-09)

### Bug Fixes

- **graphql-server:** decide CORS per routed API and fail strictAuth closed ([04af3fd](https://github.com/constructive-io/constructive/commit/04af3fdde53d23ec1fe2bbc0b07b721dea6ca226))
- **graphql-server:** keep CORS on routing errors and send strictAuth refusal as 503 ([baf7eb3](https://github.com/constructive-io/constructive/commit/baf7eb31edcf36d882fb905b50b240a38775cb35))

# [3.39.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.6...graphql-server-test@3.39.0) (2026-11-09)

### Features

- **storage:** optional databaseId on uploadFile selects the file row's database ([bd01587](https://github.com/constructive-io/constructive/commit/bd01587bb1e60c480212a879320c054933742343))

## [3.38.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.5...graphql-server-test@3.38.6) (2026-11-08)

**Note:** Version bump only for package graphql-server-test

## [3.38.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.4...graphql-server-test@3.38.5) (2026-11-08)

**Note:** Version bump only for package graphql-server-test

## [3.38.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.3...graphql-server-test@3.38.4) (2026-11-06)

**Note:** Version bump only for package graphql-server-test

## [3.38.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.2...graphql-server-test@3.38.3) (2026-11-05)

**Note:** Version bump only for package graphql-server-test

## [3.38.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.1...graphql-server-test@3.38.2) (2026-11-05)

**Note:** Version bump only for package graphql-server-test

## [3.38.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.38.0...graphql-server-test@3.38.1) (2026-11-05)

**Note:** Version bump only for package graphql-server-test

# [3.38.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.37.1...graphql-server-test@3.38.0) (2026-11-05)

### Bug Fixes

- **graphile-llm:** RAG and embedText resolve the full request scope; gateway forwards max_tokens to Ollama ([3f2920c](https://github.com/constructive-io/constructive/commit/3f2920cfd7ead170e3c01c45aa62e8694dd006cd))

### Features

- **graphile-llm:** every model call goes through the gateway; no direct provider route ([81ec4f2](https://github.com/constructive-io/constructive/commit/81ec4f2e142e35cbe3ad1384ca4aacf8abc6d4a5))
- **graphile-llm:** route server-side embeddings and completions through the metered gateway ([037c1ed](https://github.com/constructive-io/constructive/commit/037c1ede0dab34c044e8af809f4487e3b7ab8093))

## [3.37.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.37.0...graphql-server-test@3.37.1) (2026-11-05)

**Note:** Version bump only for package graphql-server-test

# [3.37.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.6...graphql-server-test@3.37.0) (2026-11-05)

### Features

- **graphile:** remove multipart uploads and graphile-llm metering ([81d8c5f](https://github.com/constructive-io/constructive/commit/81d8c5fde4f2f1fb13197f3bb5fb5c419f988d27))

## [3.36.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.5...graphql-server-test@3.36.6) (2026-11-04)

### Bug Fixes

- **graphile-llm:** require exactly one of a vector column or its text companion on create/update ([e4d9350](https://github.com/constructive-io/constructive/commit/e4d93504f65ec8d3eaac6cff51149055192b226e))

## [3.36.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.4...graphql-server-test@3.36.5) (2026-11-04)

### Bug Fixes

- **graphile-llm:** require exactly one of vector or text on VectorNearbyInput ([a20df3d](https://github.com/constructive-io/constructive/commit/a20df3dc0bfdbfd55c0da0fd46e9e42a327fef63))

## [3.36.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.3...graphql-server-test@3.36.4) (2026-11-04)

**Note:** Version bump only for package graphql-server-test

## [3.36.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.2...graphql-server-test@3.36.3) (2026-11-04)

**Note:** Version bump only for package graphql-server-test

## [3.36.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.1...graphql-server-test@3.36.2) (2026-11-01)

**Note:** Version bump only for package graphql-server-test

## [3.36.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.36.0...graphql-server-test@3.36.1) (2026-10-29)

**Note:** Version bump only for package graphql-server-test

# [3.36.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.35.0...graphql-server-test@3.36.0) (2026-10-29)

### Features

- **db-tools,graphile-meta:** composed-app codegen, resumable provisions and form metadata in _meta ([#1919](https://github.com/constructive-io/constructive/issues/1919)) ([37fb805](https://github.com/constructive-io/constructive/commit/37fb80597dddf8538699f59d74b66fe2e5c827b6)), closes [constructive-db#4156](https://github.com/constructive-db/issues/4156)

# [3.35.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.34.5...graphql-server-test@3.35.0) (2026-10-28)

### Features

- **graphql-server:** load function-source only for the platform database ([4121631](https://github.com/constructive-io/constructive/commit/4121631a7fbed43385846dd01ec5d35d602c8dad))

## [3.34.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.34.4...graphql-server-test@3.34.5) (2026-10-28)

**Note:** Version bump only for package graphql-server-test

## [3.34.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.34.3...graphql-server-test@3.34.4) (2026-10-27)

### Bug Fixes

- **server:** attribute req.clientIp to the trusted proxy hop, not the leftmost X-Forwarded-For ([e4926dd](https://github.com/constructive-io/constructive/commit/e4926dd8907a545c70630d5927d6156375ee9780))

## [3.34.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.34.2...graphql-server-test@3.34.3) (2026-10-26)

**Note:** Version bump only for package graphql-server-test

## [3.34.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.34.1...graphql-server-test@3.34.2) (2026-10-26)

**Note:** Version bump only for package graphql-server-test

## [3.34.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.34.0...graphql-server-test@3.34.1) (2026-10-24)

**Note:** Version bump only for package graphql-server-test

# [3.34.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.7...graphql-server-test@3.34.0) (2026-10-24)

**Note:** Version bump only for package graphql-server-test

## [3.33.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.6...graphql-server-test@3.33.7) (2026-10-23)

**Note:** Version bump only for package graphql-server-test

## [3.33.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.5...graphql-server-test@3.33.6) (2026-10-22)

### Bug Fixes

- **graphql-server:** enforce CSRF on cookie-authenticated /fn and /v1 routes ([5290f78](https://github.com/constructive-io/constructive/commit/5290f78913dfd261b18db001565f0ff574eb9e2d))
- **graphql-server:** skip CSRF only when authenticate uses the Bearer token ([921fe56](https://github.com/constructive-io/constructive/commit/921fe568a9ee5c71f63e2a6c8383183484d41e94))

## [3.33.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.4...graphql-server-test@3.33.5) (2026-10-19)

**Note:** Version bump only for package graphql-server-test

## [3.33.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.3...graphql-server-test@3.33.4) (2026-10-17)

### Bug Fixes

- **bucket-provisioner:** return provisionRequestedAt as ISO text; refresh server-test schema snapshot ([152caee](https://github.com/constructive-io/constructive/commit/152caee163d01065791e0217c02969b353358be8))

## [3.33.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.2...graphql-server-test@3.33.3) (2026-10-16)

### Bug Fixes

- **graphql-server:** system lane runs as the service login; resolve hosts on tenant routing planes ([ae49734](https://github.com/constructive-io/constructive/commit/ae497343487430bb70b190c5b413b405eed0a0de)), closes [planning#2258](https://github.com/planning/issues/2258) [planning#2259](https://github.com/planning/issues/2259)
- login-side reads via login-only function_resolution readers; one routing schema (routing_public); generated provisioner on the request lane; server tests run as a NOBYPASSRLS login ([937c4fd](https://github.com/constructive-io/constructive/commit/937c4fd1e26b6ad3181d8d8ee3b0605e994d1245))
- no role switch anywhere; request-lane storage/i18n reads via claim-scoped SECURITY DEFINER readers; admin structure serves as the request role ([d41873d](https://github.com/constructive-io/constructive/commit/d41873d040aaecc3eba2ec48d85c7b045167c3a3))
- **server-test:** commit the handler-heap seed per schema so it fits CI's lock table ([2c5e397](https://github.com/constructive-io/constructive/commit/2c5e3975f37b4f00a97f2f9f3ad59d7bfeb4011f)), closes [#2261](https://github.com/constructive-io/constructive/issues/2261)
- webauthn verifier lane runs as the service login; seed.sqlfile fails on fixture SQL errors ([d976b26](https://github.com/constructive-io/constructive/commit/d976b2623fdb1c44f293f2c1b026cad14844641c)), closes [constructive-planning#2260](https://github.com/constructive-planning/issues/2260) [constructive-planning#2261](https://github.com/constructive-planning/issues/2261)

## [3.33.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.1...graphql-server-test@3.33.2) (2026-10-15)

### Bug Fixes

- **graphql-server:** scope handler introspection to API schemas and bound graphile cache by heap ([4460d89](https://github.com/constructive-io/constructive/commit/4460d89ec1d82beeeb95d38046b6613838e5a943))

## [3.33.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.33.0...graphql-server-test@3.33.1) (2026-10-14)

### Bug Fixes

- **presigned-url:** dedup only against rows whose bytes exist; expose maxBulkFiles on buckets ([2800576](https://github.com/constructive-io/constructive/commit/2800576f82924eadbabb473ebd6d05ed0b68ac89))

# [3.33.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.32.1...graphql-server-test@3.33.0) (2026-10-14)

**Note:** Version bump only for package graphql-server-test

## [3.32.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.32.0...graphql-server-test@3.32.1) (2026-10-14)

**Note:** Version bump only for package graphql-server-test

# [3.32.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.31.0...graphql-server-test@3.32.0) (2026-10-14)

### Bug Fixes

- reconcile pgpm login passwords and test direct server login ([6350e2a](https://github.com/constructive-io/constructive/commit/6350e2ac7f4f303865371a9efcffb48c42b1740b))

### Features

- opt in to login RLS bypass through pgpm user provisioning ([c637b77](https://github.com/constructive-io/constructive/commit/c637b77f75659a0fd5ef75ea3434c2fe7012d063))

# [3.31.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.30.2...graphql-server-test@3.31.0) (2026-10-14)

### Bug Fixes

- **server:** function-bindings gather read runs as the control role; strict test connects as the login ([21e08ea](https://github.com/constructive-io/constructive/commit/21e08ea6e16780c3221beff5d6899ba81b1947f7))

### Features

- **server:** run every control-plane query as api.controlRole (SET LOCAL ROLE) ([0c06623](https://github.com/constructive-io/constructive/commit/0c06623fd6796c37e19c962fb29e11fe88b733cc))

## [3.30.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.30.1...graphql-server-test@3.30.2) (2026-10-14)

### Bug Fixes

- **webauthn:** pass the verified challenge to webauthn_finish_registration ([2278e45](https://github.com/constructive-io/constructive/commit/2278e457fc2160e5914ffee29f6208d024739858))

## [3.30.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.30.0...graphql-server-test@3.30.1) (2026-10-13)

**Note:** Version bump only for package graphql-server-test

# [3.30.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.9...graphql-server-test@3.30.0) (2026-10-13)

### Bug Fixes

- **graphql-server:** never mask errors; same formatting in every environment ([783dfac](https://github.com/constructive-io/constructive/commit/783dfacef5254db8975756ddc243a7f423b6f245))
- **presigned-url:** refuse storage_module rows that name their own endpoint/provider/region for the platform credentials ([16d15f4](https://github.com/constructive-io/constructive/commit/16d15f480265de3bb54b052fea0b2d76200d10c0))
- **webauthn:** persist a verified registration through the verifier lane ([e8fdba8](https://github.com/constructive-io/constructive/commit/e8fdba80d076fc88287e1cb31f07c1a917d4bd24))

### Features

- **graphql-server:** WebAuthn passkey ceremony as GraphQL mutations ([46c4920](https://github.com/constructive-io/constructive/commit/46c492050a5c406f7ed85f303ccf3400260e2552))
- **storage:** storage coordinates come only from storage_module; STORAGE_* credentials are the only env ([44c4516](https://github.com/constructive-io/constructive/commit/44c4516f347e7021067914f1148ebd87cb2131fb))

## [3.29.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.8...graphql-server-test@3.29.9) (2026-10-13)

### Bug Fixes

- **csrf,graphql-server:** one-day CSRF cookie, session-cookie opt-out for native clients, signOut always clears the cookie ([d8d6c9c](https://github.com/constructive-io/constructive/commit/d8d6c9c0c912c96b2aa3aeb9a952807cbd45848c))
- **graphql-server:** only count auth mutations of the operation that executes ([b3a4628](https://github.com/constructive-io/constructive/commit/b3a462853cd210771f8faaebafd86b411631d7b7))

## [3.29.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.7...graphql-server-test@3.29.8) (2026-10-13)

**Note:** Version bump only for package graphql-server-test

## [3.29.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.6...graphql-server-test@3.29.7) (2026-10-12)

**Note:** Version bump only for package graphql-server-test

## [3.29.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.5...graphql-server-test@3.29.6) (2026-10-07)

**Note:** Version bump only for package graphql-server-test

## [3.29.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.4...graphql-server-test@3.29.5) (2026-10-02)

**Note:** Version bump only for package graphql-server-test

## [3.29.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.3...graphql-server-test@3.29.4) (2026-09-30)

**Note:** Version bump only for package graphql-server-test

## [3.29.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.2...graphql-server-test@3.29.3) (2026-09-24)

**Note:** Version bump only for package graphql-server-test

## [3.29.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.1...graphql-server-test@3.29.2) (2026-09-19)

**Note:** Version bump only for package graphql-server-test

## [3.29.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.29.0...graphql-server-test@3.29.1) (2026-09-17)

**Note:** Version bump only for package graphql-server-test

# [3.29.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.28.1...graphql-server-test@3.29.0) (2026-09-17)

**Note:** Version bump only for package graphql-server-test

## [3.28.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.28.0...graphql-server-test@3.28.1) (2026-09-17)

**Note:** Version bump only for package graphql-server-test

# [3.28.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.27.0...graphql-server-test@3.28.0) (2026-09-17)

**Note:** Version bump only for package graphql-server-test

# [3.27.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.26.3...graphql-server-test@3.27.0) (2026-09-17)

**Note:** Version bump only for package graphql-server-test

## [3.26.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.26.2...graphql-server-test@3.26.3) (2026-09-15)

**Note:** Version bump only for package graphql-server-test

## [3.26.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.26.1...graphql-server-test@3.26.2) (2026-09-08)

**Note:** Version bump only for package graphql-server-test

## [3.26.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.26.0...graphql-server-test@3.26.1) (2026-09-08)

**Note:** Version bump only for package graphql-server-test

# [3.26.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.25.0...graphql-server-test@3.26.0) (2026-09-06)

### Features

- **graphql-server:** record refusals as their error code via events record_error ([c0a1208](https://github.com/constructive-io/constructive/commit/c0a1208e83052dd28c819a15c68b906aac1af32a))

# [3.25.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.6...graphql-server-test@3.25.0) (2026-09-05)

### Features

- **graphql-server:** record principal.widening_refused after PRINCIPAL_CHILD_WIDENS ([37a6476](https://github.com/constructive-io/constructive/commit/37a64763a01485677fb89dc7de77b1c0473f87fc))

## [3.24.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.5...graphql-server-test@3.24.6) (2026-09-04)

**Note:** Version bump only for package graphql-server-test

## [3.24.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.4...graphql-server-test@3.24.5) (2026-09-03)

**Note:** Version bump only for package graphql-server-test

## [3.24.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.3...graphql-server-test@3.24.4) (2026-09-02)

### Bug Fixes

- **server:** attribute anonymous requests to the database they address ([ba2c055](https://github.com/constructive-io/constructive/commit/ba2c055893980b3b196c1f7d63a6c95fd0041cd9))

## [3.24.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.2...graphql-server-test@3.24.3) (2026-09-01)

**Note:** Version bump only for package graphql-server-test

## [3.24.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.1...graphql-server-test@3.24.2) (2026-09-01)

**Note:** Version bump only for package graphql-server-test

## [3.24.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.24.0...graphql-server-test@3.24.1) (2026-08-31)

**Note:** Version bump only for package graphql-server-test

# [3.24.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.23.1...graphql-server-test@3.24.0) (2026-08-28)

### Bug Fixes

- **storage:** align integration fixtures with reconciliation ([50c2322](https://github.com/constructive-io/constructive/commit/50c232207dc1377eac169d1ec7626e65999a9713))

### Features

- **storage:** make reconciler sole bucket minting driver ([e15c7b5](https://github.com/constructive-io/constructive/commit/e15c7b58e46490e157542874c07de0adb2d96479))

## [3.23.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.23.0...graphql-server-test@3.23.1) (2026-08-28)

**Note:** Version bump only for package graphql-server-test

# [3.23.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.22.1...graphql-server-test@3.23.0) (2026-08-28)

### Bug Fixes

- **storage:** validate recorder capabilities ([fb0bb59](https://github.com/constructive-io/constructive/commit/fb0bb59bfebdc44fe87a137d37a4ea5cebb05acd))

### Features

- **storage:** use generated file recorder for uploads ([52f26b9](https://github.com/constructive-io/constructive/commit/52f26b9584e7491e95794c6102606f6697e5d218))

## [3.22.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.22.0...graphql-server-test@3.22.1) (2026-08-27)

**Note:** Version bump only for package graphql-server-test

# [3.22.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.21.0...graphql-server-test@3.22.0) (2026-08-25)

**Note:** Version bump only for package graphql-server-test

# [3.21.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.20.3...graphql-server-test@3.21.0) (2026-08-24)

### Bug Fixes

- **graphql-server:** surface csrf errors as json ([4db3124](https://github.com/constructive-io/constructive/commit/4db3124dd737b04d2c406dee6b404d6fbdd8fee4))

## [3.20.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.20.2...graphql-server-test@3.20.3) (2026-08-19)

### Bug Fixes

- **uploads:** default an unregistered upload column by plane shape, not scope name ([1e32120](https://github.com/constructive-io/constructive/commit/1e32120e423d0893fd73e5fc4bbfec66d95dd9f0))

## [3.20.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.20.1...graphql-server-test@3.20.2) (2026-08-19)

**Note:** Version bump only for package graphql-server-test

## [3.20.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.20.0...graphql-server-test@3.20.1) (2026-08-18)

### Bug Fixes

- **uploads:** accept underscore-led keys, bound bucket names, dedup only live objects ([d10c9c3](https://github.com/constructive-io/constructive/commit/d10c9c3e68c376c8c197bf5f4b0c6f7af633f561))

# [3.20.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.19.3...graphql-server-test@3.20.0) (2026-08-18)

**Note:** Version bump only for package graphql-server-test

## [3.19.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.19.2...graphql-server-test@3.19.3) (2026-08-15)

**Note:** Version bump only for package graphql-server-test

## [3.19.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.19.1...graphql-server-test@3.19.2) (2026-08-15)

**Note:** Version bump only for package graphql-server-test

## [3.19.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.19.0...graphql-server-test@3.19.1) (2026-08-15)

**Note:** Version bump only for package graphql-server-test

# [3.19.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.18.0...graphql-server-test@3.19.0) (2026-08-14)

**Note:** Version bump only for package graphql-server-test

# [3.18.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.10...graphql-server-test@3.18.0) (2026-08-14)

### Features

- **coerce:** add domain coercers and route 12factor-env's validators through them ([b95329c](https://github.com/constructive-io/constructive/commit/b95329cea8d659bfa2672d30da2d71d251aa7c9b))

## [3.17.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.9...graphql-server-test@3.17.10) (2026-08-13)

**Note:** Version bump only for package graphql-server-test

## [3.17.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.8...graphql-server-test@3.17.9) (2026-08-13)

**Note:** Version bump only for package graphql-server-test

## [3.17.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.7...graphql-server-test@3.17.8) (2026-08-13)

### Bug Fixes

- **graphql-server:** attach the notify client's error handler before the LISTEN ([7de64ae](https://github.com/constructive-io/constructive/commit/7de64ae4e50df894d1d6df5bf4f4a63a1fce13e6))

## [3.17.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.6...graphql-server-test@3.17.7) (2026-08-10)

**Note:** Version bump only for package graphql-server-test

## [3.17.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.5...graphql-server-test@3.17.6) (2026-08-08)

**Note:** Version bump only for package graphql-server-test

## [3.17.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.4...graphql-server-test@3.17.5) (2026-08-07)

**Note:** Version bump only for package graphql-server-test

## [3.17.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.3...graphql-server-test@3.17.4) (2026-08-07)

**Note:** Version bump only for package graphql-server-test

## [3.17.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.2...graphql-server-test@3.17.3) (2026-08-06)

**Note:** Version bump only for package graphql-server-test

## [3.17.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.1...graphql-server-test@3.17.2) (2026-08-06)

**Note:** Version bump only for package graphql-server-test

## [3.17.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.17.0...graphql-server-test@3.17.1) (2026-08-05)

**Note:** Version bump only for package graphql-server-test

# [3.17.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.16.2...graphql-server-test@3.17.0) (2026-08-04)

### Features

- **cli:** one shared Constructive login store ([20cb70d](https://github.com/constructive-io/constructive/commit/20cb70ded9bc03f69613e8b5bcd0cb2174c03373))

## [3.16.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.16.1...graphql-server-test@3.16.2) (2026-08-03)

**Note:** Version bump only for package graphql-server-test

## [3.16.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.16.0...graphql-server-test@3.16.1) (2026-08-03)

**Note:** Version bump only for package graphql-server-test

# [3.16.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.15.1...graphql-server-test@3.16.0) (2026-08-02)

**Note:** Version bump only for package graphql-server-test

## [3.15.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.15.0...graphql-server-test@3.15.1) (2026-08-02)

**Note:** Version bump only for package graphql-server-test

# [3.15.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.14.0...graphql-server-test@3.15.0) (2026-08-01)

### Features

- **storage:** make bucket provisioning lazy by default (autoProvision: false) ([bf88496](https://github.com/constructive-io/constructive/commit/bf8849651a31b3031082f56981e9ed7038fe02b3))
- **storage:** tenant-aware eager bucket provisioning ([2f00655](https://github.com/constructive-io/constructive/commit/2f0065515206c3ed69debfdf105f8bf84d1237c0))

# [3.14.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.9...graphql-server-test@3.14.0) (2026-08-01)

### Features

- persist physical S3 bucket name on the bucket row at provision time ([c1ac393](https://github.com/constructive-io/constructive/commit/c1ac3936bc3b2b46bb721afcf778e500e2278862))

## [3.13.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.8...graphql-server-test@3.13.9) (2026-08-01)

**Note:** Version bump only for package graphql-server-test

## [3.13.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.7...graphql-server-test@3.13.8) (2026-08-01)

**Note:** Version bump only for package graphql-server-test

## [3.13.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.6...graphql-server-test@3.13.7) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.13.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.5...graphql-server-test@3.13.6) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.13.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.4...graphql-server-test@3.13.5) (2026-07-31)

### Bug Fixes

- **graphile-meta:** align metadata with final schema ([78b73eb](https://github.com/constructive-io/constructive/commit/78b73eb541ae0f4389bfb14619848dcebd9c78bf))

## [3.13.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.3...graphql-server-test@3.13.4) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.13.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.2...graphql-server-test@3.13.3) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.13.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.1...graphql-server-test@3.13.2) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.13.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.13.0...graphql-server-test@3.13.1) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

# [3.13.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.9...graphql-server-test@3.13.0) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.12.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.8...graphql-server-test@3.12.9) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.12.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.7...graphql-server-test@3.12.8) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.12.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.6...graphql-server-test@3.12.7) (2026-07-31)

**Note:** Version bump only for package graphql-server-test

## [3.12.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.5...graphql-server-test@3.12.6) (2026-07-30)

**Note:** Version bump only for package graphql-server-test

## [3.12.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.4...graphql-server-test@3.12.5) (2026-07-30)

**Note:** Version bump only for package graphql-server-test

## [3.12.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.3...graphql-server-test@3.12.4) (2026-07-30)

**Note:** Version bump only for package graphql-server-test

## [3.12.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.2...graphql-server-test@3.12.3) (2026-07-30)

**Note:** Version bump only for package graphql-server-test

## [3.12.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.1...graphql-server-test@3.12.2) (2026-07-30)

**Note:** Version bump only for package graphql-server-test

## [3.12.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.12.0...graphql-server-test@3.12.1) (2026-07-30)

**Note:** Version bump only for package graphql-server-test

# [3.12.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.11.0...graphql-server-test@3.12.0) (2026-07-29)

**Note:** Version bump only for package graphql-server-test

# [3.11.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.10.1...graphql-server-test@3.11.0) (2026-07-29)

**Note:** Version bump only for package graphql-server-test

## [3.10.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.10.0...graphql-server-test@3.10.1) (2026-07-29)

**Note:** Version bump only for package graphql-server-test

# [3.10.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.9.0...graphql-server-test@3.10.0) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

# [3.9.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.7...graphql-server-test@3.9.0) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.6...graphql-server-test@3.8.7) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.5...graphql-server-test@3.8.6) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.4...graphql-server-test@3.8.5) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.3...graphql-server-test@3.8.4) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.2...graphql-server-test@3.8.3) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.1...graphql-server-test@3.8.2) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

## [3.8.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.8.0...graphql-server-test@3.8.1) (2026-07-28)

**Note:** Version bump only for package graphql-server-test

# [3.8.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.7.0...graphql-server-test@3.8.0) (2026-07-27)

**Note:** Version bump only for package graphql-server-test

# [3.7.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.6.0...graphql-server-test@3.7.0) (2026-07-27)

**Note:** Version bump only for package graphql-server-test

# [3.6.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.5.2...graphql-server-test@3.6.0) (2026-07-27)

**Note:** Version bump only for package graphql-server-test

## [3.5.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.5.1...graphql-server-test@3.5.2) (2026-07-27)

**Note:** Version bump only for package graphql-server-test

## [3.5.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.5.0...graphql-server-test@3.5.1) (2026-07-27)

**Note:** Version bump only for package graphql-server-test

# [3.5.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.4.1...graphql-server-test@3.5.0) (2026-07-27)

### Bug Fixes

- **fixtures:** pin schema+grants-only plane packages (routing@4, catalog/apps@3.1, routing-platform@3) ([f2e640c](https://github.com/constructive-io/constructive/commit/f2e640c4bd3d3f0f50f2413e339ee0a975b6dcac))

### Features

- **fixtures:** install logical-name plane packages and drop legacy routing schema overrides ([b3a99ee](https://github.com/constructive-io/constructive/commit/b3a99ee95cb501a582b70612dfc29f3c423fe4dd))

## [3.4.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.4.0...graphql-server-test@3.4.1) (2026-07-27)

**Note:** Version bump only for package graphql-server-test

# [3.4.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.3.3...graphql-server-test@3.4.0) (2026-07-27)

### Features

- **server:** default the scoped routing plane to logical routing_public ([08ef699](https://github.com/constructive-io/constructive/commit/08ef699a1155788e58a840e9a624329ab095fca7))

## [3.3.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.3.2...graphql-server-test@3.3.3) (2026-07-26)

**Note:** Version bump only for package graphql-server-test

## [3.3.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.3.1...graphql-server-test@3.3.2) (2026-07-26)

**Note:** Version bump only for package graphql-server-test

## [3.3.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.3.0...graphql-server-test@3.3.1) (2026-07-26)

**Note:** Version bump only for package graphql-server-test

# [3.3.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.2.0...graphql-server-test@3.3.0) (2026-07-26)

**Note:** Version bump only for package graphql-server-test

# [3.2.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.1.1...graphql-server-test@3.2.0) (2026-07-26)

### Features

- install @constructive-db/routing-functions and drop the copied resolver fixture ([5221149](https://github.com/constructive-io/constructive/commit/522114904ad70014bf01b0793003c6d2ce9acb5c))
- remove default database; require an explicit database id ([31390df](https://github.com/constructive-io/constructive/commit/31390df350a6e5b816f402d19b29e9420bf2def9))
- split single-tenant dev server out of production graphql-server ([0709556](https://github.com/constructive-io/constructive/commit/070955672decec77d8de1919b9b0adb4ec615e5d))

## [3.1.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.1.0...graphql-server-test@3.1.1) (2026-07-26)

**Note:** Version bump only for package graphql-server-test

# [3.1.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.0.4...graphql-server-test@3.1.0) (2026-07-25)

### Features

- **server:** hard-break GraphQL runtime off services_public onto scoped routing plane ([d3059ef](https://github.com/constructive-io/constructive/commit/d3059efecb32fc128da04059688bd48ad24b74a5))

## [3.0.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.0.3...graphql-server-test@3.0.4) (2026-07-23)

**Note:** Version bump only for package graphql-server-test

## [3.0.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.0.2...graphql-server-test@3.0.3) (2026-07-23)

**Note:** Version bump only for package graphql-server-test

## [3.0.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.0.1...graphql-server-test@3.0.2) (2026-07-23)

**Note:** Version bump only for package graphql-server-test

## [3.0.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@3.0.0...graphql-server-test@3.0.1) (2026-07-22)

**Note:** Version bump only for package graphql-server-test

# [3.0.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.36.3...graphql-server-test@3.0.0) (2026-07-21)

**Note:** Version bump only for package graphql-server-test

## [2.36.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.36.2...graphql-server-test@2.36.3) (2026-07-21)

**Note:** Version bump only for package graphql-server-test

## [2.36.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.36.1...graphql-server-test@2.36.2) (2026-07-20)

**Note:** Version bump only for package graphql-server-test

## [2.36.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.36.0...graphql-server-test@2.36.1) (2026-07-20)

**Note:** Version bump only for package graphql-server-test

# [2.36.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.35.2...graphql-server-test@2.36.0) (2026-07-20)

### Features

- **meta:** add scalar encoding contracts to \_meta field types ([987aa87](https://github.com/constructive-io/constructive/commit/987aa8783166e8e8bf6afa61ae6f2164321e13b7))

## [2.35.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.35.1...graphql-server-test@2.35.2) (2026-07-18)

**Note:** Version bump only for package graphql-server-test

## [2.35.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.35.0...graphql-server-test@2.35.1) (2026-07-18)

**Note:** Version bump only for package graphql-server-test

# [2.35.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.34.0...graphql-server-test@2.35.0) (2026-07-18)

### Bug Fixes

- **fixtures:** remove anonymous grants shim; scope anonymous grants to the storage test scenario ([0190a8c](https://github.com/constructive-io/constructive/commit/0190a8c2652e134f6296d4704638c1427beb3729))
- **presigned-url:** resolve storage module config without the request role ([3996de5](https://github.com/constructive-io/constructive/commit/3996de5b083374d8beea9915b50608200aa3c2d5))

### Features

- **pgpm:** workspace-level install + ephemeral pgpm fixtures workspace ([b245b11](https://github.com/constructive-io/constructive/commit/b245b11ecc47710b832232189e1e6cfc9803f3cb))

# [2.34.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.33.3...graphql-server-test@2.34.0) (2026-07-18)

**Note:** Version bump only for package graphql-server-test

## [2.33.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.33.2...graphql-server-test@2.33.3) (2026-07-17)

**Note:** Version bump only for package graphql-server-test

## [2.33.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.33.1...graphql-server-test@2.33.2) (2026-07-17)

**Note:** Version bump only for package graphql-server-test

## [2.33.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.33.0...graphql-server-test@2.33.1) (2026-07-15)

**Note:** Version bump only for package graphql-server-test

# [2.33.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.32.1...graphql-server-test@2.33.0) (2026-07-14)

**Note:** Version bump only for package graphql-server-test

## [2.32.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.32.0...graphql-server-test@2.32.1) (2026-07-14)

**Note:** Version bump only for package graphql-server-test

# [2.32.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.31.1...graphql-server-test@2.32.0) (2026-07-13)

### Features

- inject jwt.claims.api_id provenance claim and add REST /fn routes ([0aa60ee](https://github.com/constructive-io/constructive/commit/0aa60ee7ccf2066a419301e1ec553119cde61bfb)), closes [constructive-io/constructive-planning#1149](https://github.com/constructive-io/constructive-planning/issues/1149)

## [2.31.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.31.0...graphql-server-test@2.31.1) (2026-07-13)

**Note:** Version bump only for package graphql-server-test

# [2.31.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.9...graphql-server-test@2.31.0) (2026-07-12)

**Note:** Version bump only for package graphql-server-test

## [2.30.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.8...graphql-server-test@2.30.9) (2026-07-12)

**Note:** Version bump only for package graphql-server-test

## [2.30.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.7...graphql-server-test@2.30.8) (2026-07-12)

**Note:** Version bump only for package graphql-server-test

## [2.30.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.6...graphql-server-test@2.30.7) (2026-07-11)

**Note:** Version bump only for package graphql-server-test

## [2.30.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.5...graphql-server-test@2.30.6) (2026-07-11)

**Note:** Version bump only for package graphql-server-test

## [2.30.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.4...graphql-server-test@2.30.5) (2026-07-10)

**Note:** Version bump only for package graphql-server-test

## [2.30.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.3...graphql-server-test@2.30.4) (2026-07-10)

**Note:** Version bump only for package graphql-server-test

## [2.30.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.2...graphql-server-test@2.30.3) (2026-07-08)

**Note:** Version bump only for package graphql-server-test

## [2.30.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.1...graphql-server-test@2.30.2) (2026-07-05)

**Note:** Version bump only for package graphql-server-test

## [2.30.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.30.0...graphql-server-test@2.30.1) (2026-06-28)

**Note:** Version bump only for package graphql-server-test

# [2.30.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.29.0...graphql-server-test@2.30.0) (2026-06-28)

**Note:** Version bump only for package graphql-server-test

# [2.29.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.28.0...graphql-server-test@2.29.0) (2026-06-28)

**Note:** Version bump only for package graphql-server-test

# [2.28.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.27.0...graphql-server-test@2.28.0) (2026-06-27)

**Note:** Version bump only for package graphql-server-test

# [2.27.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.26.3...graphql-server-test@2.27.0) (2026-06-27)

**Note:** Version bump only for package graphql-server-test

## [2.26.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.26.2...graphql-server-test@2.26.3) (2026-06-23)

**Note:** Version bump only for package graphql-server-test

## [2.26.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.26.1...graphql-server-test@2.26.2) (2026-06-22)

**Note:** Version bump only for package graphql-server-test

## [2.26.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.26.0...graphql-server-test@2.26.1) (2026-06-18)

**Note:** Version bump only for package graphql-server-test

# [2.26.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.14...graphql-server-test@2.26.0) (2026-06-17)

### Bug Fixes

- reorder MetaEnum type after MetaType in introspection snapshots ([7dc2afe](https://github.com/constructive-io/constructive/commit/7dc2afea6794ee96792995042daee6497e40994b))
- update introspection and schema snapshots for new meta types ([db76434](https://github.com/constructive-io/constructive/commit/db764344dd7891f5bd2a97f3ce12582ab5a6a556))

### Features

- **meta-schema:** expose enum metadata in \_meta field-level introspection ([06137fc](https://github.com/constructive-io/constructive/commit/06137fc18db4291dffb47d42513ed553e955e347))
- **meta-schema:** expose i18n and realtime metadata in \_meta query ([8b6b459](https://github.com/constructive-io/constructive/commit/8b6b459236611524b9e8be20f6fd51930fcfb508))

## [2.25.14](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.13...graphql-server-test@2.25.14) (2026-06-14)

**Note:** Version bump only for package graphql-server-test

## [2.25.13](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.12...graphql-server-test@2.25.13) (2026-06-14)

**Note:** Version bump only for package graphql-server-test

## [2.25.12](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.11...graphql-server-test@2.25.12) (2026-06-14)

**Note:** Version bump only for package graphql-server-test

## [2.25.11](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.10...graphql-server-test@2.25.11) (2026-06-14)

**Note:** Version bump only for package graphql-server-test

## [2.25.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.9...graphql-server-test@2.25.10) (2026-06-12)

**Note:** Version bump only for package graphql-server-test

## [2.25.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.8...graphql-server-test@2.25.9) (2026-06-11)

**Note:** Version bump only for package graphql-server-test

## [2.25.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.7...graphql-server-test@2.25.8) (2026-06-07)

**Note:** Version bump only for package graphql-server-test

## [2.25.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.6...graphql-server-test@2.25.7) (2026-06-06)

**Note:** Version bump only for package graphql-server-test

## [2.25.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.5...graphql-server-test@2.25.6) (2026-06-06)

**Note:** Version bump only for package graphql-server-test

## [2.25.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.4...graphql-server-test@2.25.5) (2026-06-05)

**Note:** Version bump only for package graphql-server-test

## [2.25.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.3...graphql-server-test@2.25.4) (2026-06-01)

**Note:** Version bump only for package graphql-server-test

## [2.25.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.2...graphql-server-test@2.25.3) (2026-06-01)

**Note:** Version bump only for package graphql-server-test

## [2.25.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.1...graphql-server-test@2.25.2) (2026-05-31)

**Note:** Version bump only for package graphql-server-test

## [2.25.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.25.0...graphql-server-test@2.25.1) (2026-05-31)

**Note:** Version bump only for package graphql-server-test

# [2.25.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.24.4...graphql-server-test@2.25.0) (2026-05-30)

### Bug Fixes

- add scope/prefix columns to storage_module test fixture ([5afb93f](https://github.com/constructive-io/constructive/commit/5afb93f6756a9dd181c4945b37697dd463f64f66))

## [2.24.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.24.3...graphql-server-test@2.24.4) (2026-05-29)

**Note:** Version bump only for package graphql-server-test

## [2.24.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.24.2...graphql-server-test@2.24.3) (2026-05-29)

**Note:** Version bump only for package graphql-server-test

## [2.24.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.24.1...graphql-server-test@2.24.2) (2026-05-24)

**Note:** Version bump only for package graphql-server-test

## [2.24.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.24.0...graphql-server-test@2.24.1) (2026-05-23)

**Note:** Version bump only for package graphql-server-test

# [2.24.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.23.0...graphql-server-test@2.24.0) (2026-05-23)

**Note:** Version bump only for package graphql-server-test

# [2.23.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.6...graphql-server-test@2.23.0) (2026-05-21)

### Features

- use real embedding token counts from @agentic-kit/ollama@2.0.0 ([1e84f7f](https://github.com/constructive-io/constructive/commit/1e84f7f8d5ea4440174aefb565ddc385e0f7285f))

## [2.22.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.5...graphql-server-test@2.22.6) (2026-05-21)

**Note:** Version bump only for package graphql-server-test

## [2.22.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.4...graphql-server-test@2.22.5) (2026-05-20)

**Note:** Version bump only for package graphql-server-test

## [2.22.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.3...graphql-server-test@2.22.4) (2026-05-19)

**Note:** Version bump only for package graphql-server-test

## [2.22.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.2...graphql-server-test@2.22.3) (2026-05-17)

**Note:** Version bump only for package graphql-server-test

## [2.22.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.1...graphql-server-test@2.22.2) (2026-05-15)

**Note:** Version bump only for package graphql-server-test

## [2.22.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.22.0...graphql-server-test@2.22.1) (2026-05-14)

**Note:** Version bump only for package graphql-server-test

# [2.22.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.10...graphql-server-test@2.22.0) (2026-05-14)

**Note:** Version bump only for package graphql-server-test

## [2.21.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.9...graphql-server-test@2.21.10) (2026-05-14)

**Note:** Version bump only for package graphql-server-test

## [2.21.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.8...graphql-server-test@2.21.9) (2026-05-14)

**Note:** Version bump only for package graphql-server-test

## [2.21.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.7...graphql-server-test@2.21.8) (2026-05-13)

**Note:** Version bump only for package graphql-server-test

## [2.21.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.6...graphql-server-test@2.21.7) (2026-05-13)

### Bug Fixes

- **codegen:** findFirst/findOne return single object ([#752](https://github.com/constructive-io/constructive/issues/752)) ([006b869](https://github.com/constructive-io/constructive/commit/006b869ef305dffc568a463789f428c8b0733958))

## [2.21.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.5...graphql-server-test@2.21.6) (2026-05-13)

### Bug Fixes

- add enable_bulk column to server-test seed fixture ([c4f0f2c](https://github.com/constructive-io/constructive/commit/c4f0f2c1476003768ad57bb8e4f3196077de6859))

## [2.21.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.4...graphql-server-test@2.21.5) (2026-05-12)

**Note:** Version bump only for package graphql-server-test

## [2.21.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.3...graphql-server-test@2.21.4) (2026-05-12)

**Note:** Version bump only for package graphql-server-test

## [2.21.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.2...graphql-server-test@2.21.3) (2026-05-11)

**Note:** Version bump only for package graphql-server-test

## [2.21.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.1...graphql-server-test@2.21.2) (2026-05-11)

**Note:** Version bump only for package graphql-server-test

## [2.21.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.21.0...graphql-server-test@2.21.1) (2026-05-11)

### Bug Fixes

- add enable_realtime column to test seed database_settings and api_settings ([def6aa9](https://github.com/constructive-io/constructive/commit/def6aa906ee9022d4cbc74ce60d3f6ec0a3b2b67))
- move async hashContent calls into beforeAll blocks ([2e11ee3](https://github.com/constructive-io/constructive/commit/2e11ee32bb88d20fb00410c712a176c13279e9cf))

# [2.21.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.20.1...graphql-server-test@2.21.0) (2026-05-11)

**Note:** Version bump only for package graphql-server-test

## [2.20.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.20.0...graphql-server-test@2.20.1) (2026-05-10)

**Note:** Version bump only for package graphql-server-test

# [2.20.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.19.5...graphql-server-test@2.20.0) (2026-05-10)

### Bug Fixes

- correct Alice API is_public, rename allAppFiles to appFiles, pre-seed private file for RLS test ([f93dc1d](https://github.com/constructive-io/constructive/commit/f93dc1de75ed95b02f8b782f1f82e9ca5ba38b67))
- correct mutation variable shapes and expand expectRlsDenied patterns ([3c71d06](https://github.com/constructive-io/constructive/commit/3c71d060665ce5a70715bed3acfed65e5808d433))
- handle masked errors and nested null in expectRlsDenied ([8c0d743](https://github.com/constructive-io/constructive/commit/8c0d743ba3e1ecea8c0817421fcb903eec41c086))
- replace invalid Mallory UUIDs (m is not hex) with valid fa-prefix UUIDs ([13e6b48](https://github.com/constructive-io/constructive/commit/13e6b4843e3bd582dee89c5c580d571434486cbc))
- revert superuser verification to use same HTTP path (addresses connection isolation concern) ([36ad127](https://github.com/constructive-io/constructive/commit/36ad127f85a8dec71db150d1e4274d5afb06740b))

### Features

- add Alice/Bob RLS + feature flag integration tests ([455ed81](https://github.com/constructive-io/constructive/commit/455ed816baf287a005f33c843bfb65e2aecc046a))
- expand integration tests with Mallory (3rd actor) and comprehensive RLS/attack scenarios ([e10c1cc](https://github.com/constructive-io/constructive/commit/e10c1cc87e490804307afd458c5ec6e0d801bc3c))

## [2.19.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.19.4...graphql-server-test@2.19.5) (2026-05-10)

**Note:** Version bump only for package graphql-server-test

## [2.19.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.19.3...graphql-server-test@2.19.4) (2026-05-09)

**Note:** Version bump only for package graphql-server-test

## [2.19.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.19.2...graphql-server-test@2.19.3) (2026-05-09)

**Note:** Version bump only for package graphql-server-test

## [2.19.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.19.1...graphql-server-test@2.19.2) (2026-05-09)

**Note:** Version bump only for package graphql-server-test

## [2.19.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.19.0...graphql-server-test@2.19.1) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

# [2.19.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.18.2...graphql-server-test@2.19.0) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

## [2.18.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.18.1...graphql-server-test@2.18.2) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

## [2.18.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.18.0...graphql-server-test@2.18.1) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

# [2.18.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.17.3...graphql-server-test@2.18.0) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

## [2.17.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.17.2...graphql-server-test@2.17.3) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

## [2.17.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.17.1...graphql-server-test@2.17.2) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

## [2.17.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.17.0...graphql-server-test@2.17.1) (2026-05-08)

**Note:** Version bump only for package graphql-server-test

# [2.17.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.16.0...graphql-server-test@2.17.0) (2026-05-07)

### Bug Fixes

- use collection query in upload test, regenerate snapshots ([9d5b071](https://github.com/constructive-io/constructive/commit/9d5b07174e59d8caa0b11992bfaefdbdc18b05e1))
- use where filter in upload test, regenerate snapshots ([ab4a772](https://github.com/constructive-io/constructive/commit/ab4a772a1c7d8b9141a53fdc084c24d9cf28b7b9))

### Features

- per-table storage middleware — upload fields on bucket types, delete middleware on file tables ([5003dc5](https://github.com/constructive-io/constructive/commit/5003dc5d85d21d5042572071b22fad1654f36881))

# [2.16.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.15.4...graphql-server-test@2.16.0) (2026-05-06)

**Note:** Version bump only for package graphql-server-test

## [2.15.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.15.3...graphql-server-test@2.15.4) (2026-05-06)

**Note:** Version bump only for package graphql-server-test

## [2.15.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.15.2...graphql-server-test@2.15.3) (2026-05-05)

### Bug Fixes

- update snapshots and test seeds for allow_custom_keys + content_hash columns ([87385a9](https://github.com/constructive-io/constructive/commit/87385a9be4510e836157c5d8bc7e3b9a096fc192))

## [2.15.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.15.1...graphql-server-test@2.15.2) (2026-05-05)

**Note:** Version bump only for package graphql-server-test

## [2.15.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.15.0...graphql-server-test@2.15.1) (2026-05-05)

**Note:** Version bump only for package graphql-server-test

# [2.15.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.14.1...graphql-server-test@2.15.0) (2026-05-04)

**Note:** Version bump only for package graphql-server-test

## [2.14.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.14.0...graphql-server-test@2.14.1) (2026-05-03)

### Bug Fixes

- update snapshots, tests, and seeds for storage simplification ([9b1a48a](https://github.com/constructive-io/constructive/commit/9b1a48ae65add780c0d005f8912cf70a4d7af078))

# [2.14.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.13.0...graphql-server-test@2.14.0) (2026-04-30)

**Note:** Version bump only for package graphql-server-test

# [2.13.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.12...graphql-server-test@2.13.0) (2026-04-29)

### Bug Fixes

- update server-test schema snapshot with status field ([47cc9b8](https://github.com/constructive-io/constructive/commit/47cc9b8ab7e45294212fc52b061ac6bc124194be))

### Features

- add status field to RequestUploadUrlPayload ([c61b5e9](https://github.com/constructive-io/constructive/commit/c61b5e9eef9a4e2f86ab859bd7f599f4abf8264d))

## [2.12.12](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.11...graphql-server-test@2.12.12) (2026-04-28)

**Note:** Version bump only for package graphql-server-test

## [2.12.11](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.10...graphql-server-test@2.12.11) (2026-04-27)

**Note:** Version bump only for package graphql-server-test

## [2.12.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.9...graphql-server-test@2.12.10) (2026-04-27)

### Bug Fixes

- add ./cli sub-path export to graphql-codegen and update imports ([0973c54](https://github.com/constructive-io/constructive/commit/0973c54331809ff848372f50b1210791e799906e))
- add graphql-query as devDependency of server-test for runtime sub-path resolution ([7993fb7](https://github.com/constructive-io/constructive/commit/7993fb758d4a5856f3fb41948ee867ef34c0ce00))
- add graphql-query to cli-e2e NODE_PATH for runtime sub-path resolution ([d4e917d](https://github.com/constructive-io/constructive/commit/d4e917d6777f18deba6c15eed9977ff3ab30dd82))
- remove exports map anti-pattern, use deep path imports per Constructive standard ([8b62982](https://github.com/constructive-io/constructive/commit/8b629820d641f20c5c90a2ad79f77ff84c3c15b1))

## [2.12.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.8...graphql-server-test@2.12.9) (2026-04-20)

**Note:** Version bump only for package graphql-server-test

## [2.12.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.7...graphql-server-test@2.12.8) (2026-04-20)

**Note:** Version bump only for package graphql-server-test

## [2.12.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.6...graphql-server-test@2.12.7) (2026-04-20)

**Note:** Version bump only for package graphql-server-test

## [2.12.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.5...graphql-server-test@2.12.6) (2026-04-19)

### Bug Fixes

- remove non-existent 'size' column from upload_requests INSERT ([da7d796](https://github.com/constructive-io/constructive/commit/da7d796be36a054864dc5bfa78c19f1c96e62dc2))

## [2.12.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.4...graphql-server-test@2.12.5) (2026-04-19)

### Bug Fixes

- update test fixture files table to use mime_type (no content_hash) ([7c1abf9](https://github.com/constructive-io/constructive/commit/7c1abf9293115589b381cc875c461bd1b92d630c))

## [2.12.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.3...graphql-server-test@2.12.4) (2026-04-19)

### Bug Fixes

- add membership_type column to test fixture storage_module table ([f3bd2fc](https://github.com/constructive-io/constructive/commit/f3bd2fc89b13faf511e807d4e1d93b80109661ca))
- correct snapshot UUID position and ProvisionBucketInput description ([37b5856](https://github.com/constructive-io/constructive/commit/37b5856e2a3a6661c51210960a4949158fc7710e))
- update introspection snapshots for ownerId field additions ([da81af9](https://github.com/constructive-io/constructive/commit/da81af952bd417d1022ee08e2051bc4943e28d92))

## [2.12.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.2...graphql-server-test@2.12.3) (2026-04-18)

**Note:** Version bump only for package graphql-server-test

## [2.12.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.1...graphql-server-test@2.12.2) (2026-04-18)

**Note:** Version bump only for package graphql-server-test

## [2.12.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.12.0...graphql-server-test@2.12.1) (2026-04-18)

**Note:** Version bump only for package graphql-server-test

# [2.12.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.11.4...graphql-server-test@2.12.0) (2026-04-18)

**Note:** Version bump only for package graphql-server-test

## [2.11.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.11.3...graphql-server-test@2.11.4) (2026-04-16)

**Note:** Version bump only for package graphql-server-test

## [2.11.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.11.2...graphql-server-test@2.11.3) (2026-04-14)

**Note:** Version bump only for package graphql-server-test

## [2.11.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.11.1...graphql-server-test@2.11.2) (2026-04-11)

**Note:** Version bump only for package graphql-server-test

## [2.11.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.11.0...graphql-server-test@2.11.1) (2026-04-10)

**Note:** Version bump only for package graphql-server-test

# [2.11.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.12...graphql-server-test@2.11.0) (2026-04-09)

**Note:** Version bump only for package graphql-server-test

## [2.10.12](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.11...graphql-server-test@2.10.12) (2026-04-04)

**Note:** Version bump only for package graphql-server-test

## [2.10.11](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.10...graphql-server-test@2.10.11) (2026-04-03)

**Note:** Version bump only for package graphql-server-test

## [2.10.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.9...graphql-server-test@2.10.10) (2026-04-02)

**Note:** Version bump only for package graphql-server-test

## [2.10.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.8...graphql-server-test@2.10.9) (2026-04-02)

**Note:** Version bump only for package graphql-server-test

## [2.10.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.7...graphql-server-test@2.10.8) (2026-04-02)

**Note:** Version bump only for package graphql-server-test

## [2.10.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.6...graphql-server-test@2.10.7) (2026-04-01)

**Note:** Version bump only for package graphql-server-test

## [2.10.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.5...graphql-server-test@2.10.6) (2026-03-31)

**Note:** Version bump only for package graphql-server-test

## [2.10.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.4...graphql-server-test@2.10.5) (2026-03-31)

**Note:** Version bump only for package graphql-server-test

## [2.10.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.3...graphql-server-test@2.10.4) (2026-03-31)

**Note:** Version bump only for package graphql-server-test

## [2.10.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.2...graphql-server-test@2.10.3) (2026-03-30)

**Note:** Version bump only for package graphql-server-test

## [2.10.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.1...graphql-server-test@2.10.2) (2026-03-30)

**Note:** Version bump only for package graphql-server-test

## [2.10.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.10.0...graphql-server-test@2.10.1) (2026-03-30)

**Note:** Version bump only for package graphql-server-test

# [2.10.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.7...graphql-server-test@2.10.0) (2026-03-28)

### Bug Fixes

- address PR feedback — type Table, clean imports, use APPSTASH_BASE_DIR, bump appstash 0.7.0 ([41c629a](https://github.com/constructive-io/constructive/commit/41c629a0bfd1bb327afc9f82673f08bb9da257e0))
- **server-test:** fix pgvector and \_meta test failures in CLI e2e ([62ac909](https://github.com/constructive-io/constructive/commit/62ac90905c7059c22108306ce6b024659f56fb07))
- **server-test:** pgvector test checks ok:false instead of rejection ([a4ea714](https://github.com/constructive-io/constructive/commit/a4ea7145959d4ded4a5680ba8a82d1053c93e2e8))

### Features

- **codegen:** pluggable embedding system with --auto-embed flag ([4665bb8](https://github.com/constructive-io/constructive/commit/4665bb879046074d86c8130096746562233809ee))

## [2.9.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.6...graphql-server-test@2.9.7) (2026-03-27)

**Note:** Version bump only for package graphql-server-test

## [2.9.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.5...graphql-server-test@2.9.6) (2026-03-27)

**Note:** Version bump only for package graphql-server-test

## [2.9.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.4...graphql-server-test@2.9.5) (2026-03-27)

**Note:** Version bump only for package graphql-server-test

## [2.9.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.3...graphql-server-test@2.9.4) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

## [2.9.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.2...graphql-server-test@2.9.3) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

## [2.9.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.1...graphql-server-test@2.9.2) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

## [2.9.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.9.0...graphql-server-test@2.9.1) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

# [2.9.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.6...graphql-server-test@2.9.0) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

## [2.8.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.5...graphql-server-test@2.8.6) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

## [2.8.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.4...graphql-server-test@2.8.5) (2026-03-26)

**Note:** Version bump only for package graphql-server-test

## [2.8.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.3...graphql-server-test@2.8.4) (2026-03-25)

**Note:** Version bump only for package graphql-server-test

## [2.8.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.2...graphql-server-test@2.8.3) (2026-03-25)

**Note:** Version bump only for package graphql-server-test

## [2.8.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.1...graphql-server-test@2.8.2) (2026-03-25)

**Note:** Version bump only for package graphql-server-test

## [2.8.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.8.0...graphql-server-test@2.8.1) (2026-03-24)

**Note:** Version bump only for package graphql-server-test

# [2.8.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.7.2...graphql-server-test@2.8.0) (2026-03-24)

**Note:** Version bump only for package graphql-server-test

## [2.7.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.7.1...graphql-server-test@2.7.2) (2026-03-21)

**Note:** Version bump only for package graphql-server-test

## [2.7.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.7.0...graphql-server-test@2.7.1) (2026-03-21)

**Note:** Version bump only for package graphql-server-test

# [2.7.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.10...graphql-server-test@2.7.0) (2026-03-20)

**Note:** Version bump only for package graphql-server-test

## [2.6.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.9...graphql-server-test@2.6.10) (2026-03-20)

**Note:** Version bump only for package graphql-server-test

## [2.6.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.8...graphql-server-test@2.6.9) (2026-03-20)

**Note:** Version bump only for package graphql-server-test

## [2.6.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.7...graphql-server-test@2.6.8) (2026-03-20)

**Note:** Version bump only for package graphql-server-test

## [2.6.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.6...graphql-server-test@2.6.7) (2026-03-19)

**Note:** Version bump only for package graphql-server-test

## [2.6.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.5...graphql-server-test@2.6.6) (2026-03-17)

**Note:** Version bump only for package graphql-server-test

## [2.6.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.4...graphql-server-test@2.6.5) (2026-03-17)

### Bug Fixes

- correct typo in server-test snapshot (extra period) ([0b77a70](https://github.com/constructive-io/constructive/commit/0b77a70843939388a3d5e526891c3e4179dd267b))
- remove TrgmSearchInput type from snapshots (no longer registered without intentional search) ([63e5593](https://github.com/constructive-io/constructive/commit/63e5593e03a3fd9df0431a70d0ea48c6ec188a1c))
- update snapshots to reflect trgm operators removed from StringFilter ([f08a328](https://github.com/constructive-io/constructive/commit/f08a328bf4c3d0e0a59ac9253d1ecb9f7772a355))
- use unicode smart quotes in BooleanFilter snapshot description ([f47c0c5](https://github.com/constructive-io/constructive/commit/f47c0c5399b4b3cb7f6d98be01c90ff47a4f229c))

## [2.6.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.3...graphql-server-test@2.6.4) (2026-03-16)

**Note:** Version bump only for package graphql-server-test

## [2.6.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.2...graphql-server-test@2.6.3) (2026-03-15)

**Note:** Version bump only for package graphql-server-test

## [2.6.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.1...graphql-server-test@2.6.2) (2026-03-15)

**Note:** Version bump only for package graphql-server-test

## [2.6.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.6.0...graphql-server-test@2.6.1) (2026-03-15)

**Note:** Version bump only for package graphql-server-test

# [2.6.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.5.4...graphql-server-test@2.6.0) (2026-03-14)

### Bug Fixes

- add missing blank line between UsersEdge and UserOrderBy in snapshot ([48c8332](https://github.com/constructive-io/constructive/commit/48c8332423e3a91976fc9aecb60053f887108c7b))
- add missing TagOrderBy enums to server-test snapshot ([1056255](https://github.com/constructive-io/constructive/commit/105625574982326c2098062dec4feb88fda8e038))
- allow empty filter objects in pgvector test, add relation filter types to schema snapshot ([8191c00](https://github.com/constructive-io/constructive/commit/8191c00846d1641d984d37514b46841a6755ce51))
- correct schema snapshot with relation filter types, smart quotes, and proper type ordering ([11f8873](https://github.com/constructive-io/constructive/commit/11f887330f975213d5e9d8f096813ef904197bdc))
- delete snapshot to let Jest regenerate with correct relation filter types ([e6bc127](https://github.com/constructive-io/constructive/commit/e6bc1272b480144ef5b472e3848ea73882426252))
- migrate remaining condition queries to filter, register filterBy behavior for pgCodecRelation, update schema snapshot with relation filter types ([5207254](https://github.com/constructive-io/constructive/commit/5207254ad96ec30100e93f6268137eaede1e4387))
- provide correct snapshot content for CI (no condition fields) ([eb9e5b8](https://github.com/constructive-io/constructive/commit/eb9e5b83954a79194e27f49bd1e612402d0251d4))
- update schema snapshot for {column}TrgmSimilarity naming convention ([a21fe61](https://github.com/constructive-io/constructive/commit/a21fe61a6a7896e011cad557211b33c53557b73f))
- update schema snapshots for pg_trgm plugin additions ([df3d6ce](https://github.com/constructive-io/constructive/commit/df3d6ceaee6a551fe7a3966f5f477ec18f28cc4d))
- update SIMILARITY_EMAIL orderBy enums in schema snapshot ([6789edd](https://github.com/constructive-io/constructive/commit/6789edd1ee793f3b26703ca9520dee02f0045081))
- update snapshots and test assertions for filter→where argument rename ([c3b4990](https://github.com/constructive-io/constructive/commit/c3b4990a02e7462e0421ca8635f6cfcd1e350670))
- update snapshots for unified search consolidation ([82d92a8](https://github.com/constructive-io/constructive/commit/82d92a86fa07bf25fad1e7363171dc0230594b82))
- update test references for unified search consolidation ([8fc3314](https://github.com/constructive-io/constructive/commit/8fc33147a5e803e366c4b3a513ea31918d072733))
- update tests and snapshots for condition deprecation ([10ed4c4](https://github.com/constructive-io/constructive/commit/10ed4c485e01cf7e8e964498b996494ea4345dcf))
- update tsvector filter test and server-test snapshot for new naming convention ([f9cd669](https://github.com/constructive-io/constructive/commit/f9cd669e27a0fe4baa08463725ad6773d514cf9b))

### Features

- rename filter argument to where (configurable via connectionFilterArgumentName) ([10b4fc6](https://github.com/constructive-io/constructive/commit/10b4fc6360774cd79fa936d442dfef4fa9e5f252))

## [2.5.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.5.3...graphql-server-test@2.5.4) (2026-03-13)

**Note:** Version bump only for package graphql-server-test

## [2.5.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.5.2...graphql-server-test@2.5.3) (2026-03-13)

**Note:** Version bump only for package graphql-server-test

## [2.5.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.5.1...graphql-server-test@2.5.2) (2026-03-12)

**Note:** Version bump only for package graphql-server-test

## [2.5.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.4.0...graphql-server-test@2.5.1) (2026-03-12)

**Note:** Version bump only for package graphql-server-test

# [2.5.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.4.0...graphql-server-test@2.5.0) (2026-03-12)

**Note:** Version bump only for package graphql-server-test

# [2.4.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.3.5...graphql-server-test@2.4.0) (2026-03-12)

**Note:** Version bump only for package graphql-server-test

## [2.3.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.3.4...graphql-server-test@2.3.5) (2026-03-12)

**Note:** Version bump only for package graphql-server-test

## [2.3.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.3.3...graphql-server-test@2.3.4) (2026-03-04)

**Note:** Version bump only for package graphql-server-test

## [2.3.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.3.2...graphql-server-test@2.3.3) (2026-03-04)

**Note:** Version bump only for package graphql-server-test

## [2.3.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.3.1...graphql-server-test@2.3.2) (2026-03-04)

**Note:** Version bump only for package graphql-server-test

## [2.3.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.3.0...graphql-server-test@2.3.1) (2026-03-03)

**Note:** Version bump only for package graphql-server-test

# [2.3.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.2.5...graphql-server-test@2.3.0) (2026-03-01)

**Note:** Version bump only for package graphql-server-test

## [2.2.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.2.4...graphql-server-test@2.2.5) (2026-03-01)

**Note:** Version bump only for package graphql-server-test

## [2.2.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.2.3...graphql-server-test@2.2.4) (2026-02-28)

**Note:** Version bump only for package graphql-server-test

## [2.2.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.2.2...graphql-server-test@2.2.3) (2026-02-28)

**Note:** Version bump only for package graphql-server-test

## [2.2.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.2.1...graphql-server-test@2.2.2) (2026-02-26)

**Note:** Version bump only for package graphql-server-test

## [2.2.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.2.0...graphql-server-test@2.2.1) (2026-02-25)

**Note:** Version bump only for package graphql-server-test

# [2.2.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.1.2...graphql-server-test@2.2.0) (2026-02-24)

**Note:** Version bump only for package graphql-server-test

## [2.1.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.1.1...graphql-server-test@2.1.2) (2026-02-24)

**Note:** Version bump only for package graphql-server-test

## [2.1.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.1.0...graphql-server-test@2.1.1) (2026-02-19)

**Note:** Version bump only for package graphql-server-test

# [2.1.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.0.1...graphql-server-test@2.1.0) (2026-02-19)

**Note:** Version bump only for package graphql-server-test

## [2.0.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@2.0.0...graphql-server-test@2.0.1) (2026-02-15)

**Note:** Version bump only for package graphql-server-test

# [2.0.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.1.1...graphql-server-test@2.0.0) (2026-02-13)

**Note:** Version bump only for package graphql-server-test

## [1.1.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.1.0...graphql-server-test@1.1.1) (2026-02-13)

**Note:** Version bump only for package graphql-server-test

# [1.1.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.0.5...graphql-server-test@1.1.0) (2026-02-09)

**Note:** Version bump only for package graphql-server-test

## [1.0.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.0.4...graphql-server-test@1.0.5) (2026-01-28)

**Note:** Version bump only for package graphql-server-test

## [1.0.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.0.3...graphql-server-test@1.0.4) (2026-01-27)

**Note:** Version bump only for package graphql-server-test

## [1.0.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.0.2...graphql-server-test@1.0.3) (2026-01-25)

**Note:** Version bump only for package graphql-server-test

## [1.0.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.0.1...graphql-server-test@1.0.2) (2026-01-24)

**Note:** Version bump only for package graphql-server-test

## [1.0.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@1.0.0...graphql-server-test@1.0.1) (2026-01-24)

**Note:** Version bump only for package graphql-server-test

# [1.0.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.10...graphql-server-test@1.0.0) (2026-01-24)

**Note:** Version bump only for package graphql-server-test

## [0.4.10](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.9...graphql-server-test@0.4.10) (2026-01-22)

**Note:** Version bump only for package graphql-server-test

## [0.4.9](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.8...graphql-server-test@0.4.9) (2026-01-22)

**Note:** Version bump only for package graphql-server-test

## [0.4.8](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.7...graphql-server-test@0.4.8) (2026-01-22)

**Note:** Version bump only for package graphql-server-test

## [0.4.7](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.6...graphql-server-test@0.4.7) (2026-01-21)

**Note:** Version bump only for package graphql-server-test

## [0.4.6](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.5...graphql-server-test@0.4.6) (2026-01-21)

**Note:** Version bump only for package graphql-server-test

## [0.4.5](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.4...graphql-server-test@0.4.5) (2026-01-21)

**Note:** Version bump only for package graphql-server-test

## [0.4.4](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.3...graphql-server-test@0.4.4) (2026-01-21)

**Note:** Version bump only for package graphql-server-test

## [0.4.3](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.2...graphql-server-test@0.4.3) (2026-01-21)

### Bug Fixes

- **graphql-server-test:** fix IPv6/IPv4 mismatch and update tests ([8aa6a92](https://github.com/constructive-io/constructive/commit/8aa6a923dbbad5f7c8f6ed8fb94369f3af8a6bc6))
- **graphql-server-test:** wait for server to be listening before getting address ([4dff024](https://github.com/constructive-io/constructive/commit/4dff024915662eada8218527936d23be7f6863fb))

## [0.4.2](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.1...graphql-server-test@0.4.2) (2026-01-21)

**Note:** Version bump only for package graphql-server-test

## [0.4.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.4.0...graphql-server-test@0.4.1) (2026-01-21)

### Bug Fixes

- **graphql-server-test:** close caches on server stop to prevent test hanging ([47d961a](https://github.com/constructive-io/constructive/commit/47d961abdeb62703c1b91280a2eaed6150d85af8))

# [0.4.0](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.3.1...graphql-server-test@0.4.0) (2026-01-21)

### Features

- **graphql-server-test:** expose full ApiOptions for server configuration ([44d5fbe](https://github.com/constructive-io/constructive/commit/44d5fbe8d74745cc48dfaeec1eaded163cc29b17))

## [0.3.1](https://github.com/constructive-io/constructive/compare/graphql-server-test@0.3.0...graphql-server-test@0.3.1) (2026-01-21)

**Note:** Version bump only for package graphql-server-test

# 0.3.0 (2026-01-21)

### Features

- **graphql-server-test:** add new GraphQL server testing package with SuperTest ([32ace31](https://github.com/constructive-io/constructive/commit/32ace311ad6577be8fa6d176d2b3dd32ab79a03c))

# 0.2.0 (2026-01-21)

### Features

- **graphql-server-test:** add new GraphQL server testing package with SuperTest ([32ace31](https://github.com/constructive-io/constructive/commit/32ace311ad6577be8fa6d176d2b3dd32ab79a03c))
