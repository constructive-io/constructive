# @agentic-kit/pi

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@agentic-kit/pi"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=agentic%2Fpi%2Fpackage.json"/></a>
</p>

The **one** [pi coding agent](https://github.com/badlogic/pi-mono) adapter for **agentic-kit**: everything that attaches a platform run to a pi session — the Constructive db tools bound to pi's tool shape, the run gate, the run log, the metering gateway and usage reporting — for any host to register: Constructive Desktop, the [`agent` CLI](https://www.npmjs.com/package/@agentic-kit/cli), or your own pi-based agent.

What a run *does* is harness-neutral and lives elsewhere; only its attachment to pi lives here.

```
neutral contracts                      this package                pi
────────────────────────────────────   ─────────────────────────   ────────────────────
@agentic-kit/db-tools (18 db tools)    toPiTool ─► ToolDefinition pi.registerTool
@agentic-kit/harness  (gate, adapter)  tool_call ─► RunGate       pi.on('tool_call')
@agentic-kit/metering (gateway, usage) MeteredGateway ─► provider  pi.registerProvider
@agentic-kit/run-log  (append-only)    SessionMirror              pi's session manager
```

So a second, compatible harness is a *sibling adapter* — not a fork of the lanes.

```bash
npm install @agentic-kit/pi
```

## What's inside

- **The db tools, bound to pi** — the 18 typed Constructive tools live in [`@agentic-kit/db-tools`](https://www.npmjs.com/package/@agentic-kit/db-tools) as neutral `HarnessTool`s (zod parameters, `execute(params, { cwd, signal })`, no pi import); `toPiTool()` binds each one to pi's `ToolDefinition` — JSON Schema parameters, pi's execute arity, `ctx.cwd` forwarded — and `createDbTools(host)` registers the whole list plus the confirm gate. That conversion is the whole of what pi asks of a tool, so a sibling adapter writes its own `toXTool()` and registers the same tools unchanged. The tools' own surface (host contract, project context, provisioning) is re-exported here so a pi host keeps one import.
- **Confirm gate** — the harness's host-neutral gate wired to pi's `tool_call` events. Hosts with a rich confirm surface (Desktop) expose `confirmTool`/`notifyToolSkipped` on `ctx.ui`; everyone else gets pi's built-in `ui.confirm` dialog.
- **Run lanes** — `composeRun` / `startRun` build a pi session with the run's lanes attached: `createRunLogExtension` mirrors pi's session entries into the run log under `transcriptFormat: 'pi'`, `createMeteredModelExtension` points pi at the Constructive gateway so usage cannot be under-reported, `createUsageReportExtension` self-reports usage when the host owns the provider keys, and `createGateExtension` suspends a gated tool call until a human answers.
- **Several agents in one chat** — `createSpeakersExtension` lets named agents share one pi session and take turns in it: see [below](#several-agents-in-one-chat).
- **`piHarness`** — the `HarnessAdapter` face of the above: an `id`, the `transcriptFormat` its entries are written under, and `startRun`.
- **Host injection** — credentials, backend endpoints, and data-plane tokens come from your host, not from the package:

```ts
import { Agent } from '@earendil-works/pi-coding-agent';
import { createDbTools } from '@agentic-kit/pi';

const dbTools = createDbTools({
  account: () => ({ userId, accessToken }),
  backendConfig: () => ({ apiEndpoint, modulesEndpoint }),
  // optional: dataAuthBroker, previewToken(), dataTokenSkewMs
});

// register like any pi extension
pi.use(dbTools);
```

## Several agents in one chat

A chat with a roster passes `createSpeakersExtension` in `extensions`. A chat with one assistant leaves it out and runs as before.

```ts
import { createSpeakersExtension, startRun } from '@agentic-kit/pi';

const speakers = createSpeakersExtension({
  assistant: { agentId: null, name: 'Assistant' },
  participants: [
    { agentId: builder.id, name: 'Builder', instructions: builder.systemPrompt },
    { agentId: reviewer.id, name: 'Reviewer', instructions: reviewer.systemPrompt, model: { provider, id }, tools: ['read', 'grep'] }
  ],
  maxHandoffs: 4
});
const { session } = await startRun({ runId, pi, extensions: [speakers.extension] });

speakers.address(reviewer.id); // the user wrote to @Reviewer
await session.prompt('Is this migration safe?');
```

- **Agent to agent.** Each agent gets a `hand_off` tool that takes the other agent's name and a message. The next agent takes over inside the same turn with its own instructions, model and tools, so `session.abort()` stops the whole exchange.
- **User to agent.** `address()` picks who answers the next message. Without it the last speaker does. It throws while a turn runs, because a message sent into a turn is answered by whoever speaks in it, so queue such a message and address it once the turn is done.
- **Limit.** After `maxHandoffs` the tool refuses, and the current agent answers the user. The user's next message resets the count. `0` leaves the tool out.
- **Transcript.** Every change of speaker is a `constructive.speaker` entry. `speakerOf` from `@agentic-kit/run-log` reads it.

An agent's instructions go in as a system prompt section, also when another extension replaces the whole prompt by returning `systemPrompt` from `before_agent_start`. Put this extension after that one, so it sees the replacement. `model` is a provider and an id that the session's model registry knows.

## Project context

The tools need a database binding and host authentication. `resolveProjectContext` accepts a project directory or values injected by the host:

```ts
import { configureHost, fromEnvironment, resolveProjectContext } from '@agentic-kit/pi';

configureHost(host);

// headless: container, Job, CI — nothing on disk, nothing to commit
await resolveProjectContext(fromEnvironment());

// local project: read <cwd>/.constructive/project.json (what Desktop and the CLI do)
await resolveProjectContext(cwd);

// anything else: a record, or a lookup function into a secret store
await resolveProjectContext((name) => vault.get(name));
```

Injected variables carry a `CONSTRUCTIVE_` prefix; the bare names are also accepted, with the prefixed spelling winning. A project's `.constructive/project.json` holds only the binding (the database, its owner, the backend and the agent), never an endpoint or a token:

| Variable | Required | Purpose |
| --- | --- | --- |
| `CONSTRUCTIVE_ACCESS_TOKEN` | injected contexts only | project data-plane key |
| `CONSTRUCTIVE_DATABASE_ID` | yes | bound database |
| `CONSTRUCTIVE_DATABASE_NAME` | no | database name if not supplied by the backend |
| `CONSTRUCTIVE_DATA_ENDPOINT` | injected contexts only | exact published tenant app URL |
| `CONSTRUCTIVE_API_ENDPOINT` | no | exact platform entry URL, supplied by the host |
| `CONSTRUCTIVE_MODULES_ENDPOINT` | no | exact published platform modules URL |
| `CONSTRUCTIVE_OWNER_ID` | no | owner fallback when the probe omits it |

Endpoint pins from an injected source apply to the **data plane only**. The control plane (binding probe, schema resolution, blueprint/schema tools) always uses the host's `backendConfig()` and the account bearer, and a project folder has no pins at all, so an untrusted cloned project cannot redirect either plane.

## Provisioning

`provision_database` requests a database through the `requestDatabase` mutation on the api endpoint. When the requested module set matches a cataloged preset, the backend claims a warm pre-baked database in seconds. Otherwise a background job provisions the database cold. The tool polls the provision ticket on the modules endpoint until the database and its owner bootstrap are complete. Then it writes the binding metadata to the project `.env` and returns.

For local development, the cold path and the warm pool depend on the backend's jobs worker. Start the worker in `constructive-db` with `pnpm dev:fn`. If the worker is not running, cold tickets stay `pending` and the tool times out after 240 seconds.

## Host contract

`ToolsHost` (from `@agentic-kit/db-tools`, re-exported here) is the only integration surface:

| Member | Purpose |
| --- | --- |
| `account()` | signed-in platform account (`userId`, `accessToken`) |
| `backendConfig()` | env-aware API + modules GraphQL endpoints |
| `dataAuthBroker?` | remembers per-database end-user tokens across calls |
| `previewToken?()` | harvest an end-user token from the host's app preview |
| `dataTokenSkewMs?` | treat tokens expiring within this window as expired |

## Endpoint discovery

Use the configured platform entry URL and the generated SDK to read `Api.serviceUrl` and `PlatformApi.serviceUrl`. Use published URLs as-is; a tenant app or script can read `_meta.apis` from an already published tenant URL. Apps consume the generated `EndpointContext` rather than writing endpoints into env files or code. See the [endpoint, storage, and CORS rules](../../.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

## Related

- [`@agentic-kit/db-tools`](https://www.npmjs.com/package/@agentic-kit/db-tools) — the Constructive db tools, harness-neutral
- [`@agentic-kit/harness`](https://www.npmjs.com/package/@agentic-kit/harness) — host-neutral skills, gating, blueprint core, and the `HarnessAdapter` contract
- [`@agentic-kit/metering`](https://www.npmjs.com/package/@agentic-kit/metering) — the metered gateway and usage reporting
- [`@agentic-kit/run-log`](https://www.npmjs.com/package/@agentic-kit/run-log) — the append-only run log
- [`@agentic-kit/cli`](https://www.npmjs.com/package/@agentic-kit/cli) — `agent`, a local secure-by-default coding agent
- [`agentic-kit`](https://www.npmjs.com/package/agentic-kit) — the umbrella package
