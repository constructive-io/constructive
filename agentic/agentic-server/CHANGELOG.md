# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.34.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.34.0...agentic-server@0.34.1) (2027-01-01)

**Note:** Version bump only for package agentic-server

# [0.34.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.33.2...agentic-server@0.34.0) (2026-12-29)

**Note:** Version bump only for package agentic-server

## [0.33.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.33.1...agentic-server@0.33.2) (2026-12-29)

**Note:** Version bump only for package agentic-server

## [0.33.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.33.0...agentic-server@0.33.1) (2026-12-25)

**Note:** Version bump only for package agentic-server

# [0.33.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.32.0...agentic-server@0.33.0) (2026-12-25)

**Note:** Version bump only for package agentic-server

# [0.32.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.31.5...agentic-server@0.32.0) (2026-12-25)

### Features

- **agentic:** forward x-opencode-session header per conversation ([#2258](https://github.com/constructive-io/constructive/issues/2258)) ([96d47fc](https://github.com/constructive-io/constructive/commit/96d47fcf81f1e1e10e91f37c93acb258ccd1f3aa))

## [0.31.5](https://github.com/constructive-io/constructive/compare/agentic-server@0.31.4...agentic-server@0.31.5) (2026-12-04)

**Note:** Version bump only for package agentic-server

## [0.31.4](https://github.com/constructive-io/constructive/compare/agentic-server@0.31.3...agentic-server@0.31.4) (2026-12-02)

**Note:** Version bump only for package agentic-server

## [0.31.3](https://github.com/constructive-io/constructive/compare/agentic-server@0.31.2...agentic-server@0.31.3) (2026-12-02)

### Bug Fixes

- **llm-env:** default CHAT_MODEL to qwen2.5:0.5b instead of llama3 ([#2127](https://github.com/constructive-io/constructive/issues/2127)) ([163c46b](https://github.com/constructive-io/constructive/commit/163c46bb55696454bfb81e0afad3bbd3d72bf283))

## [0.31.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.31.1...agentic-server@0.31.2) (2026-11-23)

### Bug Fixes

- **agentic-server:** stop the upstream call when the caller hangs up ([#2062](https://github.com/constructive-io/constructive/issues/2062)) ([71b72e5](https://github.com/constructive-io/constructive/commit/71b72e5ce3d0bc15136278c821993bd7f5066408))

## [0.31.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.31.0...agentic-server@0.31.1) (2026-11-23)

**Note:** Version bump only for package agentic-server

# [0.31.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.30.3...agentic-server@0.31.0) (2026-11-17)

### Features

- **agentic-server:** GET /v1/models lists served models by id and name; /healthz reports liveness only ([#2013](https://github.com/constructive-io/constructive/issues/2013)) ([31c4aaf](https://github.com/constructive-io/constructive/commit/31c4aaf1abf1720e422d2b9712ab7a38998f752a))

## [0.30.3](https://github.com/constructive-io/constructive/compare/agentic-server@0.30.2...agentic-server@0.30.3) (2026-11-16)

### Bug Fixes

- **agentic-server:** accept JSON bodies large enough to carry an image (bodyLimit, default 32mb) ([5cd773e](https://github.com/constructive-io/constructive/commit/5cd773e471f578c2f12e8f47c1807bfae65153bf))

## [0.30.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.30.1...agentic-server@0.30.2) (2026-11-16)

### Bug Fixes

- **agentic-server:** embed image data urls with parameters or uppercase encoding as images; an ollama embed answer with no embedding throws ([e521ce7](https://github.com/constructive-io/constructive/commit/e521ce79c9c25b68c5d37a8d9528937ca1e77974))
- **agentic-server:** send data-url embed inputs to ollama as images; pass dimensions through ([440e430](https://github.com/constructive-io/constructive/commit/440e430e70084e9aa814f2747f70a333b75c32d5))

## [0.30.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.30.0...agentic-server@0.30.1) (2026-11-09)

### Bug Fixes

- **agentic-server:** forward tools, format, think, keep_alive and num_ctx on the ollama route; select providers by name; route gpt-oss to ollama ([a753a87](https://github.com/constructive-io/constructive/commit/a753a87a90f33325ec61f83850767095fa826de7))
- **agentic-server:** reject an unknown X-LLM-Provider and malformed request bodies with 400; report a truncated tool call as length ([3101a41](https://github.com/constructive-io/constructive/commit/3101a41a4fcb1a071ad9784bebeb158e71871e8a))

# [0.30.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.29.0...agentic-server@0.30.0) (2026-11-05)

### Bug Fixes

- **graphile-llm:** RAG and embedText resolve the full request scope; gateway forwards max_tokens to Ollama ([3f2920c](https://github.com/constructive-io/constructive/commit/3f2920cfd7ead170e3c01c45aa62e8694dd006cd))

### Features

- **graphile-llm:** route server-side embeddings and completions through the metered gateway ([037c1ed](https://github.com/constructive-io/constructive/commit/037c1ede0dab34c044e8af809f4487e3b7ab8093))

# [0.29.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.28.0...agentic-server@0.29.0) (2026-10-14)

**Note:** Version bump only for package agentic-server

# [0.28.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.27.0...agentic-server@0.28.0) (2026-10-02)

### Features

- **agentic-server:** describe single-provider options as a convenience, not legacy ([e981c82](https://github.com/constructive-io/constructive/commit/e981c82340e93c0032b0c2c531b7d92dee5d8fe1))

# [0.27.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.26.0...agentic-server@0.27.0) (2026-09-17)

**Note:** Version bump only for package agentic-server

# [0.26.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.25.2...agentic-server@0.26.0) (2026-09-07)

### Features

- **agentic-server:** carry invocation/job/attempt/run linkage into InferenceEntry; strip correlation headers on public servers ([ae65bd8](https://github.com/constructive-io/constructive/commit/ae65bd879e1df3f94c00b84e4d2778bebc03c889))

## [0.25.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.25.1...agentic-server@0.25.2) (2026-09-01)

**Note:** Version bump only for package agentic-server

## [0.25.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.25.0...agentic-server@0.25.1) (2026-08-19)

### Bug Fixes

- **agentic-server:** speak ollama's dialect, and name an upstream refusal ([d9e2969](https://github.com/constructive-io/constructive/commit/d9e2969af1387fe1d2c16134360b485ff9e9bc23))

# [0.25.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.24.0...agentic-server@0.25.0) (2026-08-19)

### Features

- **agentic-server:** relay streaming chat completions and meter their usage ([f81bd00](https://github.com/constructive-io/constructive/commit/f81bd00d62e786089a950c59b0768376349b593e))

# [0.24.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.23.1...agentic-server@0.24.0) (2026-08-18)

**Note:** Version bump only for package agentic-server

## [0.23.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.23.0...agentic-server@0.23.1) (2026-08-06)

**Note:** Version bump only for package agentic-server

# [0.23.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.22.1...agentic-server@0.23.0) (2026-08-02)

**Note:** Version bump only for package agentic-server

## [0.22.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.22.0...agentic-server@0.22.1) (2026-08-01)

**Note:** Version bump only for package agentic-server

# [0.22.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.21.2...agentic-server@0.22.0) (2026-07-31)

### Features

- **agentic-server:** make canonical package the OpenAI-compatible gateway ([fa3851c](https://github.com/constructive-io/constructive/commit/fa3851cfd36e64b5b101da03a66d734a2c267c0b))

## [0.21.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.21.1...agentic-server@0.21.2) (2026-07-31)

**Note:** Version bump only for package agentic-server

## [0.21.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.21.0...agentic-server@0.21.1) (2026-07-31)

**Note:** Version bump only for package agentic-server

# [0.21.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.20.5...agentic-server@0.21.0) (2026-07-31)

**Note:** Version bump only for package agentic-server

## [0.20.5](https://github.com/constructive-io/constructive/compare/agentic-server@0.20.4...agentic-server@0.20.5) (2026-07-31)

**Note:** Version bump only for package agentic-server

## [0.20.4](https://github.com/constructive-io/constructive/compare/agentic-server@0.20.3...agentic-server@0.20.4) (2026-07-30)

**Note:** Version bump only for package agentic-server

## [0.20.3](https://github.com/constructive-io/constructive/compare/agentic-server@0.20.2...agentic-server@0.20.3) (2026-07-30)

**Note:** Version bump only for package agentic-server

## [0.20.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.20.1...agentic-server@0.20.2) (2026-07-30)

**Note:** Version bump only for package agentic-server

## [0.20.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.20.0...agentic-server@0.20.1) (2026-07-30)

**Note:** Version bump only for package agentic-server

# [0.20.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.19.0...agentic-server@0.20.0) (2026-07-29)

**Note:** Version bump only for package agentic-server

# [0.19.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.18.1...agentic-server@0.19.0) (2026-07-29)

**Note:** Version bump only for package agentic-server

## [0.18.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.18.0...agentic-server@0.18.1) (2026-07-29)

**Note:** Version bump only for package agentic-server

# [0.18.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.17.0...agentic-server@0.18.0) (2026-07-28)

**Note:** Version bump only for package agentic-server

# [0.17.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.16.4...agentic-server@0.17.0) (2026-07-28)

**Note:** Version bump only for package agentic-server

## [0.16.4](https://github.com/constructive-io/constructive/compare/agentic-server@0.16.3...agentic-server@0.16.4) (2026-07-28)

**Note:** Version bump only for package agentic-server

## [0.16.3](https://github.com/constructive-io/constructive/compare/agentic-server@0.16.2...agentic-server@0.16.3) (2026-07-28)

**Note:** Version bump only for package agentic-server

## [0.16.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.16.1...agentic-server@0.16.2) (2026-07-28)

**Note:** Version bump only for package agentic-server

## [0.16.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.16.0...agentic-server@0.16.1) (2026-07-28)

**Note:** Version bump only for package agentic-server

# [0.16.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.15.0...agentic-server@0.16.0) (2026-07-27)

**Note:** Version bump only for package agentic-server

# [0.15.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.14.0...agentic-server@0.15.0) (2026-07-27)

**Note:** Version bump only for package agentic-server

# [0.14.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.13.0...agentic-server@0.14.0) (2026-07-27)

**Note:** Version bump only for package agentic-server

# [0.13.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.12.2...agentic-server@0.13.0) (2026-07-27)

**Note:** Version bump only for package agentic-server

## [0.12.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.12.1...agentic-server@0.12.2) (2026-07-26)

**Note:** Version bump only for package agentic-server

## [0.12.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.12.0...agentic-server@0.12.1) (2026-07-26)

**Note:** Version bump only for package agentic-server

# [0.12.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.11.4...agentic-server@0.12.0) (2026-07-26)

**Note:** Version bump only for package agentic-server

## [0.11.4](https://github.com/constructive-io/constructive/compare/agentic-server@0.11.3...agentic-server@0.11.4) (2026-07-26)

**Note:** Version bump only for package agentic-server

## [0.11.3](https://github.com/constructive-io/constructive/compare/agentic-server@0.11.2...agentic-server@0.11.3) (2026-07-25)

**Note:** Version bump only for package agentic-server

## [0.11.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.11.1...agentic-server@0.11.2) (2026-07-18)

**Note:** Version bump only for package agentic-server

## [0.11.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.11.0...agentic-server@0.11.1) (2026-07-18)

**Note:** Version bump only for package agentic-server

# [0.11.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.10.1...agentic-server@0.11.0) (2026-07-18)

**Note:** Version bump only for package agentic-server

## [0.10.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.10.0...agentic-server@0.10.1) (2026-07-15)

**Note:** Version bump only for package agentic-server

# [0.10.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.9.1...agentic-server@0.10.0) (2026-07-14)

**Note:** Version bump only for package agentic-server

## [0.9.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.9.0...agentic-server@0.9.1) (2026-07-13)

**Note:** Version bump only for package agentic-server

# [0.9.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.6...agentic-server@0.9.0) (2026-07-12)

**Note:** Version bump only for package agentic-server

## [0.8.6](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.5...agentic-server@0.8.6) (2026-07-12)

**Note:** Version bump only for package agentic-server

## [0.8.5](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.4...agentic-server@0.8.5) (2026-07-11)

**Note:** Version bump only for package agentic-server

## [0.8.4](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.3...agentic-server@0.8.4) (2026-07-11)

**Note:** Version bump only for package agentic-server

## [0.8.3](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.2...agentic-server@0.8.3) (2026-07-10)

**Note:** Version bump only for package agentic-server

## [0.8.2](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.1...agentic-server@0.8.2) (2026-07-10)

**Note:** Version bump only for package agentic-server

## [0.8.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.8.0...agentic-server@0.8.1) (2026-07-08)

**Note:** Version bump only for package agentic-server

# [0.8.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.7.0...agentic-server@0.8.0) (2026-06-28)

**Note:** Version bump only for package agentic-server

# [0.7.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.6.1...agentic-server@0.7.0) (2026-06-27)

**Note:** Version bump only for package agentic-server

## [0.6.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.6.0...agentic-server@0.6.1) (2026-06-22)

**Note:** Version bump only for package agentic-server

# [0.6.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.5.0...agentic-server@0.6.0) (2026-06-14)

### Features

- merge agentic-kit monorepo into constructive ([33d9727](https://github.com/constructive-io/constructive/commit/33d9727340105643fa1531fba82149b50244243e))

# [0.5.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.4.1...agentic-server@0.5.0) (2026-06-14)

### Features

- **express-context, agentic-server, graphile-llm:** centralize LLM provider config via express-context loaders ([534b05d](https://github.com/constructive-io/constructive/commit/534b05d507f358fa7b462993f70fec466d8a89f0))
- **express-context:** add shared BillingClient abstraction ([7f3a1cb](https://github.com/constructive-io/constructive/commit/7f3a1cbf71e2b14017661e48168082863df2f75d)), closes [constructive-io/constructive-planning#1054](https://github.com/constructive-io/constructive-planning/issues/1054)

## [0.4.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.4.0...agentic-server@0.4.1) (2026-05-31)

**Note:** Version bump only for package agentic-server

# [0.4.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.3.1...agentic-server@0.4.0) (2026-05-30)

**Note:** Version bump only for package agentic-server

## [0.3.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.3.0...agentic-server@0.3.1) (2026-05-29)

**Note:** Version bump only for package agentic-server

# [0.3.0](https://github.com/constructive-io/constructive/compare/agentic-server@0.2.1...agentic-server@0.3.0) (2026-05-24)

### Features

- add billing/inferenceLog/agentChat module loaders + wire into agentic-server ([03394bd](https://github.com/constructive-io/constructive/commit/03394bdcb121de00c84618b3f09b5309536417f5))

## [0.2.1](https://github.com/constructive-io/constructive/compare/agentic-server@0.2.0...agentic-server@0.2.1) (2026-05-23)

**Note:** Version bump only for package agentic-server

# 0.2.0 (2026-05-23)

### Features

- add agentic-server package — standalone Express LLM service ([91a4b9f](https://github.com/constructive-io/constructive/commit/91a4b9fe1ee22ebe36ea381658ed297c89c3f31f))
