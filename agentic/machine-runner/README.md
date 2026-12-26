# @constructive-db/machine-runner

The machine runner: the Node daemon a user installs on their own machine for
Remote Control. It is a **remote control and
nothing else**: it dials **out** to a machine relay over WebSocket — it never
listens on a port — runs the allow-listed commands the relay hands it (in a pty
for a terminal, on pipes otherwise), streams their bytes back as
`@constructive-db/machine-protocol` frames, and stops them when told. When the
relay connection drops, it redials with exponential backoff and re-registers
the machine.

The runner knows nothing about what it runs. It has no notion of agents,
Claude, Codex, runs, approvals or events; it never reads a byte of a
command's output. Everything agentic sits *above* it, as ordinary commands
(`constructive-agent-cli` from `@constructive-db/agent-cli`,
`constructive-agent-host` from `@constructive-db/coding-host`) that the relay
asks it to run and whose stdout the relay interprets. Keep it that way.

## Install

```
npm i -g @constructive-db/machine-runner
```

MIT-licensed and dependency-light on purpose (`node-pty`, `ws`,
`@pgpmjs/logger`): it holds no database connection and no schema knowledge — every
authorization answer comes from the relay it dials. `node-pty` is an optional
dependency with binaries for macOS, Windows and glibc Linux; elsewhere npm needs
a C++ compiler to build it.

## Usage

```
machine-runner enroll --relay wss://relay.example.com \
  --machine <machine-uuid> --database <database-uuid>
# the enrollment token is read from stdin or MACHINE_ENROLLMENT_TOKEN, never argv

machine-runner start          # dial the relay and serve sessions
machine-runner status         # what this runner is enrolled in, never secrets
```

`enroll` writes the config `start` reads: `~/.machine-runner/config.json` at
mode 0600, or wherever `--config <path>` / `MACHINE_RUNNER_CONFIG` points. A
bare `machine-runner --config <path>` still boots the daemon, which is how the
deployed unit and the bundle invoke it.

The relay connection is kept up without help: a handshake timeout and
ping/pong catch a silent network, and redials back off from 1s to 60s with
jitter until the relay sends `enrolled`. Only a twice-rejected enrollment token
stops them. While it is down the log names the failing layer (interface, raw IP,
DNS, TLS or endpoint), and an outage longer than five minutes is logged as an
alert. `<config name>.heartbeat.json`, beside the config, is rewritten every 10s for a
supervisor or watchdog to check.

## Outage recovery

Generate the service as the same user that enrolled the machine. The generator
prints the config; it does not install or activate it.

```sh
# macOS: install and start a per-user LaunchAgent
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/.machine-runner/logs"
machine-runner supervise --platform launchd --log-dir "$HOME/.machine-runner/logs" \
  > "$HOME/Library/LaunchAgents/io.constructive.machine-runner.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/io.constructive.machine-runner.plist"

# Linux: install and start a per-user systemd service
mkdir -p "$HOME/.config/systemd/user"
machine-runner supervise --platform systemd > "$HOME/.config/systemd/user/machine-runner.service"
systemctl --user daemon-reload
systemctl --user enable --now machine-runner.service
```

Both services restart the runner when it exits. To catch a hung process, run
`machine-runner watchdog --config /absolute/path/to/config.json` periodically
as the same user (for example, from a launchd interval job or a systemd user
timer). It prints JSON and exits non-zero for a missing, invalid, or stale
heartbeat (60s by default, adjustable with `--max-age-ms`). The scheduler can
alert on failure or restart the known service with
`launchctl kickstart -k "gui/$(id -u)/io.constructive.machine-runner"` or
`systemctl --user restart machine-runner.service`, respectively. Use the same
config as the service and absolute paths in scheduled jobs. A fresh heartbeat
from a runner that is still reconnecting is not a reason to restart it.

When a WSS relay's system lookup fails, the runner tries a DNS cache flush at
most once per minute. It reports when administrator privileges are needed and
does not escalate privileges. If DNS remains unavailable, the runner can use a
previously resolved IP for that hostname for up to 24 hours (in memory only).
It still authenticates the original hostname over TLS. Plaintext WS connections
do not use the cached IP path.

Alerts are always logged. To also send them as JSON to an external endpoint,
set the following in the runner config, or set
`MACHINE_RUNNER_ALERT_WEBHOOK_URL` in the service environment. The config takes
precedence and the default request timeout is 10 seconds. HTTPS is required
except for loopback endpoints. Keep any header credentials in the protected config.

```json
"alert": {
  "webhookUrl": "https://alerts.example.com/machine-runner",
  "timeoutMs": 10000
}
```

## Configuration

The config carries a **list of enrollments** — one per relay/database this
machine is enrolled in — plus the local policy:

```json
{
  "enrollments": [
    {
      "machineId": "<machine-uuid>",
      "relayUrl": "wss://relay.example.com",
      "token": "<machine token>",
      "database": "db-uuid"
    }
  ],
  "policy": {
    "allowedCommands": ["echo", "ls", "git"],
    "cwd": "/home/me/work",
    "env": {
      "allow": ["PATH", "HOME", "TERM", "LANG"],
      "set": { "CONSTRUCTIVE_SESSION": "1" }
    }
  }
}
```

The policy is decided here, on the machine, and never travels over the wire: a
command not in `allowedCommands` is refused with an error frame, sessions
start in the policy's `cwd`, and the spawned environment contains only the
allow-listed pass-through variables plus the explicit `set` map — the runner's
own environment (tokens included) never reaches a session.

## What a session is

An `open` frame names a command, its arguments, whether it wants a terminal,
and optionally a directory. The runner:

- refuses the command unless it is in `allowedCommands`, and refuses a `cwd`
  that resolves outside the policy's `cwd` (a sibling such as
  `/home/me/work-other` is outside `/home/me/work`);
- spawns it in a pty (`interactive: true`, with `cols`/`rows`) or on pipes,
  in that directory, with the projected environment;
- streams `output` frames (pipe output tagged `stdout`/`stderr`; pty output is
  the terminal's byte stream), writes `input` frames to its stdin, applies
  `resize` and `signal`, and reports `exit` or `error`;
- keeps a detached interactive session alive with a bounded scrollback until
  a client reattaches or the session is closed.

Separately from sessions, the runner answers two read-only path requests,
`path_list` and `path_read`, each naming a relative `path` under an optional
`root` (itself resolved under the policy's `cwd`, as an `open`'s `cwd` is). It:

- refuses an absolute path, a `..` segment or a NUL byte (`PATH_INVALID`), and
  a path — or a symlink anywhere along it — that resolves outside the root
  (`PATH_OUTSIDE_ROOT`);
- answers `path_listing` (name, kind, size; symlinks reported, not followed)
  or `path_content` (base64 bytes);
- refuses a directory of more than `MAX_LIST_ENTRIES` entries
  (`DIRECTORY_TOO_LARGE`) and a file of more than `MAX_READ_BYTES` bytes
  (`FILE_TOO_LARGE`) rather than truncating either;
- answers every failure as an `error` frame carrying the request's
  `requestId` and one of the `PATH_ERROR_CODES`.

It writes nothing. Which root a request may name is the relay's decision, not
the runner's: the runner only guarantees it stays under its policy.

That is the whole contract. An agent session is one of these whose command
happens to be an agent program — the relay composes that command and reads
its output; the runner ran an allow-listed command:

```json
"policy": {
  "allowedCommands": ["bash", "git", "constructive-agent-cli", "constructive-agent-host"],
  "cwd": "/home/me/work",
  "env": { "allow": ["PATH", "HOME"] }
}
```

## Terminals without the daemon

`@constructive-db/machine-runner/terminal` starts the programs of a terminal
session for a host that brings its own connection, such as
`@constructive-db/host-daemon`. The owner's `TerminalPolicy` lists shells (whole
argument lists, run in a pty) and stored commands (one line for `/bin/sh`, run on
pipes without input); a caller only names one.

```ts
import { loadPty, startCommand, startShell } from '@constructive-db/machine-runner/terminal';

await loadPty(); // rejects where node-pty cannot be loaded
const shell = await startShell(policy, policy.shells.bash, 80, 24);
shell.onData(data => process.stdout.write(data));
shell.write?.('ls\r');
await shell.end(); // SIGHUP to the process group, SIGKILL after two seconds
```

`hold(true)` stops reading, so the program waits once its buffer is full. `write`
returns false when the program has left too much of its input unread. Each shell has
a small Node process of its own that holds the pty: whatever else the host starts
cannot reach the terminal, and the shell ends with the host.
