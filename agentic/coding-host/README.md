# @constructive-db/coding-host

Run the Pi coding agent on a machine without a desktop app, using Node.js
22.19 or later. The machine runner launches `constructive-agent-host` as an
ordinary allow-listed command on **pipes**, not in a pty. This package embeds
Pi through `@agentic-kit/pi` and implements the existing
`@constructive-db/machine-protocol` agent stdio contract. It opens no sockets
for clients and has no relay or enrollment configuration of its own.

```sh
npm install -g @constructive-db/coding-host
constructive-agent-host --help
```

Install the executable on the runner account's PATH and add
`constructive-agent-host` to the runner's `allowedCommands`. Launch it in an
approved workspace with an `embedded` run binding; the relay supplies
`--run <run-id>`. Pi uses the machine account's configured model and
credentials. The command does not accept storage paths from the remote caller.
Provide only the provider credentials it needs, using the runner's environment
policy or Pi's auth storage, not command-line arguments.

Send one prompt per input line. The host returns JSON-line `AgentEvent`s on
stdout and sends diagnostics to stderr. Prompts share one live Pi session
and execute in order. Tool calls wait for a matching `approval_decision`
line; unanswered requests are denied on timeout or loss of the approval
channel. Approvals are not an OS sandbox: a tool you approve runs with the
machine account's permissions. Pi transcripts are saved in its normal session
directory. Local embedders can set `agentDir` and `sessionsDir` when calling
`createPiCodingSession`.

The host does not replace the Desktop v2 Control API. The v2 machine client,
Desktop workspace/UI state, and the sync mirror are separate from this
stdio-based execution path.

## Embed in an existing Pi host

`createEmbeddedCodingSession` takes the host's Pi module and run options,
including a restored session manager and model runtime in `session`, a
`createResourceLoader` callback that receives the composed extension factories,
and optional `log` and `permissions` lanes. It returns the underlying
`session`, `resourceLoader`, and `run.lanes`; `close()` stops an active turn
and denies pending lane approvals so the turn can settle. It awaits the
extensions' `session_shutdown` handlers and flushes the lanes before
disposing the session. The host still owns dismissal of any approval UI and
controls session ownership and UI binding.

`promptEmbeddedSession` forwards Pi prompt options and invokes the preflight
callback as Pi dispatches the prompt. The result includes Pi's disposition, if
reported. A rejection before a turn starts is returned as a refusal; an error
after a turn starts is thrown. If the `started` callback throws, the helper
does not cancel the turn: it propagates the callback error after Pi settles
the turn, unless the turn itself fails first.
