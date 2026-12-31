# @agentic-kit/harness

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@agentic-kit/harness"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=agentic%2Fharness%2Fpackage.json"/></a>
</p>

Give your coding agent a backend. `@agentic-kit/harness` is the host-neutral core of the **Constructive harness** — skills releases and confirm gating that turn a generic coding agent into a secure, full-stack app builder. The blueprint module (`BlueprintZod`, `expandBlueprintDefaults`, field types) lives in `@agentic-kit/db-tools`, beside the registry it reads.

```bash
npm install @agentic-kit/harness
```

Code only: **no skills are bundled**. Skills are pulled at runtime from [`constructive-skills`](https://github.com/constructive-io/constructive-skills) (plus your overlays), so guidance stays fresh without a host release.

## Features

- **Skill releases** — fetch a pinned release (npm version/range/dist-tag, or a git tag/semver/SHA/branch straight from GitHub), verified and cached under `~/.constructive/data/skills/<version>/`; offline falls back to the newest local release.
- **Ordered overlays** — layer skill sources (hardened base → team overlays → private known-gaps), last write wins by skill name, with include/exclude filters and transitive `requires:` expansion.
- **Confirm gating** — a host-neutral gate for mutating db tools: per-run decline memory (equivalent-args retries are auto-blocked), short-circuits for runnable projects, and structured previews your UI renders.
- **Run gate** — a policy (`allow` / `deny` / `ask`) plus an approval rendezvous, so a cloud run's `rm -rf` can be answered from a browser tab. The gate settles the decision and records it; an adapter only maps its harness's tool-call event onto it.
- **Neutral tool contract** — `HarnessTool`: a name, a label, a description, zod parameters, and `execute(params, { cwd, signal })`. A tool states what it is and does; converting it to a vendor's tool shape is the adapter's job, so the same tools bind to a second harness untouched.
- **Harness adapter contract** — `HarnessAdapter` / `HarnessRun`: a harness is identified by an `id`, the `transcriptFormat` its entries are recorded under, and `startRun`. Nothing in the platform names a vendor.
- **Appstash state** — everything lives in the [`appstash`](https://www.npmjs.com/package/appstash) `~/.constructive/{config,cache,data,logs}` layout; project directories are untouched.

## Quick start

```ts
import {
  DirectorySkillSource,
  fetchSkillsFromGit,
  harnessDirs,
  materializeSkills,
  resolveSkills,
} from '@agentic-kit/harness';

const dirs = harnessDirs();

const release = await fetchSkillsFromGit({
  repo: 'constructive-io/constructive-skills',
  pin: '^1.0.0',
  skillsRoot: dirs.skillsRoot,
});

const skills = await resolveSkills(
  {
    sources: [{ name: 'constructive-skills' }, { name: 'my-overlay' }],
    compatibleSkillsRange: '^1.0.0',
  },
  [
    new DirectorySkillSource('constructive-skills', release.skillsDir),
    new DirectorySkillSource('my-overlay', '/path/to/private/overlay'),
  ]
);

materializeSkills(dirs.materializedDir, skills, {
  templateVars: { HARNESS_TEMPLATES_DIR: '/path/to/templates' },
});
```

## API surface

- **Contracts** — `HarnessContext` / `HarnessCredentials` / `GateRequest`: hosts inject cwd, endpoints, credentials, and a confirm gate; the core owns everything host-neutral.
- **Dirs** — `harnessDirs()`: downloaded releases under `data/skills/<version>`, merged tree under `cache/skills-materialized`, update-check metadata in `cache/`.
- **Fetching** — `fetchSkillsRelease()` (npm), `fetchSkillsFromGit()` (GitHub tags/SHAs/branches via codeload tarballs), `latestLocalRelease()` (offline).
- **Freshness** — `checkForSkillsUpdate()` / `checkForSkillsUpdateFromGit()`: TTL-cached update checks that never throw, respect `compatibleSkillsRange`, and flag `harnessUpgradeRequired` when newer skills need newer tool code.
- **Resolution** — `SkillsManifest`, `DirectorySkillSource` (agentskills.io layout: `<skill>/SKILL.md` + references/scripts), `resolveSkills()`, `materializeSkills()` with `{{VAR}}` substitution.
- **Local skills** — Use `scanSkillsDirectory()` for lenient YAML parsing and per-file diagnostics, and `resolveEffectiveSkills()` to combine ordered harness, project and host-supplied user sources. `saveLocalOverlaySkill()`, `deleteLocalOverlaySkill()` and `materializeSkillsAtomically()` edit or replace local skill trees and preserve bundled assets.
- **Skill tools** — Register `createSkillTools()` through the host adapter for read-only activation and resource access. On compaction, call `createActiveSkillsTracker()`'s `compact()` and send `takeCompactionContext()` once before the next turn.
- **Tool text** — a hint says the next step in words and names no tool or parameter; the calls that help travel as data (`ToolFailure.calls`, `HarnessToolResult.calls`), and an adapter renders them as its own next steps.
- **Gating** — `createConfirmGate()`, `createConstructiveGatePolicy()`, `buildConfirmPrompt()`, `ConfirmPreview`; adapters map host events onto `GateToolCallEvent`/`GateResult` 1:1. A policy's `resolvePrompt` returns a `GateDecision`: `ask` (the call runs only if a person approves) or `blocked` (the call stops with the tool's own `ToolFailure`); no decision lets a gated call run unasked. The Constructive policy gates every call whose tool effect is not `read`, and blocks one whose precondition (the same check the tool runs first) fails. A precondition that passes returns the `PlanTarget` it resolved (the database name and id, the api endpoint and the account, or for a new database the backend, the account and the database it replaces), and every plan carries it as `target`, which `ConfirmPrompt` requires: `database`, `account`, `no-credential` (an endpoint reached with no one signed in) or `workspace` (a host's own policy for a local command); the account shows its email beside the user id when the host gives one (`HostAccount.email`), and the agent of the person that makes the change when the session acts as one (`HostAccount.agent`, carried as `PlanAccount.agent`: "Account: owner@example.com (u1), as the agent shop (ID p-1)"). `planTargetLines(target)` is its text, and `GateHost.confirmTool` receives it as its last argument. A call that creates or changes the access of a table (provision_blueprint, add_policies, set_access) also gets `access` from its precondition: per table a `PlanTableAccess` with the rules (one sentence each), the grants and row security before and after, the findings it adds and removes, the columns it adds or reuses, and notes; `planAccessLines` is its text, and the plan carries it as `prompt.access`. No part of a plan says who can or cannot reach a row. An adapter gates on the tool object it is about to call, never on a name it parsed: a name the policy does not know is not gated.
- **Run gate** — `createRunGate()`, `RunGatePolicy` / `RunGateRule` / `RunGateVerdict`, `ApprovalChannel` with `pollingApprovalChannel()` / `staticApprovalChannel()`, and `RunGateDecisionRecord` for the audit trail.
- **Tools** — `HarnessTool`, `AnyHarnessTool`, `HarnessToolContext`, `HarnessToolResult`, `HarnessToolContent`, `defineHarnessTool()` (identity, for param inference). Every tool states one `ToolEffect` (`read`, `write` or `destructive`) for all its calls; a tool whose calls differ in effect is split into two tools, and a failed call returns a `ToolFailure` whose code is one of `TOOL_FAILURE_CODES`. `identifierParam()` is the parameter schema for a name the backend stores as an identifier (a table, field or entity prefix: 1 to 63 characters, the backend cuts longer ones), `textParam()` for a label or display text (1 to 256 characters); neither takes control, zero-width or bidirectional characters. `idParam()` is a UUID.
- **Adapters** — `HarnessAdapter`, `HarnessRun`; [`@agentic-kit/pi`](https://www.npmjs.com/package/@agentic-kit/pi) is the first implementation, and its `toPiTool()` is the only place a tool meets a harness SDK.

## Hosts

The same harness powers multiple hosts:

```
@agentic-kit/protocol → agentic-kit → @agentic-kit/agent   (LLM/runtime substrate)
                                            ↓
                                  @agentic-kit/harness      (this package)
                                            ↓
     Constructive Desktop (Electron) | @agentic-kit/cli (`agent`) | your host
```

## Roadmap

- Lift the Constructive db tools out of `@agentic-kit/pi` into their own harness-neutral package, now that nothing in them names a harness.
- Shared host adapter package and `.claude`/MCP export surfaces.

## Related

- [`@agentic-kit/cli`](https://www.npmjs.com/package/@agentic-kit/cli) — `agent`, a local, secure-by-default coding agent built on this harness.
- [`agentic-kit`](https://www.npmjs.com/package/agentic-kit) — the umbrella package (chat + agent + harness).
