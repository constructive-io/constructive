import type { Result } from './failure';
import { isUuid, PROJECT_FILE, type ProjectFile, readProjectFile } from './project-file';
import type { HostProjectStore, ProjectApi, StoredProject } from './project-store';

export type ProjectBindingRead = {
  projectId: string;
  project: StoredProject;
  network: string;
  databaseId: string;
  /** The database entry of the selected network, with the endpoints it embeds. */
  api: ProjectApi;
};

const failed = (message: string, hint?: string): Result<ProjectBindingRead> => ({
  kind: 'failed',
  failure: { code: 'not-bound', message, ...(hint ? { hint } : {}) },
});

/**
 * Resolve a project file to its database on exactly one network: project id in the folder, project entry in the
 * shared store, then the apis entry of the selected network. No other network is ever used as a fallback. `dir`, the
 * folder the file was read from, is named in a failure.
 */
export function projectBindingFromFile(file: ProjectFile | null, network: string, store: HostProjectStore, dir?: string): Result<ProjectBindingRead> {
  const folder = dir ?? 'this directory';
  const projectId = file?.id;
  if (!projectId) {
    return failed(
      `No database is linked to ${folder}: it has no project id in ${PROJECT_FILE}.`,
      'A command acts on the database linked to the folder it runs in, so run it in the folder of the project, or link this folder to a database (the person approves it), then retry.',
    );
  }
  let project: StoredProject | null;
  try {
    project = store.getProject(projectId);
  } catch (err) {
    return {
      kind: 'failed',
      failure: {
        code: 'failed',
        message: `The shared project store could not be read: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
  if (!project) {
    return failed(`Project ${projectId} has no entry in the shared project store, so no database is linked to ${folder}.`, 'Bind the directory again (the person approves it).');
  }
  const api = project.apis.find((entry) => entry.network === network);
  if (!api) {
    return failed(`Project "${project.name}" (${projectId}) has no database for the "${network}" network in the shared project store.`, 'Bind the directory again on this network (the person approves it).');
  }
  if (!isUuid(api.app)) {
    return {
      kind: 'failed',
      failure: {
        code: 'missing-credentials',
        message: `The database id of project "${project.name}" (${projectId}) on the "${network}" network is not of its form, so it is neither used nor shown.`,
        hint: 'Bind the directory again (the person approves it).',
      },
    };
  }
  return { kind: 'ok', value: { projectId, project, network, databaseId: api.app, api } };
}

/** Resolve the project folder of `cwd` to its database on exactly one network. */
export async function readProjectBinding(cwd: string, network: string, store: HostProjectStore): Promise<Result<ProjectBindingRead>> {
  const file = await readProjectFile(cwd);
  if (file.kind === 'failed') return { kind: 'failed', failure: file.failure };
  return projectBindingFromFile(file.value, network, store, cwd);
}
