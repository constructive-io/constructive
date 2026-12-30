import { CliError, type CommandContext, ExitCode, failureError } from '@agentic-kit/command';
import { PROJECT_FILE, type ProjectApi, readProjectBinding, refreshBoundProjectEndpoints, statusAdapter } from '@agentic-kit/db-tools';
import { currentContextName } from '@agentic-kit/session';
import { api } from '@constructive-io/sdk';

import type { CliCode } from '../errors';
import { activeAccount, CLI_NAME, controlPlane, knownContext, openCliStore, type Session } from '../session';

/**
 * The database this directory is bound to on the selected network: project id in the folder file, project entry in
 * the shared store, apis entry of the network, then the database id and the endpoints it embeds.
 */
export async function readBoundDatabase(ctx: CommandContext, selectedNetwork?: string, session?: Session): Promise<{ id: string; name: string; api: ProjectApi }> {
  const store = openCliStore(ctx);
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
  let entry = binding.value.api;
  if (session && activeAccount(session) && entry.endpoints.some(({ url }) => /^http:/i.test(url))) {
    const { endpoint, bearer } = controlPlane(session);
    const client = api.createClient({ adapter: statusAdapter(endpoint, { Authorization: `Bearer ${bearer}` }) });
    const refreshed = await refreshBoundProjectEndpoints(client, store, binding.value, `Run "${CLI_NAME} db use <database> --yes" to bind this directory again.`, {
      allowUnavailableLookup: true,
      persist: !ctx.dryRun
    });
    if (refreshed.kind === 'failed') throw failureError(refreshed.failure);
    entry = refreshed.value;
  }
  return { id: binding.value.databaseId, name: entry.name, api: entry };
}
