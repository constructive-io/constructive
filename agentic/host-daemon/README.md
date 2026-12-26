# Constructive Host Daemon

Run coding sessions on a headless machine and connect to them through the
Constructive v2 machine relay. The daemon exposes its Control API on loopback
and connects outbound to the configured relay.

Use the pairing command from your Constructive client to enroll the machine,
then use `constructive-host start` to connect and `constructive-host status`
to inspect the local enrollment. Node.js 22.19 or newer is required.

Only the owner can use the machine from outside. The relay names the owner on
every connection and the daemon compares that with the user who set the machine
up. When the two differ, or the relay names nobody, every call gets a 403.

The machine reports what works on it: `git` when git is installed, `agent` when
the harness could be loaded. A harness that cannot load does not stop the
daemon: files and git still work, and a new chat gets a 503 with the reason.

Workspaces lie in the folders the owner allows. The first one,
`~/constructive-workspaces` unless `enroll` got a `--root <dir>`, is made during
setup and is the first workspace; projects created or cloned from outside go
there. `constructive-host add-root <dir>` allows another folder. It only works on
the machine itself, and refuses a folder that holds the daemon's own files. A
workspace outside the allowed folders is hidden, with its chats kept, until its
folder is allowed again. This limits the Control API, not the agent: in the
`full` permission mode the agent can use the whole account.

The permission mode says when the agent asks: `ask` before every command and file
change, `workspace` only for a risky one or one that leaves the workspace, `full`
never. The default is `full`; `--permission-mode` sets another for the machine,
and a client can change it, also for one chat. The answer "always" can cover more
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

Restart the daemon after a change. A new enrollment starts with terminals off.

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
- Terminals need `node-pty`, an optional dependency. Without it the daemon says so
  once and does everything else.
