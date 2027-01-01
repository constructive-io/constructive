# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.33.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.33.0...@constructive-io/errors@0.33.1) (2027-01-01)

**Note:** Version bump only for package @constructive-io/errors

# [0.33.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.32.2...@constructive-io/errors@0.33.0) (2026-12-29)

**Note:** Version bump only for package @constructive-io/errors

## [0.32.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.32.1...@constructive-io/errors@0.32.2) (2026-12-29)

**Note:** Version bump only for package @constructive-io/errors

## [0.32.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.32.0...@constructive-io/errors@0.32.1) (2026-12-25)

**Note:** Version bump only for package @constructive-io/errors

# [0.32.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.31.0...@constructive-io/errors@0.32.0) (2026-12-25)

**Note:** Version bump only for package @constructive-io/errors

# [0.31.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.30.2...@constructive-io/errors@0.31.0) (2026-12-25)

### Features

- **server:** verifyStepUpProof records a server-verified step-up proof ([#2257](https://github.com/constructive-io/constructive/issues/2257)) ([aa473de](https://github.com/constructive-io/constructive/commit/aa473deacd029d9bfa2521d39f4cf89579330b3c))

## [0.30.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.30.1...@constructive-io/errors@0.30.2) (2026-12-19)

### Bug Fixes

- a column named like a relation no longer stops the API from building ([#2208](https://github.com/constructive-io/constructive/issues/2208)) ([2eb7b70](https://github.com/constructive-io/constructive/commit/2eb7b702033fe61a23c36014fbc46bf62b2174b7))

## [0.30.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.30.0...@constructive-io/errors@0.30.1) (2026-12-14)

**Note:** Version bump only for package @constructive-io/errors

# [0.30.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.29.0...@constructive-io/errors@0.30.0) (2026-12-09)

### Features

- **errors:** register MFA_SAME_CHANNEL ([#2155](https://github.com/constructive-io/constructive/issues/2155)) ([d4ee37a](https://github.com/constructive-io/constructive/commit/d4ee37acc3f6c5613c2c5a5e3699a5d739456e9f)), closes [constructive-planning#2663](https://github.com/constructive-planning/issues/2663)

# [0.29.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.28.0...@constructive-io/errors@0.29.0) (2026-12-09)

### Features

- **errors:** register PASSWORD_REQUIRED (and refresh the constructive-db error audit) ([#2150](https://github.com/constructive-io/constructive/issues/2150)) ([342f324](https://github.com/constructive-io/constructive/commit/342f324c1e622073d5fa4b3b65adc20e04d76285))

# [0.28.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.27.5...@constructive-io/errors@0.28.0) (2026-12-05)

### Features

- **errors:** register the flow graph error codes and audit pgpm-modules ([#2146](https://github.com/constructive-io/constructive/issues/2146)) ([9890b15](https://github.com/constructive-io/constructive/commit/9890b156fe3a9f52e967810ed5c61fb36dea3dae))

## [0.27.5](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.27.4...@constructive-io/errors@0.27.5) (2026-12-04)

**Note:** Version bump only for package @constructive-io/errors

## [0.27.4](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.27.3...@constructive-io/errors@0.27.4) (2026-12-04)

### Bug Fixes

- **graphql-server,express-context:** keep read_only credentials from writing ([#2130](https://github.com/constructive-io/constructive/issues/2130)) ([e913347](https://github.com/constructive-io/constructive/commit/e913347a2f1ae904e4369585edfb4cd8273cd338))

## [0.27.3](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.27.2...@constructive-io/errors@0.27.3) (2026-12-03)

### Bug Fixes

- **errors:** add EXECUTION_IN_FLIGHT with a cancel-the-run-first message ([#2131](https://github.com/constructive-io/constructive/issues/2131)) ([5ac22a5](https://github.com/constructive-io/constructive/commit/5ac22a5fd2124531d32765e7cffd6e22b3771a94))

## [0.27.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.27.1...@constructive-io/errors@0.27.2) (2026-12-02)

**Note:** Version bump only for package @constructive-io/errors

## [0.27.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.27.0...@constructive-io/errors@0.27.1) (2026-11-30)

### Bug Fixes

- **graphql-server,graphql-query:** answer database outages with a retryable 503 ([#2108](https://github.com/constructive-io/constructive/issues/2108)) ([9d94953](https://github.com/constructive-io/constructive/commit/9d94953cf220622e18fa4b9b6e344be3015fee70))

# [0.27.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.26.3...@constructive-io/errors@0.27.0) (2026-11-28)

### Bug Fixes

- **graphql-server:** bound concurrent cold schema builds and answer refusals with 503 ([#2092](https://github.com/constructive-io/constructive/issues/2092)) ([fa2cf31](https://github.com/constructive-io/constructive/commit/fa2cf310f7fced03d39d3249863c0c6eb423cd84))

## [0.26.3](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.26.2...@constructive-io/errors@0.26.3) (2026-11-26)

### Bug Fixes

- **presigned-url-plugin:** return coded errors for upload input refusals ([#2084](https://github.com/constructive-io/constructive/issues/2084)) ([0ff62e6](https://github.com/constructive-io/constructive/commit/0ff62e6fde4165502b00435a7c2d92898f50b0e6))

## [0.26.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.26.1...@constructive-io/errors@0.26.2) (2026-11-26)

### Bug Fixes

- **server:** mask raw PostgreSQL error text in GraphQL responses ([#2080](https://github.com/constructive-io/constructive/issues/2080)) ([0242696](https://github.com/constructive-io/constructive/commit/02426968c375cf7f6f51bef197ea5dfa96047162))

## [0.26.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.26.0...@constructive-io/errors@0.26.1) (2026-11-23)

**Note:** Version bump only for package @constructive-io/errors

# [0.26.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.25.2...@constructive-io/errors@0.26.0) (2026-11-19)

### Bug Fixes

- **errors:** register DATA_JOB_TRIGGER_LANE_OWNER_CONFLICT ([#2032](https://github.com/constructive-io/constructive/issues/2032)) ([bf88646](https://github.com/constructive-io/constructive/commit/bf886467342ce1053035c3d98ea68a76d55b5904))
- **errors:** register the ProcessExtraction routes refusals constructive-db main raises ([#2031](https://github.com/constructive-io/constructive/issues/2031)) ([8624c22](https://github.com/constructive-io/constructive/commit/8624c220a25f4ab89ec0faede73b73ea2f599546))

### Features

- **server:** mintTenantOwnerHandoff for passwordless owner builds (planning[#2511](https://github.com/constructive-io/constructive/issues/2511)) ([#1997](https://github.com/constructive-io/constructive/issues/1997)) ([784f1aa](https://github.com/constructive-io/constructive/commit/784f1aacf5bfc8106cb65604dd043598ae66e380)), closes [constructive-db#4356](https://github.com/constructive-db/issues/4356)

## [0.25.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.25.1...@constructive-io/errors@0.25.2) (2026-11-17)

### Bug Fixes

- **errors:** register the codes constructive-db main raises, including ones handed to raise helpers ([#2017](https://github.com/constructive-io/constructive/issues/2017)) ([d92dd40](https://github.com/constructive-io/constructive/commit/d92dd40765cbedf00ba8e031ffca926cccf78020))

## [0.25.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.25.0...@constructive-io/errors@0.25.1) (2026-11-09)

### Bug Fixes

- **graphql-server:** decide CORS per routed API and fail strictAuth closed ([04af3fd](https://github.com/constructive-io/constructive/commit/04af3fdde53d23ec1fe2bbc0b07b721dea6ca226))

# [0.25.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.24.0...@constructive-io/errors@0.25.0) (2026-10-14)

**Note:** Version bump only for package @constructive-io/errors

# [0.24.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.23.0...@constructive-io/errors@0.24.0) (2026-10-13)

### Bug Fixes

- **graphql-server:** never mask errors; same formatting in every environment ([783dfac](https://github.com/constructive-io/constructive/commit/783dfacef5254db8975756ddc243a7f423b6f245))

### Features

- **graphql-server:** WebAuthn passkey ceremony as GraphQL mutations ([46c4920](https://github.com/constructive-io/constructive/commit/46c492050a5c406f7ed85f303ccf3400260e2552))

# [0.23.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.22.0...@constructive-io/errors@0.23.0) (2026-10-13)

### Features

- **errors:** register 2FA SQL-raised codes (MFA_METHOD_NOT_ALLOWED, STEP_UP_METHOD_REQUIRED, STEP_UP_SESSION_INVALID) ([c791971](https://github.com/constructive-io/constructive/commit/c791971e427fb797851072ccc64e491637de1928))

# [0.22.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.21.0...@constructive-io/errors@0.22.0) (2026-10-12)

### Features

- **errors:** regenerate registry against combined [#2194](https://github.com/constructive-io/constructive/issues/2194) branch (DECLARED_GRANT_DRIFT, JOB_DEFERRAL_ARRAYS_MISMATCH) ([782bfb9](https://github.com/constructive-io/constructive/commit/782bfb9fc7e3d9d5c100ae7138584d8d2cd7010d))
- **errors:** register BILLING_PAYER_UNRESOLVED (regenerated from constructive-db feat/billing-payer-org) ([10d1ef3](https://github.com/constructive-io/constructive/commit/10d1ef30f4dd5d88de079ed17e30755487ef877f))

# [0.21.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.20.1...@constructive-io/errors@0.21.0) (2026-10-02)

### Features

- **errors:** register billing refusal codes (BILLING_SUBSCRIPTION_ACTIVE, BILLING_QUOTA_EXCEEDED) ([fc65ee6](https://github.com/constructive-io/constructive/commit/fc65ee67443138d76986ece14c7b46db169b3c45))
- **step-up:** password_or_mfa is a distinct kind with its own error code ([2896778](https://github.com/constructive-io/constructive/commit/28967781b35c4413e3b124aa94929c98a7501f66))

## [0.20.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.20.0...@constructive-io/errors@0.20.1) (2026-09-24)

**Note:** Version bump only for package @constructive-io/errors

# [0.20.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.19.0...@constructive-io/errors@0.20.0) (2026-09-19)

### Features

- **errors:** register verified-only identifier claim codes (IDENTIFIER_VERIFIED_ELSEWHERE, IDENTIFIER_UNVERIFIED_AMBIGUOUS, IDENTIFIER_CLAIM_LIMIT, MFA_IDENTIFIER_UNVERIFIED) ([c2bc7a6](https://github.com/constructive-io/constructive/commit/c2bc7a607cac65754eb1fb41362e75ecf4635623)), closes [#3830](https://github.com/constructive-io/constructive/issues/3830)

# [0.19.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.18.0...@constructive-io/errors@0.19.0) (2026-09-17)

### Features

- **errors:** register IDENTIFIER_CONFLICT, INVITE_ACCOUNT_EXISTS_UNVERIFIED, ALREADY_AUTHENTICATED_USE_LINK ([3b72fcf](https://github.com/constructive-io/constructive/commit/3b72fcf529a31b27d55bfe87b0d57c98237ab373)), closes [constructive-db#3806](https://github.com/constructive-db/issues/3806)

# [0.18.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.17.0...@constructive-io/errors@0.18.0) (2026-09-17)

**Note:** Version bump only for package @constructive-io/errors

# [0.17.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.16.1...@constructive-io/errors@0.17.0) (2026-09-17)

### Features

- **errors:** register GUARD_STEP_UP_MIN_AGE_ANCHOR condition codes ([1bc15c2](https://github.com/constructive-io/constructive/commit/1bc15c2dee77c4a3f40f48c17eb0f00d6f947ee0)), closes [constructive-io/constructive-db#3765](https://github.com/constructive-io/constructive-db/issues/3765)

## [0.16.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.16.0...@constructive-io/errors@0.16.1) (2026-09-15)

**Note:** Version bump only for package @constructive-io/errors

# [0.16.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.14.0...@constructive-io/errors@0.16.0) (2026-09-15)

### Features

- **errors:** register INVITE_ADDRESS_REQUIRED and INVITE_USERS_INVALID ([a7af570](https://github.com/constructive-io/constructive/commit/a7af570f135be4b062db1aa9d3b55f2a9701ff67))
- **errors:** register SIGN_UP_REQUIRES_INVITE and INVITE_PHONE_NOT_FOUND ([ea074ed](https://github.com/constructive-io/constructive/commit/ea074ed85e6a014925c3688c46bbc082ce9d5246)), closes [constructive-db#3730](https://github.com/constructive-db/issues/3730)
- **errors:** register storage file processing lifecycle errors ([ecf19ca](https://github.com/constructive-io/constructive/commit/ecf19ca29074321d4752e6315bb900cf56308751))

# [0.14.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.13.0...@constructive-io/errors@0.14.0) (2026-09-08)

### Features

- **errors:** register database suspension codes (ACCESS_SUSPENDED, SUSPENSION_*) ([fe752ed](https://github.com/constructive-io/constructive/commit/fe752edef90dc260ef90dc9cfbeb5b0d5b4c831f))

# [0.13.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.12.0...@constructive-io/errors@0.13.0) (2026-09-04)

### Features

- **auth:** agent-auth error codes + intent/session-lineage claims ([2f53a6b](https://github.com/constructive-io/constructive/commit/2f53a6bf0083a59a69fe28cced0f8f3e3babbade)), closes [#3668](https://github.com/constructive-io/constructive/issues/3668)

# [0.12.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.11.2...@constructive-io/errors@0.12.0) (2026-09-03)

### Features

- **graphql:** admit GraphQL requests against the tenant's concurrency and rate bounds ([745f137](https://github.com/constructive-io/constructive/commit/745f1377949a1b2e1c217bc87f39bd0c4b5b36e9))

## [0.11.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.11.1...@constructive-io/errors@0.11.2) (2026-09-01)

**Note:** Version bump only for package @constructive-io/errors

## [0.11.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.11.0...@constructive-io/errors@0.11.1) (2026-08-28)

### Bug Fixes

- **storage:** align integration fixtures with reconciliation ([50c2322](https://github.com/constructive-io/constructive/commit/50c232207dc1377eac169d1ec7626e65999a9713))

# [0.11.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.10.0...@constructive-io/errors@0.11.0) (2026-08-18)

**Note:** Version bump only for package @constructive-io/errors

# [0.10.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.9.0...@constructive-io/errors@0.10.0) (2026-08-04)

### Features

- **errors:** canonical code->HTTP status resolver, loud on unmapped codes ([611757e](https://github.com/constructive-io/constructive/commit/611757e783e6919bf44809be3fd157822affa5af))

# [0.9.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.8.2...@constructive-io/errors@0.9.0) (2026-08-02)

**Note:** Version bump only for package @constructive-io/errors

## [0.8.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.8.1...@constructive-io/errors@0.8.2) (2026-07-31)

**Note:** Version bump only for package @constructive-io/errors

## [0.8.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.8.0...@constructive-io/errors@0.8.1) (2026-07-31)

**Note:** Version bump only for package @constructive-io/errors

# [0.8.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.7.3...@constructive-io/errors@0.8.0) (2026-07-31)

**Note:** Version bump only for package @constructive-io/errors

## [0.7.3](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.7.2...@constructive-io/errors@0.7.3) (2026-07-31)

### Bug Fixes

- **server:** route middleware GraphQL errors through the error registry ([4057d45](https://github.com/constructive-io/constructive/commit/4057d45929091ddc3c0a3a5be5d43c11984fd17b))

## [0.7.2](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.7.1...@constructive-io/errors@0.7.2) (2026-07-30)

**Note:** Version bump only for package @constructive-io/errors

## [0.7.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.7.0...@constructive-io/errors@0.7.1) (2026-07-30)

### Bug Fixes

- **errors:** propagate the step-up codes and fresh_auth posture from constructive-db ([8c821b9](https://github.com/constructive-io/constructive/commit/8c821b9f020e428be3fcd4c7508d0903d1cae052))

# [0.7.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.6.0...@constructive-io/errors@0.7.0) (2026-07-29)

**Note:** Version bump only for package @constructive-io/errors

# [0.6.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.5.0...@constructive-io/errors@0.6.0) (2026-07-29)

**Note:** Version bump only for package @constructive-io/errors

# [0.5.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.4.0...@constructive-io/errors@0.5.0) (2026-07-29)

### Features

- **errors:** regenerate registry from current constructive-db (class-aware audit) ([45f9a49](https://github.com/constructive-io/constructive/commit/45f9a49ceb7388521c889ebb40e0d79281fcdce8))

# [0.4.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.3.0...@constructive-io/errors@0.4.0) (2026-07-28)

**Note:** Version bump only for package @constructive-io/errors

# [0.3.0](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.2.1...@constructive-io/errors@0.3.0) (2026-07-28)

**Note:** Version bump only for package @constructive-io/errors

## [0.2.1](https://github.com/constructive-io/constructive/compare/@constructive-io/errors@0.2.0...@constructive-io/errors@0.2.1) (2026-07-28)

**Note:** Version bump only for package @constructive-io/errors

# 0.2.0 (2026-07-28)

### Features

- **errors:** add @constructive-io/errors + server code normalization ([896ab3b](https://github.com/constructive-io/constructive/commit/896ab3b3d359731aafaaafeff1617e0e18ce205f))
- **errors:** client adapter + registry-based server masking ([ab48163](https://github.com/constructive-io/constructive/commit/ab48163f5430c3cc92374a4a9d3e05776b4928d2))
- **errors:** generate full 287-code constructive-db registry ([8bd0417](https://github.com/constructive-io/constructive/commit/8bd0417f2e89fecc0b65fefc5821a537eeadb3fe))
- **errors:** refresh registry snapshot to 289 constructive-db codes ([8e75608](https://github.com/constructive-io/constructive/commit/8e756086fe4b0ab9ef933404e768d251789d5693))
