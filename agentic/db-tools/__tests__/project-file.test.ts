import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { PROJECT_FILE, readProjectFile, updateProjectFile } from '../src/project-file';

let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(path.join(os.tmpdir(), 'db-tools-project-file-'));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

it('keeps both changes from simultaneous first edits', async () => {
  const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  await Promise.all([
    updateProjectFile(cwd, (file) => ({ ...file, id })),
    updateProjectFile(cwd, (file) => ({ ...file, agent: 'my-agent' }))
  ]);

  await expect(readProjectFile(cwd)).resolves.toEqual({ kind: 'ok', value: { id, agent: 'my-agent' } });
  const dir = path.dirname(path.join(cwd, PROJECT_FILE));
  await expect(readdir(dir)).resolves.toEqual(['.gitignore', 'project.json']);
  await expect(readFile(path.join(dir, '.gitignore'), 'utf8')).resolves.toBe('project.json\n');
});

it('leaves the old state and releases the lock when an edit throws', async () => {
  await updateProjectFile(cwd, () => ({ agent: 'my-agent' }));
  await expect(updateProjectFile(cwd, () => {
    throw new Error('edit failed');
  })).rejects.toThrow('edit failed');

  await expect(readProjectFile(cwd)).resolves.toEqual({ kind: 'ok', value: { agent: 'my-agent' } });
  await updateProjectFile(cwd, (file) => ({ ...file, agent: 'next-agent' }));
  await expect(readProjectFile(cwd)).resolves.toEqual({ kind: 'ok', value: { agent: 'next-agent' } });
});
