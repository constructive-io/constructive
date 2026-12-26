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
