# @constructive-db/machine-client

Portable, transport-neutral client for driving Constructive `/v2/` reverse-tunnel machine hosts from browsers, Electron, and Node.

Zero Node built-in imports, zero React/Electron dependencies, and no key handling or hosted discovery — callers inject `fetch`, `WebSocket`, and bearer credentials, and the client speaks `@constructive-db/machine-protocol` over `/v2/databases/:databaseId/machines/:machineId/{status,rpc,stream}`.

## Usage

```ts
import { createMachineClient } from '@constructive-db/machine-client';

const client = createMachineClient({
  transport: {
    relayUrl: 'https://relay.example.com',
    databaseId: 'db-1',
    machineId: 'machine-1',
    label: 'Linux Box',
    requiredCapabilities: ['fs', 'git']
  },
  authorization: {
    getBearer: async () => token
  }
});

const unsubscribe = client.subscribe({
  onEvent: event => console.log(event.seq, event.payload.kind),
  onGap: () => void client.getOverview(),
  onConnectionChange: state => console.log(state.status)
});

client.connect();

// Later:
unsubscribe();
client.close();
```

`createWorkspace({ name })` makes an empty project on the machine and
`cloneWorkspace({ url })` clones a repository; both land in the folder the
machine keeps its projects in. A clone resolves when it is complete. A path the
machine does not allow is a `RemoteBridgeError` with `code: 'path_refused'`.

## Terminals

A machine whose owner switched terminals on lists its shells, its stored commands
and the sessions that run. A session belongs to the machine: it goes on when no
window shows it.

```ts
const { shells, commands, sessions } = await client.listTerminals();

const terminal = await client.openTerminal({ cols: 80, rows: 24 }, {
  onOutput: (data, replay) => screen.write(data),
  onState: ({ cols, rows, typing }) => showWhoTypes(typing),
  onExit: ({ exitCode }) => console.log(exitCode),
  onRefused: ({ code, message }) => console.log(code, message),
  onConnectionChange: state => console.log(state.status)
});

terminal.write('ls\r'); // false: another window types, or the machine is away
terminal.detach();      // the program goes on
await terminal.end();   // the program ends

await client.attachTerminal(sessions[0].id, { cols: 80, rows: 24 }, handlers);
```

- The window that attached last types; `terminal.take(cols, rows)` takes the typing back,
  and waits for a machine that is away. When the machine refuses text, that text is
  dropped and `onState` says `typing: false`.
- The stream reconnects by itself and goes on after the last byte. `auth_error` and
  `unsupported_capability` are final.
- `replay` marks output from before this window attached. A terminal emulator must not
  send its answers to the queries in it.
- A refused call rejects with a `RemoteBridgeError` whose `code` says why, such as
  `terminals_off`, `unknown_name` or `too_many_sessions`.
- `client.close()` does not detach terminals.
