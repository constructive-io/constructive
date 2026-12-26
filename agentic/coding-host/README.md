# @constructive-db/coding-host

Run the Pi coding agent without a desktop app, using Node.js 22.19 or later: as
a program that another one drives over stdin and stdout, or embedded in a Node
host. It embeds Pi through `@agentic-kit/pi` and opens no sockets for clients.

## Run as a program

```sh
npm install -g @constructive-db/coding-host
constructive-agent-host --help
```

Start `constructive-agent-host` on **pipes**, not in a pty, with the workspace as
its working directory. `--run <id>` names the run; without it Pi's session id is
used. Pi uses the configured model and credentials of the account it runs under.
Pass provider credentials through the environment or Pi's auth storage, not
through command-line arguments.

Send one prompt per input line. The host returns JSON-line `AgentEvent`s on
stdout and sends diagnostics to stderr. Prompts share one live Pi session
and execute in order. Tool calls wait for a matching `approval_decision`
line; unanswered requests are denied on timeout or loss of the approval
channel. Approvals are not an OS sandbox: a tool you approve runs with the
account's permissions. Pi transcripts are saved in its normal session
directory. Local embedders can set `agentDir` and `sessionsDir` when calling
`createPiCodingSession`.

The package exports what the other end of the pipes needs:

```ts
import { spawn } from 'node:child_process';
import { assertAgentEvent, encodeApprovalDecisionLine, LineSplitter } from '@constructive-db/coding-host';

const host = spawn('constructive-agent-host', { cwd: workspace });
const lines = new LineSplitter();
host.stdout.setEncoding('utf8').on('data', (chunk: string) => {
  for (const line of lines.push(chunk)) {
    const event = assertAgentEvent(JSON.parse(line));
    if (event.kind === 'text') process.stdout.write(event.text);
    if (event.kind === 'approval_requested') {
      host.stdin.write(encodeApprovalDecisionLine({
        kind: 'approval_decision', requestId: event.requestId, decision: 'deny'
      }));
    }
  }
});
host.stdin.write('Explain this repository\n');
```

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
