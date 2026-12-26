---
name: constructive-harness-editing
description: "How to edit and update the Constructive coding-agent harness itself — exact map of packages in constructive/agentic/*, graphql/server/src/agentic/, constructive-desktop/apps/desktop/src/main/harness/, sandbox-templates, and constructive-skills, plus the test, publish, and pin-bump workflow."
---

# Editing the Constructive Harness

For Constructive API work, follow the [endpoint discovery, storage, and CORS rules](../constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

The Constructive app-builder harness is split across **four layers** (it is not all in one directory). Use this map to find the right files before making a change.

## 1. Shared Harness Packages (`constructive-io/constructive`)

Core runtime packages live under `agentic/` in this repo (`@agentic-kit/*`), plus the hosted inference/embedding HTTP router in `graphql/server`:

| Path | Package / Role | Edit when changing... |
|---|---|---|
| `agentic/harness/` | `@agentic-kit/harness` | Tool-gate policies, permission approvals, core harness orchestration |
| `agentic/fast-app/` | `@agentic-kit/fast-app` | Curated blueprints (`CURATED_BLUEPRINTS`), AppSpec schema/planner, fast-app codegen pipeline |
| `agentic/db-tools/` | `@agentic-kit/db-tools` | Database/schema/codegen tools (`resolveProjectContext`, `waitForConstruction`, live schema probes) |
| `agentic/pi/` & `agentic/pi-host/` | `@agentic-kit/pi`, `@agentic-kit/pi-host` | Pi coding-agent runtime adapter, session host, streaming event loop |
| `agentic/agentic-server/` | `@agentic-kit/agentic-server` | Standalone agentic server utilities |
| `agentic/metering/` | `@agentic-kit/metering` | Token/usage metering helpers |
| `agentic/permissions/` | `@agentic-kit/permissions` | Permission grants and policy matching |
| `agentic/session/` | `@agentic-kit/session` | Session lifecycle and persistence |
| `graphql/server/src/agentic/router.ts` | `@constructive-io/graphql-server` | Hosted `/v1/threads`, `/v1/orgs/:entity_id/threads`, `/v1/embed`, `/v1/orgs/:entity_id/embed` endpoints and `ctx.useBilling(entityId)` billing |
| `packages/express-context/src/` | `@constructive-io/express-context` | `req.constructive` loaders (`agentChat`, `billing`, `inferenceLog`, `llm`) and `createBillingClient` |

**After editing any package here:**
1. Run `pnpm test` inside the changed package(s) (Node >= 22).
2. Merge to `main` and publish updated npm packages (`@agentic-kit/*` / `@constructive-io/*`).
3. Bump the published package versions in `constructive-desktop` (`pnpm-lock.yaml`) or roll out the server image for `graphql/server` changes.

## 2. Desktop App-Builder Harness (`constructive-io/constructive-desktop`)

The Electron app-builder prompt, bundled tool skills, code-rule guards, and blueprint provisioning wrapper live in `apps/desktop/src/main/harness/`:

| Path | Role | Edit when changing... |
|---|---|---|
| `apps/desktop/src/main/harness/system-prompt.ts` | Main system prompt injected into app-building sessions | Global rules for how Desktop builds apps (UI patterns, AI chat/embeddings, billing, org URLs) |
| `apps/desktop/src/main/harness/skills/custom-tools/SKILL.md` | Bundled guide for Desktop's custom DB/schema/blueprint tools | Tool usage instructions, rule table (`CODEGEN-001`, `AI-001`, etc.), agentic server guidance |
| `apps/desktop/src/main/harness/extensions/code-rules.ts` | Automated write-time guardrails (e.g. `TS-001`, `CODEGEN-001`, `UI-001`, `AI-001`) | Blocking bad patterns in generated app code |
| `apps/desktop/src/main/harness/extensions/blueprint-tools.ts` & `provision-template.ts` | `list_blueprints` and `provision_template` tools | Curated blueprint provisioning and post-construct module registration (such as `agent_module`) |
| `apps/desktop/src/main/fast-app/snapshot-source.ts` | `TEMPLATE_NAME`, `TEMPLATE_PIN`, `REGISTRY_PIN` | Updating Desktop to pick up a new `sandbox-templates` or `blocks` commit |

**After editing Desktop harness files:**
Run `pnpm typecheck && pnpm lint && pnpm test` (and `pnpm check:domains` — never hardcode domains).

## 3. Generated App Templates (`constructive-io/sandbox-templates`)

What every newly generated app receives on disk:

| Path | Role | Edit when changing... |
|---|---|---|
| `tanstack/app/AGENTS.md` (and `nextjs/app/AGENTS.md`) | In-project agent guide read by the coding agent inside the generated app | App-level coding conventions, AI chat popover, `/v1/embed` semantic search, `ShellOverlay`, org URL routing |
| `shared/app/lib/runtime/config-core.ts` & `config.ts` | `runtimeConfig` typed per-environment JSON endpoints (`authEndpoint`, `appEndpoint`, `adminEndpoint`, `storageEndpoint`, `agenticEndpoint`) | Adding or changing runtime endpoints exposed to generated apps (never hardcode domains) |
| `tanstack/app/src/components/shell-overlay.tsx` | Persistent signed-in overlay slot | Floating UI slots like the AI chat popover |

**After merging a `sandbox-templates` PR:**
Bump `TEMPLATE_PIN` in `constructive-desktop/apps/desktop/src/main/fast-app/snapshot-source.ts` to the new `main` commit SHA so Desktop actually uses it.

## 4. External Agent Skills (`constructive-io/constructive-skills`)

Published skills installed by CLI/external coding agents (`npx skills add constructive-io/constructive-skills --skill ...`):

- `.agents/skills/constructive-agents/SKILL.md` — agentic server chat & embedding routes, org/personal billing, RAG, `SearchUnified`
- `.agents/skills/constructive-billing/SKILL.md` — billing modules, meters, quotas, credits
- `.agents/skills/constructive-harness/SKILL.md` — harness build workflow overview

Validate with `node scripts/check-skills.mjs` before committing.

## Quick Decision Checklist

- **Changing what the Desktop agent is told to build?** Update `constructive-desktop` (`system-prompt.ts`, `custom-tools/SKILL.md`, `code-rules.ts`) **and** `sandbox-templates` (`tanstack/app/AGENTS.md`), then bump `TEMPLATE_PIN` in Desktop.
- **Changing a curated blueprint or DB tool?** Update `constructive/agentic/fast-app` or `constructive/agentic/db-tools`, publish, and bump the dependency in `constructive-desktop`.
- **Changing hosted `/v1/*` AI endpoints or billing?** Update `constructive/graphql/server/src/agentic/router.ts` and `constructive/packages/express-context`, publish, and roll out the server image.
- **Changing external agent documentation?** Update `constructive-skills/.agents/skills/<skill>/SKILL.md` and run `node scripts/check-skills.mjs`.
