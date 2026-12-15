<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

# @constructive-db/harness-registry

The harness names Constructive's coding agent runs on, and how a host resolves a
request to one of them. Two hosts import it and carry one registry between them:

| Host | Where it runs | Carries |
| --- | --- | --- |
| `functions/agent/handlers/code_task` | a Kubernetes Job pod | `pi`, `agentic` |
| `compute/lib/agent-host` (`constructive-agent-host`) | the user's own machine, over the machine relay | `pi` |

```ts
import { HARNESSES, resolveHarness, type HarnessRegistry } from '@constructive-db/harness-registry';

// A host that carries every harness: the record is exhaustive by type.
const RUNNERS: HarnessRegistry<Runner> = { pi: runPi, agentic: runAgentic };
const harness = resolveHarness(input.harness, env.CODE_TASK_HARNESS);

// A host that carries a subset says which, and the rest are refused by name.
const HOST: HarnessSubset<HostHarness> = { pi: piHost };
const name = resolveHarness(argv.harness, undefined, carriedHarnesses(HOST));
```

`resolveHarness(hint, configured, carried)` takes the request's hint over the
host's configured default over `DEFAULT_HARNESS` (`pi`), and throws for a name
that is not a harness or that this host does not carry — never a silent
substitution, so a request for `agentic` on a host that only has `pi` fails
saying so rather than running the wrong agent.
