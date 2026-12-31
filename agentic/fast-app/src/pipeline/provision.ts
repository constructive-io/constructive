import type { ProvisionDatabaseDetails } from '@agentic-kit/db-tools';

export type AppProvisionRequest = {
  databaseName: string;
  signal?: AbortSignal;
} & ({ mode: 'create' } | { mode: 'replace'; replaces: string } | { mode: 'adopt'; databaseId: string });

export type AppProvisionNameDecision =
  | { kind: 'rename'; databaseName: string }
  | { kind: 'adopt'; databaseId: string }
  | { kind: 'stop' };

export type ProvisionAppDatabaseOptions = {
  databaseName: string;
  replaces?: string;
  signal?: AbortSignal;
  /** Prepare the workspace before requesting the database. */
  prepare?: (signal?: AbortSignal) => Promise<void>;
  request: (options: AppProvisionRequest) => Promise<ProvisionDatabaseDetails>;
  /** Explicit policy for a held name; the default is never to adopt or rename. */
  onNameTaken?: (
    current: AppProvisionRequest, details: ProvisionDatabaseDetails
  ) => AppProvisionNameDecision | Promise<AppProvisionNameDecision>;
  /** Extra calls to resume a pending provision using the same request. */
  maxResumes?: number;
};

export async function provisionAppDatabase({
  databaseName, replaces, signal, prepare, request, onNameTaken, maxResumes = 2
}: ProvisionAppDatabaseOptions): Promise<{ request: AppProvisionRequest; details: ProvisionDatabaseDetails }> {
  signal?.throwIfAborted();
  await prepare?.(signal);
  const initial: AppProvisionRequest = replaces === undefined
    ? { databaseName, signal, mode: 'create' }
    : { databaseName, signal, mode: 'replace', replaces };
  let current: AppProvisionRequest = initial;
  const attempt = () => {
    signal?.throwIfAborted();
    return request(current);
  };
  let details = await attempt();
  if (details.code === 'name-taken' && onNameTaken) {
    signal?.throwIfAborted();
    const decision = await onNameTaken(current, details);
    if (decision.kind !== 'stop') {
      if (decision.kind === 'rename') {
        current = { ...initial, databaseName: decision.databaseName };
      } else {
        current = { mode: 'adopt', databaseId: decision.databaseId, databaseName, signal };
      }
      details = await attempt();
    }
  }
  for (let resumed = 0; details.pending && resumed < maxResumes; resumed++) {
    details = await attempt();
  }
  signal?.throwIfAborted();
  return { request: current, details };
}
