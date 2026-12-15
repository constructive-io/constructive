// The command line: `constructive-agent-host --run <run_id> [--harness <name>]
// [--cwd <dir>] [--config <file>] [--run-table <name> --event-table <name>]`.
// The run id is the one thing the caller must say — the run already exists,
// opened by whoever bound the session — and the rest has defaults the shared
// registry and the host config supply. The two table flags name the run plane
// when it is not the app-scope default: a machine chat's run lives in the org
// plane (`org_agent_run`/`org_agent_event`), which an ordinary org member may
// write where the database plane's `agent_run` is invisible to them.

export interface HostArgs {
  runId: string;
  harness?: string;
  cwd?: string;
  config?: string;
  /** The run plane's run table, when the run is not in the app plane. */
  runTable?: string;
  /** The run plane's event table; always given with `runTable`. */
  eventTable?: string;
}

export const USAGE =
  'usage: constructive-agent-host --run <run_id> [--harness <name>] [--cwd <dir>] [--config <file>] [--run-table <name> --event-table <name>]';

export class UsageError extends Error {
  constructor(message: string) {
    super(`${message}\n${USAGE}`);
    this.name = 'UsageError';
  }
}

type Flag = 'run' | 'harness' | 'cwd' | 'config' | 'run-table' | 'event-table';

const FLAGS: readonly Flag[] = ['run', 'harness', 'cwd', 'config', 'run-table', 'event-table'];

/** A physical table name, safe to inflect into a GraphQL field name. */
const TABLE_NAME = /^[a-z][a-z0-9_]{0,62}$/;

export function parseArgs(argv: readonly string[]): HostArgs {
  const values: Partial<Record<Flag, string>> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const flag = arg.startsWith('--') ? arg.slice(2, eq === -1 ? undefined : eq) : undefined;
    if (flag === undefined || !FLAGS.includes(flag as Flag)) {
      throw new UsageError(`unexpected argument '${arg}'`);
    }
    const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
    if (value === undefined || value.length === 0 || (eq === -1 && value.startsWith('--'))) {
      throw new UsageError(`--${flag} needs a value`);
    }
    if (values[flag as Flag] !== undefined) {
      throw new UsageError(`--${flag} given twice`);
    }
    values[flag as Flag] = value;
  }
  if (values.run === undefined) {
    throw new UsageError('--run <run_id> is required');
  }
  const runTable = values['run-table'];
  const eventTable = values['event-table'];
  if ((runTable === undefined) !== (eventTable === undefined)) {
    throw new UsageError('--run-table and --event-table must be given together');
  }
  if (runTable !== undefined && eventTable !== undefined) {
    for (const [flag, name] of [
      ['run-table', runTable],
      ['event-table', eventTable]
    ] as const) {
      if (!TABLE_NAME.test(name)) {
        throw new UsageError(
          `--${flag} '${name}' is not a bare snake_case table name (for example 'org_agent_run')`
        );
      }
    }
  }
  return {
    runId: values.run,
    ...(values.harness !== undefined ? { harness: values.harness } : {}),
    ...(values.cwd !== undefined ? { cwd: values.cwd } : {}),
    ...(values.config !== undefined ? { config: values.config } : {}),
    ...(runTable !== undefined ? { runTable } : {}),
    ...(eventTable !== undefined ? { eventTable } : {})
  };
}
