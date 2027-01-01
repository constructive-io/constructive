# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [3.34.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.34.0...pg-cache@3.34.1) (2027-01-01)

**Note:** Version bump only for package pg-cache

# [3.34.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.33.2...pg-cache@3.34.0) (2026-12-29)

**Note:** Version bump only for package pg-cache

## [3.33.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.33.1...pg-cache@3.33.2) (2026-12-29)

**Note:** Version bump only for package pg-cache

## [3.33.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.33.0...pg-cache@3.33.1) (2026-12-25)

**Note:** Version bump only for package pg-cache

# [3.33.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.32.0...pg-cache@3.33.0) (2026-12-25)

**Note:** Version bump only for package pg-cache

# [3.32.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.12...pg-cache@3.32.0) (2026-12-25)

### Bug Fixes

- harden pg-cache and runners against network, DNS, and Postgres outages ([#2271](https://github.com/constructive-io/constructive/issues/2271)) ([82b22fe](https://github.com/constructive-io/constructive/commit/82b22fe796855e86a8676ba59969e92e40645d67))

### Features

- **graphql:** add opt-in generation-aware placement pool routing ([#2277](https://github.com/constructive-io/constructive/issues/2277)) ([cc42d6c](https://github.com/constructive-io/constructive/commit/cc42d6c4ce833deec03e62dc1bbe6381258b19d0))

## [3.31.12](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.11...pg-cache@3.31.12) (2026-12-25)

### Bug Fixes

- **pg-cache:** avoid leaking pools when getPgPool races with close() ([#2266](https://github.com/constructive-io/constructive/issues/2266)) ([541fccf](https://github.com/constructive-io/constructive/commit/541fccfcfee4f59ea9b63bb95978ce594f410210))
- **pg-cache:** key pools by connection identity ([#2262](https://github.com/constructive-io/constructive/issues/2262)) ([c768161](https://github.com/constructive-io/constructive/commit/c76816198985bcf1bdcccb213a759af53eb2f75d))

## [3.31.11](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.10...pg-cache@3.31.11) (2026-12-22)

### Bug Fixes

- **graphql-server,pg-cache:** reset each pooled connection before another request uses it ([#2226](https://github.com/constructive-io/constructive/issues/2226)) ([a78c009](https://github.com/constructive-io/constructive/commit/a78c009c065fcc9b403a8c56cdf4ebf066926835))

## [3.31.10](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.9...pg-cache@3.31.10) (2026-12-19)

**Note:** Version bump only for package pg-cache

## [3.31.9](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.8...pg-cache@3.31.9) (2026-12-14)

**Note:** Version bump only for package pg-cache

## [3.31.8](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.7...pg-cache@3.31.8) (2026-12-09)

**Note:** Version bump only for package pg-cache

## [3.31.7](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.6...pg-cache@3.31.7) (2026-12-09)

**Note:** Version bump only for package pg-cache

## [3.31.6](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.5...pg-cache@3.31.6) (2026-12-05)

**Note:** Version bump only for package pg-cache

## [3.31.5](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.4...pg-cache@3.31.5) (2026-12-04)

**Note:** Version bump only for package pg-cache

## [3.31.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.3...pg-cache@3.31.4) (2026-12-04)

### Bug Fixes

- **graphql-server,graphql-explorer,pg-cache:** drain requests on SIGTERM before closing the pools ([#2123](https://github.com/constructive-io/constructive/issues/2123)) ([fdc9451](https://github.com/constructive-io/constructive/commit/fdc945155dfd03641dbf241c7d36b509a5cc6f0d)), closes [constructive-io/constructive-planning#1693](https://github.com/constructive-io/constructive-planning/issues/1693)

## [3.31.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.2...pg-cache@3.31.3) (2026-12-03)

### Bug Fixes

- **pg-cache,graphql-server:** give up on a database connection that went silent ([#2120](https://github.com/constructive-io/constructive/issues/2120)) ([c9d0eec](https://github.com/constructive-io/constructive/commit/c9d0eec1be58fdbd3524115fa8c349e3f2914140))

## [3.31.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.1...pg-cache@3.31.2) (2026-12-02)

**Note:** Version bump only for package pg-cache

## [3.31.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.31.0...pg-cache@3.31.1) (2026-11-30)

**Note:** Version bump only for package pg-cache

# [3.31.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.7...pg-cache@3.31.0) (2026-11-28)

**Note:** Version bump only for package pg-cache

## [3.30.7](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.6...pg-cache@3.30.7) (2026-11-26)

### Bug Fixes

- **pg-cache:** keep the server alive when a checked-out connection drops ([#2085](https://github.com/constructive-io/constructive/issues/2085)) ([b714bee](https://github.com/constructive-io/constructive/commit/b714beed620d523c61c5035c7462c46e93d48c4f))

## [3.30.6](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.5...pg-cache@3.30.6) (2026-11-26)

**Note:** Version bump only for package pg-cache

## [3.30.5](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.4...pg-cache@3.30.5) (2026-11-26)

**Note:** Version bump only for package pg-cache

## [3.30.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.3...pg-cache@3.30.4) (2026-11-23)

**Note:** Version bump only for package pg-cache

## [3.30.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.2...pg-cache@3.30.3) (2026-11-19)

**Note:** Version bump only for package pg-cache

## [3.30.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.1...pg-cache@3.30.2) (2026-11-17)

**Note:** Version bump only for package pg-cache

## [3.30.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.30.0...pg-cache@3.30.1) (2026-11-09)

**Note:** Version bump only for package pg-cache

# [3.30.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.8...pg-cache@3.30.0) (2026-10-14)

**Note:** Version bump only for package pg-cache

## [3.29.8](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.7...pg-cache@3.29.8) (2026-10-14)

**Note:** Version bump only for package pg-cache

## [3.29.7](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.6...pg-cache@3.29.7) (2026-10-13)

**Note:** Version bump only for package pg-cache

## [3.29.6](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.5...pg-cache@3.29.6) (2026-10-13)

**Note:** Version bump only for package pg-cache

## [3.29.5](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.4...pg-cache@3.29.5) (2026-10-12)

**Note:** Version bump only for package pg-cache

## [3.29.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.3...pg-cache@3.29.4) (2026-10-02)

**Note:** Version bump only for package pg-cache

## [3.29.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.2...pg-cache@3.29.3) (2026-09-24)

**Note:** Version bump only for package pg-cache

## [3.29.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.1...pg-cache@3.29.2) (2026-09-19)

**Note:** Version bump only for package pg-cache

## [3.29.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.29.0...pg-cache@3.29.1) (2026-09-17)

**Note:** Version bump only for package pg-cache

# [3.29.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.28.0...pg-cache@3.29.0) (2026-09-17)

**Note:** Version bump only for package pg-cache

# [3.28.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.6...pg-cache@3.28.0) (2026-09-17)

**Note:** Version bump only for package pg-cache

## [3.27.6](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.5...pg-cache@3.27.6) (2026-09-15)

**Note:** Version bump only for package pg-cache

## [3.27.5](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.4...pg-cache@3.27.5) (2026-09-08)

**Note:** Version bump only for package pg-cache

## [3.27.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.3...pg-cache@3.27.4) (2026-09-04)

**Note:** Version bump only for package pg-cache

## [3.27.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.2...pg-cache@3.27.3) (2026-09-03)

**Note:** Version bump only for package pg-cache

## [3.27.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.1...pg-cache@3.27.2) (2026-09-01)

**Note:** Version bump only for package pg-cache

## [3.27.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.27.0...pg-cache@3.27.1) (2026-08-28)

**Note:** Version bump only for package pg-cache

# [3.27.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.26.1...pg-cache@3.27.0) (2026-08-18)

**Note:** Version bump only for package pg-cache

## [3.26.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.26.0...pg-cache@3.26.1) (2026-08-15)

**Note:** Version bump only for package pg-cache

# [3.26.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.7...pg-cache@3.26.0) (2026-08-14)

**Note:** Version bump only for package pg-cache

## [3.25.7](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.6...pg-cache@3.25.7) (2026-08-14)

**Note:** Version bump only for package pg-cache

## [3.25.6](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.5...pg-cache@3.25.6) (2026-08-13)

**Note:** Version bump only for package pg-cache

## [3.25.5](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.4...pg-cache@3.25.5) (2026-08-13)

**Note:** Version bump only for package pg-cache

## [3.25.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.3...pg-cache@3.25.4) (2026-08-06)

**Note:** Version bump only for package pg-cache

## [3.25.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.2...pg-cache@3.25.3) (2026-08-05)

**Note:** Version bump only for package pg-cache

## [3.25.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.1...pg-cache@3.25.2) (2026-08-04)

**Note:** Version bump only for package pg-cache

## [3.25.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.25.0...pg-cache@3.25.1) (2026-08-03)

**Note:** Version bump only for package pg-cache

# [3.25.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.24.3...pg-cache@3.25.0) (2026-08-02)

**Note:** Version bump only for package pg-cache

## [3.24.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.24.2...pg-cache@3.24.3) (2026-08-01)

**Note:** Version bump only for package pg-cache

## [3.24.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.24.1...pg-cache@3.24.2) (2026-07-31)

**Note:** Version bump only for package pg-cache

## [3.24.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.24.0...pg-cache@3.24.1) (2026-07-31)

**Note:** Version bump only for package pg-cache

# [3.24.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.23.5...pg-cache@3.24.0) (2026-07-31)

**Note:** Version bump only for package pg-cache

## [3.23.5](https://github.com/constructive-io/constructive/compare/pg-cache@3.23.4...pg-cache@3.23.5) (2026-07-31)

**Note:** Version bump only for package pg-cache

## [3.23.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.23.3...pg-cache@3.23.4) (2026-07-30)

**Note:** Version bump only for package pg-cache

## [3.23.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.23.2...pg-cache@3.23.3) (2026-07-30)

**Note:** Version bump only for package pg-cache

## [3.23.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.23.1...pg-cache@3.23.2) (2026-07-30)

**Note:** Version bump only for package pg-cache

## [3.23.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.23.0...pg-cache@3.23.1) (2026-07-30)

**Note:** Version bump only for package pg-cache

# [3.23.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.22.0...pg-cache@3.23.0) (2026-07-29)

**Note:** Version bump only for package pg-cache

# [3.22.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.21.1...pg-cache@3.22.0) (2026-07-29)

**Note:** Version bump only for package pg-cache

## [3.21.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.21.0...pg-cache@3.21.1) (2026-07-29)

**Note:** Version bump only for package pg-cache

# [3.21.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.20.0...pg-cache@3.21.0) (2026-07-28)

**Note:** Version bump only for package pg-cache

# [3.20.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.19.2...pg-cache@3.20.0) (2026-07-28)

**Note:** Version bump only for package pg-cache

## [3.19.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.19.1...pg-cache@3.19.2) (2026-07-28)

**Note:** Version bump only for package pg-cache

## [3.19.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.19.0...pg-cache@3.19.1) (2026-07-28)

**Note:** Version bump only for package pg-cache

# [3.19.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.18.0...pg-cache@3.19.0) (2026-07-27)

**Note:** Version bump only for package pg-cache

# [3.18.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.17.0...pg-cache@3.18.0) (2026-07-27)

**Note:** Version bump only for package pg-cache

# [3.17.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.16.2...pg-cache@3.17.0) (2026-07-27)

**Note:** Version bump only for package pg-cache

## [3.16.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.16.1...pg-cache@3.16.2) (2026-07-26)

**Note:** Version bump only for package pg-cache

## [3.16.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.16.0...pg-cache@3.16.1) (2026-07-26)

**Note:** Version bump only for package pg-cache

# [3.16.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.15.3...pg-cache@3.16.0) (2026-07-26)

**Note:** Version bump only for package pg-cache

## [3.15.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.15.2...pg-cache@3.15.3) (2026-07-25)

**Note:** Version bump only for package pg-cache

## [3.15.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.15.1...pg-cache@3.15.2) (2026-07-18)

**Note:** Version bump only for package pg-cache

## [3.15.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.15.0...pg-cache@3.15.1) (2026-07-18)

**Note:** Version bump only for package pg-cache

# [3.15.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.14.4...pg-cache@3.15.0) (2026-07-12)

**Note:** Version bump only for package pg-cache

## [3.14.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.14.3...pg-cache@3.14.4) (2026-07-12)

**Note:** Version bump only for package pg-cache

## [3.14.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.14.2...pg-cache@3.14.3) (2026-07-11)

**Note:** Version bump only for package pg-cache

## [3.14.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.14.1...pg-cache@3.14.2) (2026-07-11)

**Note:** Version bump only for package pg-cache

## [3.14.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.14.0...pg-cache@3.14.1) (2026-07-10)

**Note:** Version bump only for package pg-cache

# [3.14.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.13.1...pg-cache@3.14.0) (2026-07-10)

### Features

- **pg-cache:** pluggable pool-factory seam (default = pg.Pool) ([46a59ed](https://github.com/constructive-io/constructive/commit/46a59ed9c4822b9060076646458844a311fc3cd8))
- **pglite:** add @pgpmjs/pglite-adapter (in-process PGlite driver) ([8e00052](https://github.com/constructive-io/constructive/commit/8e00052c496524731291ab48b78730c625850289))

## [3.13.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.13.0...pg-cache@3.13.1) (2026-07-08)

**Note:** Version bump only for package pg-cache

# [3.13.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.12.1...pg-cache@3.13.0) (2026-06-28)

**Note:** Version bump only for package pg-cache

## [3.12.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.12.0...pg-cache@3.12.1) (2026-06-22)

**Note:** Version bump only for package pg-cache

# [3.12.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.11.1...pg-cache@3.12.0) (2026-05-30)

**Note:** Version bump only for package pg-cache

## [3.11.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.11.0...pg-cache@3.11.1) (2026-05-29)

**Note:** Version bump only for package pg-cache

# [3.11.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.10.1...pg-cache@3.11.0) (2026-05-23)

### Features

- **pg-cache:** make pool cache configurable via env vars + align cache limits ([c6326d7](https://github.com/constructive-io/constructive/commit/c6326d7913030554a12170cba4d4d5521d807d22))

## [3.10.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.10.0...pg-cache@3.10.1) (2026-05-21)

**Note:** Version bump only for package pg-cache

# [3.10.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.9.1...pg-cache@3.10.0) (2026-05-14)

**Note:** Version bump only for package pg-cache

## [3.9.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.9.0...pg-cache@3.9.1) (2026-05-11)

**Note:** Version bump only for package pg-cache

# [3.9.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.8.0...pg-cache@3.9.0) (2026-05-11)

**Note:** Version bump only for package pg-cache

# [3.8.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.7.0...pg-cache@3.8.0) (2026-05-08)

**Note:** Version bump only for package pg-cache

# [3.7.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.6.0...pg-cache@3.7.0) (2026-05-08)

**Note:** Version bump only for package pg-cache

# [3.6.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.5.0...pg-cache@3.6.0) (2026-05-06)

**Note:** Version bump only for package pg-cache

# [3.5.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.4.4...pg-cache@3.5.0) (2026-04-18)

**Note:** Version bump only for package pg-cache

## [3.4.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.4.3...pg-cache@3.4.4) (2026-04-04)

**Note:** Version bump only for package pg-cache

## [3.4.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.4.2...pg-cache@3.4.3) (2026-03-31)

**Note:** Version bump only for package pg-cache

## [3.4.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.4.1...pg-cache@3.4.2) (2026-03-27)

**Note:** Version bump only for package pg-cache

## [3.4.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.4.0...pg-cache@3.4.1) (2026-03-26)

**Note:** Version bump only for package pg-cache

# [3.4.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.3.4...pg-cache@3.4.0) (2026-03-26)

**Note:** Version bump only for package pg-cache

## [3.3.4](https://github.com/constructive-io/constructive/compare/pg-cache@3.3.3...pg-cache@3.3.4) (2026-03-15)

**Note:** Version bump only for package pg-cache

## [3.3.3](https://github.com/constructive-io/constructive/compare/pg-cache@3.3.2...pg-cache@3.3.3) (2026-03-15)

**Note:** Version bump only for package pg-cache

## [3.3.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.3.1...pg-cache@3.3.2) (2026-03-12)

**Note:** Version bump only for package pg-cache

## [3.3.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.2.0...pg-cache@3.3.1) (2026-03-12)

**Note:** Version bump only for package pg-cache

# [3.3.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.2.0...pg-cache@3.3.0) (2026-03-12)

**Note:** Version bump only for package pg-cache

# [3.2.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.1.2...pg-cache@3.2.0) (2026-03-12)

**Note:** Version bump only for package pg-cache

## [3.1.2](https://github.com/constructive-io/constructive/compare/pg-cache@3.1.1...pg-cache@3.1.2) (2026-03-12)

### Bug Fixes

- **pg-cache:** allow cache to reopen after close for process survival ([cea2f6b](https://github.com/constructive-io/constructive/commit/cea2f6bffcce577f0a4d5fa146f9f9424a092da4))

## [3.1.1](https://github.com/constructive-io/constructive/compare/pg-cache@3.1.0...pg-cache@3.1.1) (2026-03-04)

**Note:** Version bump only for package pg-cache

# [3.1.0](https://github.com/constructive-io/constructive/compare/pg-cache@3.0.0...pg-cache@3.1.0) (2026-02-24)

**Note:** Version bump only for package pg-cache

# [3.0.0](https://github.com/constructive-io/constructive/compare/pg-cache@2.1.0...pg-cache@3.0.0) (2026-02-13)

**Note:** Version bump only for package pg-cache

# [2.1.0](https://github.com/constructive-io/constructive/compare/pg-cache@2.0.0...pg-cache@2.1.0) (2026-02-09)

**Note:** Version bump only for package pg-cache

# [2.0.0](https://github.com/constructive-io/constructive/compare/pg-cache@1.8.0...pg-cache@2.0.0) (2026-01-24)

**Note:** Version bump only for package pg-cache

# [1.8.0](https://github.com/constructive-io/constructive/compare/pg-cache@1.7.1...pg-cache@1.8.0) (2026-01-20)

**Note:** Version bump only for package pg-cache

## [1.7.1](https://github.com/constructive-io/constructive/compare/pg-cache@1.7.0...pg-cache@1.7.1) (2026-01-19)

**Note:** Version bump only for package pg-cache

# [1.7.0](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.16...pg-cache@1.7.0) (2026-01-18)

**Note:** Version bump only for package pg-cache

## [1.6.16](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.15...pg-cache@1.6.16) (2026-01-18)

**Note:** Version bump only for package pg-cache

## [1.6.15](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.14...pg-cache@1.6.15) (2026-01-09)

**Note:** Version bump only for package pg-cache

## [1.6.14](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.13...pg-cache@1.6.14) (2026-01-02)

**Note:** Version bump only for package pg-cache

## [1.6.13](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.12...pg-cache@1.6.13) (2026-01-02)

**Note:** Version bump only for package pg-cache

## [1.6.12](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.11...pg-cache@1.6.12) (2025-12-31)

**Note:** Version bump only for package pg-cache

## [1.6.11](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.10...pg-cache@1.6.11) (2025-12-27)

### Bug Fixes

- update README badge paths and rename streaming/ to uploads/ ([63ff1b6](https://github.com/constructive-io/constructive/commit/63ff1b622f63289a41ff0e0dd80a01e6e7241be1))

## [1.6.10](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.9...pg-cache@1.6.10) (2025-12-26)

**Note:** Version bump only for package pg-cache

## [1.6.9](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.8...pg-cache@1.6.9) (2025-12-24)

### Bug Fixes

- **pg-cache:** add detailed documentation for pool error handler ([b42dff8](https://github.com/constructive-io/constructive/commit/b42dff85b9de8a4d134a76b60be60427bd603a56))
- **pg-cache:** add error handler to prevent unhandled pool errors ([bc28792](https://github.com/constructive-io/constructive/commit/bc2879222fffb8956baf5adfd30a4d67d1d9b0f4))

## [1.6.8](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.7...pg-cache@1.6.8) (2025-12-22)

**Note:** Version bump only for package pg-cache

## [1.6.7](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.6...pg-cache@1.6.7) (2025-12-21)

**Note:** Version bump only for package pg-cache

## [1.6.6](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.5...pg-cache@1.6.6) (2025-12-19)

**Note:** Version bump only for package pg-cache

## [1.6.5](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.4...pg-cache@1.6.5) (2025-12-18)

**Note:** Version bump only for package pg-cache

## [1.6.4](https://github.com/constructive-io/constructive/compare/pg-cache@1.6.3...pg-cache@1.6.4) (2025-12-17)

**Note:** Version bump only for package pg-cache
