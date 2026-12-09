# @agentic-kit/mcp

Serves `HarnessTool`s from `@agentic-kit/harness` as MCP tools on `@modelcontextprotocol/server` 2.x. It's the MCP host beside the command host (`@agentic-kit/command`): a tool's name, description, parameters, effect, gate, failures and follow-up calls all come from the tool object, and the plan text and the gate's decision come from the harness (`renderPlan`, `callChange`).

```ts
import { constructiveDbTools, constructiveGateDeps } from '@agentic-kit/db-tools';
import { createConstructiveGatePolicy } from '@agentic-kit/harness';
import { serveStdio } from '@agentic-kit/mcp';

const server = serveStdio({
  name: 'constructive',
  version,
  tools,                       // the tools to serve
  gate: createConstructiveGatePolicy(constructiveGateDeps()),
  cwd: process.cwd(),          // the project the tools act on
  readOnly: true,              // true: only the tools that read; false: the tools that write too
  instructions                 // optional: the host's own guidance, sent after the server's
});
await server.closed;           // the client closed stdin
```

`createMcpServerFactory(options)` returns the same servers as a factory, for `createMcpHandler` on HTTP or an in-memory test.

## Modes and tools

`readOnly: true` serves the tools whose effect is `read`. `readOnly: false` serves every tool: each one whose effect is `write` or `destructive` shows the person its plan in a form, and runs only when they accept it.

Each tool is listed under its own name, with its label as `title`, its description, and its zod parameters as the input schema. Some model APIs refuse a tool whose input schema has `anyOf`, `oneOf`, `allOf` or `not` at its root, so the listed schema leaves such a rule out, and the sentence the schema gives as `x-rule` beside it ends the description; a call is still checked against the whole schema. A tool with a root rule and no `x-rule` is refused when the server is made:

| Effect | `annotations` |
|---|---|
| `read` | `{ readOnlyHint: true }` |
| `write`, `destructive` | `{ readOnlyHint: false, destructiveHint: true, idempotentHint: false }` |

MCP reads `destructiveHint: false` as "only adds" and `idempotentHint: true` as "a second call changes nothing more". A write may change or replace what exists, and the tool object promises neither, so a write says the MCP defaults out loud.

## The person approves each change in a plan form

A change is approved by the person in the form the server sends (MCP form elicitation), which shows its plan: what it acts on, as whom, and what it changes. No tool asks the host for a prompt of its own, so a host that lets the server's tools run (Claude Code with an allow rule for `mcp__<server>`) asks once, in the form.

1. **The plan.** The gate makes the plan of the call. When the call cannot run (no one signed in, no database bound), the gate's failure comes back and nothing changes.
2. **The form.** The server shows the plan and asks "Apply this change?", with the box ticked: accepting the form as shown applies the change. A decline, a closed question or a box the person unticks changes nothing: the result is `cancelled`, says that nothing was changed, and carries the plan. The approval id of the plan is signed into the request state, and the gate makes the plan again when the answer comes back: a plan that changed meanwhile is shown again, and only the plan the person accepted runs, which the tool checks once more at apply.
3. **The run.** The tool runs once, and its result carries the plan: its own text, then "The plan of this call:" and the rendered plan, and the plan as `plan` in the envelope.

A client that does not declare form elicitation can't show the plan, so a change from it is refused as `unsupported`, with the plan in the result for the person to make the change themselves. Serve such a client `readOnly: true`. The form doesn't decide whether a client may write by itself, because the client sends the answer: the host is trusted to show it to the person.

## Results

`content` is the tool's content, and `structuredContent` is an envelope:

- a success: `{ ok: true, data, plan?, calls? }`;
- a failure, with `isError: true`: `{ ok: false, error: { code, message, hint?, retryable?, errorId?, context? }, data?, plan?, calls? }`.

`plan` is there on every result of a write that got a plan. `calls` are the tool's follow-up calls, with tool names as they are, because the agent calls tools. A thrown tool error becomes `failed` with a fixed sentence that names the tool, and the error id when the server logged one; its text and stack are never shown, since they can carry the server's own words.

## Instructions

Every server sends instructions when a client connects. They name the read tools and say to call them first, name the tools that change things, and say that each shows the person its plan and runs only when they accept it. In read-only mode, they say that nothing changes through the server. The `instructions` option is added after them. Keep the whole text under 4,096 characters.

## stdio

`serveStdio` keeps stdout for the protocol: from the moment it starts, every other write to `process.stdout`, `console.log` among them, goes to stderr. A child process that inherits file descriptor 1 still writes past that, so a tool must start its child processes with piped output.
