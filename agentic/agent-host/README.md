# @constructive-db/agent-host

`constructive-agent-host`: the coding agent as a child process on a user's own
machine. The machine runner (`@constructive-db/machine-runner`) spawns it for a
session bound to an agent run in `embedded` mode exactly as it spawns `bash` —
an allow-listed command on pipes — and relays its stdio to the relay's ledger.
Everything about *running an agent* lives here: which harness, the run log, the
approval gate, the working directory, the platform credential. The runner and
the relay carry none of it.

```
constructive-agent-host --run <run_id> [--harness <name>] [--cwd <dir>] [--config <file>]
```

The relay folds the session's binding into its arguments — `--run <run_id>`, and
`--cwd <dir>` when the client asked for a directory — and the runner passes
those arguments through unchanged. The runner does start the host in a
directory of the caller's choosing, though: the session's `cwd` is the policy
root or a folder under it, so the directory the host is started in, and the
`--cwd` it resolves, are both confined to the policy. The run must already
exist and be a `placement: 'local'` run the credential can see; the host adopts
it, never creates one.

## The pipe contract

- **stdin** — one prompt per line. Each line is a turn on the same session, in
  order. EOF (or SIGTERM/SIGINT) closes the run.
- **stdout** — one machine-protocol `AgentEvent` per line, as JSON
  (`session`, `text`, `tool_call`, `tool_result`, `approval_requested`,
  `approval_resolved`, `result`). The runner relays these as `agent_event`
  frames and the relay ledgers them under the structured message kinds.
- **stderr** — everything that is not an event: startup notes, refusals,
  warnings. The runner relays it as plain output.
- **exit code** — `0` when the run was closed cleanly and left `idle`, `1` when
  it could not start or close (the reason is on stderr and, where the log was
  reachable, on the run row), `2` for a usage error.

## Harnesses

The host is a registry of `HarnessAdapter`s from `@agentic-kit/harness`, keyed
by the names in `@constructive-db/harness-registry` — the same names and the
same resolution `agent:code_task` uses for its Kubernetes Job pods, so a run
asks for `pi` and gets pi whether it lands in a pod or on a machine. Only the
placement differs: the pod restores a workspace and reads a Job environment;
this host resolves `--cwd` under the directory it was started in and signs with
the machine's own credential.

```ts
// src/registry.ts
export const HOST_HARNESSES: HostHarnessRegistry = {
  pi: piHostHarness
};
```

`pi` is `piHarness` from `@agentic-kit/pi`, with pi
(`@earendil-works/pi-coding-agent`) loaded from the machine's own install.
Adding a sibling is one entry here — a `HostHarness` that turns the host's lanes
into the adapter's start options and drives the run from a prompt line — and
no change to the runner, the relay, or the protocol. A name that is a harness
but is not carried here (`agentic`, which needs a gateway a machine does not
have) is refused by name, never substituted.

## Lanes

- **Run log** — the platform's `agent_run` / `agent_event` tables through the
  agent GraphQL api, as a `@agentic-kit/run-log` `RunLogStore`
  (`@agentic-kit/run-log-client`). This is the same store the Desktop's local
  runs write, so a run hosted here reads back in the RunsPanel with no relay in
  the middle. The run row is kept current (`running`, `idle`, `failed`).
- **Gate** — `@agentic-kit/run-log-gate`: the operator's rules from the host
  config decide, and what they leave as `ask` is put on the run log as an
  approval request for any client reading the run to answer; the verdict is
  recorded there and mirrored as `approval_*` events on the session.
- **cwd** — `--cwd` is resolved under the directory the host was started in
  (the runner's policy `cwd`) and refused outside it.

## Credentials

The host authenticates to the platform with the **same machine-local account
credential the `constructive` CLI and the Desktop use**: appstash's
`constructive` store, target `agent`. Discovery, in order:

1. The active appstash context (or the one named by `context` in the host
   config): its `agent` endpoint and stored token, under
   `~/.constructive/` — what `constructive auth` wrote.
2. The environment: `CONSTRUCTIVE_AGENT_ENDPOINT` (or `CONSTRUCTIVE_ENDPOINT`)
   and `CONSTRUCTIVE_TOKEN`.
3. Neither: the host exits `1` with appstash's actionable message
   (`constructive context create` / `constructive auth`, or the variables above).

The **model key is pi's own**: pi reads its auth storage under its agent
directory (`agentDir` in the host config, or pi's default) and nothing in this
package reads, holds or logs it. The host writes no credential of its own to
stdout, so none of its own reaches the relay's ledger.

It cannot promise more than that. What a tool returns is forwarded as the
tool's output, so a gate rule that allows the agent to read pi's auth file, or
to print the environment the runner let through, can put a credential in the run
log. The gate's rules are the control for that: an `allow` on `read` or `bash`
is also a decision about what may reach the relay.

Because the runner passes only allow-listed environment variables to what it
spawns, a machine policy that runs this host must allow at least `HOME`
(appstash and pi resolve their directories from it) and `PATH`; if the platform
credential comes from the environment rather than a context, allow
`CONSTRUCTIVE_TOKEN` and `CONSTRUCTIVE_AGENT_ENDPOINT` too.

## Config

`<appstash config dir>/agent-host.json` (`~/.constructive/config/agent-host.json`
on a typical install), or `--config <file>`. Absent is fine; present and
malformed is refused.

```json
{
  "context": "prod",
  "agentDir": "/home/me/.pi/agent",
  "gate": {
    "defaultDecision": "ask",
    "rules": [
      { "tool": "read", "decision": "allow" },
      { "tool": "bash", "decision": "ask", "reason": "shell commands are reviewed" }
    ]
  },
  "approvals": { "timeoutMs": 300000, "onTimeout": "deny", "intervalMs": 1000 }
}
```

The config is decided on the machine and never travels over the wire: a
relay can open a session, but what the agent may do without asking is the
owner's verdict, held here.
