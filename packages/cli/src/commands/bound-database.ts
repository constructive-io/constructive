import { CliError, type CommandContext, ExitCode } from '@agentic-kit/command';
import { type AppEntry, InvalidAppContextError, PROJECT_FILE, readProjectBinding } from '@agentic-kit/db-tools';
import { currentContextName } from '@agentic-kit/session';

import type { CliCode } from '../errors';
import { CLI_NAME, knownContext, openCliStore } from '../session';
import { endpointStoreFor } from './endpoint-store';

/**
 * The database this directory is bound to on the selected network: project id in the folder file, project entry in
 * the shared store, apis entry of the network, then the database id. Its app entry gives the database name.
 */
export async function readBoundDatabase(ctx: CommandContext, selectedNetwork?: string): Promise<{ id: string; name: string; app: AppEntry }> {
  const store = openCliStore(ctx.env);
  const network = selectedNetwork ?? knownContext(ctx, store) ?? currentContextName(store);
  if (!network) {
    throw new CliError<CliCode>({
      code: 'not-bound',
      message: 'No backend context is chosen, so the database link of this directory cannot be resolved.',
      hint: `Choose one with "${CLI_NAME} context use <name>", or pass --context.`,
      next: [ctx.next(['context', 'list'], 'List the contexts')]
    });
  }
  const binding = await readProjectBinding(ctx.cwd, network, store);
  if (binding.kind === 'failed') {
    throw new CliError<CliCode>({
      code: binding.failure.code === 'missing-credentials' ? 'invalid-binding' : 'not-bound',
      message: binding.failure.message,
      hint: binding.failure.hint ?? `Bind it with "${CLI_NAME} db use <name-or-id>" or "${CLI_NAME} db create <name>".`,
      exitCode: binding.failure.code === 'missing-credentials' ? ExitCode.usage : undefined,
      details: { file: PROJECT_FILE },
      next: [ctx.next(['db', 'use', { placeholder: 'name-or-id' }], 'Bind this directory to a database you already have'), ctx.next(['db', 'list'], 'See the databases this account has')]
    });
  }
  const endpointStore = endpointStoreFor(store);
  let stored: ReturnType<typeof endpointStore.getApp>;
  try {
    stored = endpointStore.getApp(network, { id: binding.value.databaseId });
  } catch (error) {
    if (error instanceof InvalidAppContextError) throw new CliError<CliCode>({ code: 'failed', message: error.message });
    throw new CliError<CliCode>({ code: 'failed', message: `Could not read the ${network} network context: ${(error as Error).message}` });
  }
  if (!stored) {
    throw new CliError<CliCode>({
      code: 'not-bound',
      message: `No app is stored for database ${binding.value.databaseId} in the ${network} network context.`,
      hint: `Bind the directory again with "${CLI_NAME} db use ${binding.value.databaseId}".`
    });
  }
  return { id: binding.value.databaseId, name: stored.app.name, app: stored.app };
}
