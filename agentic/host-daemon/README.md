# Constructive Host Daemon

Run coding sessions on a headless machine and connect to them through the
Constructive v2 machine relay. The daemon exposes its Control API on loopback
and connects outbound to the configured relay.

## Set up a machine

Add a machine in your Constructive client and paste the command it shows. It works
once, for 15 minutes, and needs Node.js 22.19 or newer:

```
npm i --prefix ~/.constructive-host/app @constructive-db/host-daemon@<version> && \
  ~/.constructive-host/app/node_modules/.bin/constructive-host pair --api <url> --relay <url> --database <id> --machine <id> --code <code>
```

This installs the program, trades the code for a secret of the machine's own, and
starts it as a systemd service that comes back after a crash and on every boot, also
when nobody logs in. When the command fails on the way, run it again. The command has
a `--machines <name>` when the database calls its table of machines something else.

`constructive-host` below stands for that long path.

| Command | |
|---|---|
| `status` | one line of JSON: what the machine is, how it is connected, whether the service runs and starts on boot |
| `install` | write the service again and restart it; run it after a change, a new version of the daemon or of Node.js |
| `uninstall` | stop the service and remove it; the chats and the secret stay |
| `start` | run in this terminal instead of as a service |

- One host runs per folder: `start` ends at once while the service runs, and `install`
  while another one does. A second machine on the same computer needs a folder of its
  own (`--dir`), and only one of them can be the service.
- To upgrade, run the `npm i` part with the new version, then `install`. Turns that
  are running end.
- The service gets your `PATH` from the shell that ran `install` and nothing else of
  its environment. `journalctl --user -u constructive-host` shows its log.
- On some servers only root may let services run without a login. `install` then
  shows the `sudo` line to run.
- Without systemd, as on macOS and in most containers, `pair` keeps running in the
  terminal and the machine is online as long as it does. `--foreground` does the same
  where systemd is there. In a container, keep `~/.constructive-host` in a volume; the
  same command can then start it every time.
- To move a machine to another account, pair it again. It keeps its folders, its
  permission mode and its chats.
- To remove a machine, run `uninstall`, delete `~/.constructive-host` and revoke the
  machine in the client.

### Model keys

The machine needs a sign-in for the agent, or a chat ends with "No model selected".
Pi reads its keys from `~/.constructive-host/agent/auth.json`, not from `~/.pi`, and
the service sees no key that is set in your shell:

```
{ "anthropic": { "type": "api_key", "key": "..." } }
```

Make the file readable for you alone (`chmod 600`) and run `install`. Codex and other
external agents use their own sign-in on the machine.

## What it does

Only the owner can use the machine from outside. The relay names the owner on
every connection and the daemon compares that with the user who set the machine
up. When the two differ, or the relay names nobody, every call gets a 403.

The machine reports what works on it: `git` when git is installed, `agent` when
the harness could be loaded. A harness that cannot load does not stop the
daemon: files and git still work, and a new chat gets a 503 with the reason.

Workspaces lie in the folders the owner allows. The first one,
`~/constructive-workspaces` unless `pair` got a `--root <dir>`, is made during
setup and is the first workspace; projects created or cloned from outside go
there. `constructive-host add-root <dir>` allows another folder. It only works on
the machine itself, and refuses a folder that holds the daemon's own files. A
workspace outside the allowed folders is hidden, with its chats kept, until its
folder is allowed again. This limits the Control API, not the agent: in the
`full` permission mode the agent can use the whole account.

The permission mode says when the agent asks: `ask` before every command and file
change, `workspace` only for a risky one or one that leaves the workspace, `full`
never. The default is `full`; `pair --permission-mode` sets another for the machine,
and a client can change it later, also for one chat. The answer "always" can cover more
than the call it is given for; an approval says in `always` what that is. In every
mode the agent is kept away from credential stores such as `~/.ssh` and from the
daemon's own files, as far as that can be seen in a command.

For Pi the check covers its own tools only, so extensions and MCP servers set up
for Pi are not loaded, nor anything from a workspace's `.pi` folder. An `AGENTS.md`
or `CLAUDE.md` that is a link out of its folder, or to a file such as `.env`, is
left out. Commands run without the variables of the daemon's environment that look
like secrets, and the model sees a placeholder where a result holds such a value or
the token of the machine.

The git commands behind the Control API run no hook, so a commit made there skips
your `pre-commit` hook. Of the other programs a repository's config can name they
run two: filters, which Git LFS needs, and gpg for signed commits. A clone brings
no such config along, but a project copied with its `.git` folder can. They do not
look for a repository above the allowed folders. Git in the agent's own shell is
not changed. Files inside `.git` cannot be written through the Control API.

When the machine is revoked, or another host connects with its credential, the
daemon ends every turn and refuses new ones. It keeps asking the relay every few
minutes and works again once it is accepted; `status` shows `stopped` meanwhile.

A turn that fails on the network waits and is tried again; the log and the
chat's `retrying` field say why. Turns still open when the host stops continue
once it is back, but one that was running for the third time ends with an error.

Chats are copied to the platform, so they can be read while the machine is off:
what is said, the calls of tools with their results, and whether a turn runs. The
daemon does that with the machine's own secret, without a sign-in, and sends later
what the platform missed. When somebody ends the run there, the daemon stops its
turn at the next thing it has to send. A client can switch the copy off for one
chat; what is said and done from then on until it is on again never leaves the
machine this way. Questions to approve a command are never copied.

Pi is the default harness. The standalone CLI also supports Codex,
Antigravity, a custom ACP command, and a scripted harness for testing. An ACP
agent starts in the workspace of its chat, so give its files as full paths.
Applications embedding the daemon can inject additional drivers with
`createExternalDriverRegistry({ drivers })`.

An application that brings its own agent can import only the part it needs:
`@constructive-db/host-daemon/core` is the tunnel, the Control API and the
workspace file access, without any agent SDK, and
`@constructive-db/host-daemon/drivers` is the external CLI drivers.
`startHostHttpServer` serves callers from the relay only when it is given
`authorizeRemoteClient`.

## Terminals

A shell on the machine, opened from elsewhere, is off until you switch it on here:

```
constructive-host terminal on
constructive-host terminal add test "cd ~/app && npm test"
constructive-host terminal remove test
constructive-host terminal off
```

Run `constructive-host install` after a change. A machine that is paired as another one
starts with terminals off.

`on` stores your login shell. A caller names a shell or a stored command and sends
no program, argument, folder or environment of its own. `config.json` holds the
rest: under `terminal`, `cwd` (default: your home folder), more `shells`, and `env`
with `allow` (which of the daemon's variables a program sees) and `set`.

- A session goes on when no window shows it. At most 8 run at once; the last 8 that
  ended can be read for ten minutes. Each keeps its last 256 KiB of output.
- A program waits when the window that types in it is behind, at most ten seconds
  for a window that takes nothing.
- When the machine is revoked or another host takes its place, its sessions are
  ended and none is started until the relay accepts it again.
- Ending a session is like closing an ssh connection. What ignores the hang-up goes
  on, for example a program under `nohup` or `setsid`, also in the foreground of a
  shell. Only the shell itself, or a stored command, is killed after two seconds.
- When the daemon itself is killed, its shells end, but stored commands go on and no
  list shows them any more. A service manager that ends the whole group, as systemd
  does, ends them too.
- The daemon tells the platform that a terminal was opened and when, never what is
  typed or shown. What the platform misses is sent later.
- Terminals need `node-pty`, an optional dependency. Without it the daemon says so
  once and does everything else.
