import { CliError, type CommandContext, ExitCode } from '@agentic-kit/command';
import { PROJECT_FILE, readProjectFile } from '@agentic-kit/db-tools';

import type { CliCode } from '../errors';
import { CLI_NAME } from '../session';

/** The database this directory is bound to, or the command error the binding state gives. */
export async function readBoundDatabase(ctx: CommandContext): Promise<{ id: string; name: string }> {
  const file = await readProjectFile(ctx.cwd);
  if (file.kind === 'failed') {
    throw new CliError<CliCode>({ code: 'invalid-binding', message: file.failure.message, hint: file.failure.hint, exitCode: ExitCode.usage, details: { file: PROJECT_FILE } });
  }
  const database = file.value?.database;
  if (!database?.name) {
    throw new CliError<CliCode>({
      code: 'not-bound',
      message: database ? `The binding in ${PROJECT_FILE} names no database name, so the app's endpoints can't be found.` : 'This directory is not bound to a database, so it has no app.',
      hint: `Bind it with "${CLI_NAME} db use <name-or-id>" or "${CLI_NAME} db create <name>".`,
      next: [ctx.next(['db', 'use', { placeholder: 'name-or-id' }], 'Bind this directory to a database you already have'), ctx.next(['db', 'list'], 'See the databases this account has')]
    });
  }
  return { id: database.id, name: database.name };
}
