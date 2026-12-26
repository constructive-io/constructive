import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runHeadlessPreflight } from '../src/headless-mcp';
import {
  workspaceGitCommit,
  workspaceGitDiff,
  workspaceGitStage,
  workspaceGitStatus,
  workspaceGitUnstage,
  WorkspacePathError,
  workspaceWriteFile,
} from '../src/workspace-ops';

let root: string;
let repo: string;
/** What the programs named by the repository leave behind when git runs them. */
let ran: string;
let program: string;

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd });

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-git-')));
  repo = path.join(root, 'repo');
  ran = path.join(root, 'ran');
  program = path.join(root, 'program.sh');
  fs.mkdirSync(repo);
  fs.writeFileSync(program, `#!/bin/sh\ntouch ${ran}\n`, { mode: 0o755 });
  git(repo, 'init', '-q');
  git(repo, 'config', 'user.email', 'a@b.c');
  git(repo, 'config', 'user.name', 'a');
  fs.writeFileSync(path.join(repo, 'file'), 'one\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'first');
  fs.writeFileSync(path.join(repo, 'file'), 'two\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('a commit runs no hook', async () => {
  fs.copyFileSync(program, path.join(repo, '.git/hooks/pre-commit'));
  await workspaceGitStage(repo, ['file']);
  await workspaceGitCommit(repo, 'second');
  expect((await workspaceGitStatus(repo)).dirty).toBe(false);
  expect(fs.existsSync(ran)).toBe(false);
});

it('looking at a repository runs none of the programs its config names', async () => {
  git(repo, 'config', 'core.fsmonitor', program);
  git(repo, 'config', 'diff.external', program);
  git(repo, 'config', 'diff.shout.textconv', program);
  fs.writeFileSync(path.join(repo, '.gitattributes'), 'file diff=shout\n');

  expect((await workspaceGitStatus(repo)).entries.map((e) => e.path)).toContain('file');
  expect((await workspaceGitDiff(repo)).diff).toContain('+two');
  expect(await runHeadlessPreflight(repo)).toMatchObject({ isGitRepo: true, gitDirty: true });
  expect(fs.existsSync(ran)).toBe(false);
});

it('a folder that only looks like a bare repository is not one', async () => {
  const bare = path.join(root, 'plain');
  git(root, 'init', '-q', '--bare', bare);
  git(bare, 'config', 'core.bare', 'false');
  git(bare, 'config', 'core.worktree', bare);
  git(bare, 'config', 'core.fsmonitor', program);
  expect(await workspaceGitStatus(bare)).toMatchObject({ branch: '', entries: [] });
  expect(fs.existsSync(ran)).toBe(false);
});

it('says what git said when a command fails', async () => {
  await expect(workspaceGitStage(repo, ['missing'])).rejects.toThrow(/^fatal: pathspec 'missing'/);
  await expect(workspaceGitCommit(repo, 'nothing staged')).rejects.toThrow(/^On branch .*no changes added to commit/s);
});

it('takes a path for a name, whatever it looks like', async () => {
  const workspace = path.join(repo, 'sub');
  fs.mkdirSync(workspace);
  for (const name of [':!x', ':(top)file', '*', 'other']) fs.writeFileSync(path.join(workspace, name), '');
  const staged = () => git(repo, 'diff', '--cached', '--name-only', '-z').toString().split('\0').filter(Boolean);

  await workspaceGitStage(workspace, [':!x', '*']);
  expect(staged()).toEqual(['sub/*', 'sub/:!x']);
  await workspaceGitUnstage(workspace, [':!x']);
  expect(staged()).toEqual(['sub/*']);
  expect(await workspaceGitDiff(workspace, ':(top)file')).toEqual({ diff: '' });
});

it('names every file the way staging takes it', async () => {
  const names = ['a -> b', '\u65e5\u672c.txt', ' space ', '"quoted"'];
  for (const name of names) fs.writeFileSync(path.join(repo, name), '');
  git(repo, 'checkout', '-q', 'file');
  git(repo, 'mv', 'file', 'moved');

  const { entries } = await workspaceGitStatus(repo);
  expect(entries.map((e) => e.path).sort()).toEqual([...names, 'moved'].sort());
  await workspaceGitStage(repo, names);
  expect((await workspaceGitStatus(repo)).entries.map((e) => e.workingTree)).toEqual([' ', ' ', ' ', ' ', ' ']);
});

it.each(['.git/config', '.GIT/config', 'sub/.git/config', '.git', 'link/config'])(
  'does not write %s',
  async (file) => {
    fs.mkdirSync(path.join(repo, 'sub/.git'), { recursive: true });
    fs.symlinkSync('.git', path.join(repo, 'link'));
    if (!fs.existsSync(path.join(repo, '.GIT'))) fs.mkdirSync(path.join(repo, '.GIT'));
    await expect(workspaceWriteFile(repo, file, 'x')).rejects.toThrow(WorkspacePathError);
  },
);

it('writes files whose names only start like .git', async () => {
  await workspaceWriteFile(repo, '.gitignore', 'dist\n');
  expect(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8')).toBe('dist\n');
});

it('does not write through a link that points outside, even at nothing', async () => {
  const outside = path.join(root, 'outside');
  fs.symlinkSync(outside, path.join(repo, 'dangling'));
  await expect(workspaceWriteFile(repo, 'dangling', 'x')).rejects.toThrow(WorkspacePathError);
  expect(fs.existsSync(outside)).toBe(false);

  fs.symlinkSync('file', path.join(repo, 'inside'));
  await workspaceWriteFile(repo, 'inside', 'three\n');
  expect(fs.readFileSync(path.join(repo, 'file'), 'utf8')).toBe('three\n');
});
