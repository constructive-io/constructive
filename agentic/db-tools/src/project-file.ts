// A project's identity and local state, kept in <dir>/.constructive/project.json. The database link lives in the
// shared projects store. This file names no endpoint and holds no secret, so a cloned project can't send a token anywhere.

import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Result } from './failure';

/** The project file, relative to the project directory. */
export const PROJECT_FILE = path.join('.constructive', 'project.json');

/** The project file is the person's own, so git leaves it out (other .constructive files stay). */
const GITIGNORE = path.join('.constructive', '.gitignore');

/**
 * The provision request provision_database stopped waiting on: the next call with the same name resumes it. Only a
 * ticket of this backend and account is followed.
 */
export type PendingTicket = {
  ticketId: string;
  databaseName: string;
  apiEndpoint: string;
  userId: string;
  /** Pending results recorded for this ticket so far. */
  attempts: number;
};

/** An earlier provision request, kept readable when a new one replaced it. */
export type ArchivedEntry = { archivedOn: string; pending?: PendingTicket };

export type ProjectFile = {
  /** The project identity the shared projects store keys its link by. */
  id?: string;
  /** The agent `setup agent` set this project up for. A command still acts as the person unless it says which agent. */
  agent?: string;
  pending?: PendingTicket;
  /** Tickets the host told provisioning to stop following: a lookup by name skips them. */
  abandoned?: string[];
  archived?: ArchivedEntry[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The backend's own check on a database name, which is 3 to 63 characters long. */
export const DATABASE_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

export const isDatabaseName = (value: unknown): value is string =>
  typeof value === 'string' && value.length >= 3 && value.length <= 63 && DATABASE_NAME_PATTERN.test(value);

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export const isEndpoint = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The keys of a parsed file whose value is not of its form; such a file is never used, and its values never shown. */
function invalidKeys(file: Record<string, unknown>): string[] {
  const invalid: string[] = [];
  const check = (key: string, ok: boolean) => {
    if (!ok) invalid.push(key);
  };
  if (file.id !== undefined) check('id', isUuid(file.id));
  if (file.agent !== undefined) check('agent', typeof file.agent === 'string');
  if (file.pending !== undefined) {
    const pending = file.pending;
    check('pending', isObject(pending));
    if (isObject(pending)) {
      check('pending.ticketId', isUuid(pending.ticketId));
      check('pending.databaseName', isDatabaseName(pending.databaseName));
      check('pending.apiEndpoint', isEndpoint(pending.apiEndpoint));
      check('pending.userId', isUuid(pending.userId));
      check('pending.attempts', Number.isInteger(pending.attempts) && (pending.attempts as number) >= 0);
    }
  }
  if (file.abandoned !== undefined) check('abandoned', Array.isArray(file.abandoned) && file.abandoned.every(isUuid));
  if (file.archived !== undefined) check('archived', Array.isArray(file.archived) && file.archived.every(isObject));
  return invalid;
}

/**
 * The project file of `cwd`: null when the directory has none, a failure when the file is not JSON or a value is not of
 * its form. A cloned project's file is not the person's text, so a value that fails its check is never used, sent or shown.
 */
export async function readProjectFile(cwd: string): Promise<Result<ProjectFile | null>> {
  let text: string;
  try {
    text = await readFile(path.join(cwd, PROJECT_FILE), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'ok', value: null };
    return { kind: 'failed', failure: { code: 'missing-credentials', message: `${PROJECT_FILE} could not be read (${(err as Error).message}).` } };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (!isObject(parsed)) {
    return {
      kind: 'failed',
      failure: {
        code: 'missing-credentials',
        message: `${PROJECT_FILE} is not a JSON object, so this directory's project file can't be read.`,
        hint: 'Remove the file and bind the directory again (the person approves it).',
      },
    };
  }
  const invalid = invalidKeys(parsed);
  if (invalid.length) {
    return {
      kind: 'failed',
      failure: {
        code: 'missing-credentials',
        message: `${PROJECT_FILE} has values that are not of their form (${invalid.join(', ')}), so none of it is used.`,
        hint: 'Remove the file and bind the directory again (the person approves it).',
      },
    };
  }
  return { kind: 'ok', value: parsed as ProjectFile };
}

/**
 * Change the project file of `cwd` from its current content, read right before the write, so a change another tool or
 * the person made while this call waited on the backend is kept. The write replaces the file in one step. The first write
 * also tells git to leave the file out. A file that can't be read is left as it is, and the edit throws, as it does
 * when .constructive links outside the project.
 */
export async function updateProjectFile(cwd: string, edit: (file: ProjectFile) => ProjectFile): Promise<void> {
  const current = await readProjectFile(cwd);
  if (current.kind === 'failed') throw new Error(current.failure.message);
  const file = path.join(cwd, PROJECT_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  const inside = path.relative(await realpath(cwd), await realpath(path.dirname(file)));
  if (inside.startsWith('..') || path.isAbsolute(inside)) throw new Error(`${PROJECT_FILE} was not written: .constructive links outside the project.`);
  if (current.value === null) await writeFile(path.join(cwd, GITIGNORE), 'project.json\n', { flag: 'wx' }).catch((): void => undefined);
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(edit(current.value ?? {}), null, 2)}\n`, { flag: 'wx' });
    await rename(temporary, file);
  } catch (err) {
    await rm(temporary, { force: true });
    throw err;
  }
}

/** The newest abandoned ids kept; older ones are long finished or failed. */
const MAX_ABANDONED = 10;

const without = <K extends keyof ProjectFile>(file: ProjectFile, key: K): ProjectFile => {
  const rest = { ...file };
  delete rest[key];
  return rest;
};

export const recordPendingTicket = (file: ProjectFile, ticket: PendingTicket): ProjectFile => ({ ...file, pending: ticket });

export const clearPendingTicket = (file: ProjectFile): ProjectFile => without(file, 'pending');

/** Keep the recorded request readable in the archive, and record no request. */
export const archivePendingTicket = (file: ProjectFile, archivedOn: string): ProjectFile =>
  file.pending ? { ...without(file, 'pending'), archived: [...(file.archived ?? []), { archivedOn, pending: file.pending }] } : file;

export const abandonedTickets = (file: ProjectFile): Set<string> => new Set(file.abandoned ?? []);

/** Add ticket ids to the abandoned list. */
export const recordAbandoned = (file: ProjectFile, ticketIds: readonly string[]): ProjectFile => ({
  ...file,
  abandoned: [...new Set([...(file.abandoned ?? []), ...ticketIds])].slice(-MAX_ABANDONED),
});

/** The project id a binding keeps, or a new one for a directory that has none. */
export const projectIdForBinding = (file: ProjectFile): string => file.id ?? randomUUID();

/** Remove the pre-store link shape and every archived copy of it. */
function withoutLinkFields(file: ProjectFile): ProjectFile {
  const rest = { ...(file as Record<string, unknown>) };
  delete rest.backend;
  delete rest.database;
  if (Array.isArray(rest.archived)) {
    rest.archived = rest.archived.map((entry) => {
      if (!isObject(entry)) return entry;
      const clean = { ...entry };
      delete clean.backend;
      delete clean.database;
      return clean;
    });
  }
  return rest as ProjectFile;
}

/** Bind the directory to the project id, with no recorded request and no link fields in the folder file. */
export function bindProject(file: ProjectFile, binding: { projectId: string }): ProjectFile {
  if (file.id && file.id !== binding.projectId) throw new Error(`${PROJECT_FILE} changed to another project while the database was bound.`);
  return { ...without(withoutLinkFields(file), 'pending'), id: binding.projectId };
}
