// Symlink-jailed workspace filesystem operations + safe shell-free git ops.
//
// Security invariant: every relative path is resolved against the workspace's
// realpath and rejected if it traverses outside the workspace root (including
// through symlinks!). Every git invocation uses `execFile` with fixed argv so
// filenames or commit messages can never inject shell commands. Of the programs a
// repository's config can name it runs only filters and, to sign a commit, gpg.

import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import type { FsDirEntry, FsReadResult, GitStatusEntry, GitStatusResult } from './types.js';

const execFileAsync = promisify(execFile);

const DEFAULT_MAX_READ_BYTES = 1024 * 1024; // 1 MiB
const HARD_MAX_READ_BYTES = 4 * 1024 * 1024;
const MAX_LIST_ENTRIES = 1000;
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', '.turbo']);

export class WorkspacePathError extends Error {
  readonly status = 403;
  constructor(message: string) {
    super(message);
    this.name = 'WorkspacePathError';
  }
}

export function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** True for `.git` and everything in it, where a file can name a program that git runs. */
export function isInsideGitDir(rel: string): boolean {
  return rel.split(/[\\/]/).some((part) => part.toLowerCase() === '.git');
}

/** Resolve `relPath` safely inside `workspaceRoot`, blocking traversal and symlink escapes. */
export async function resolveJailedPath(
  workspaceRoot: string,
  relPath = '',
  opts?: { allowMissingLeaf?: boolean },
): Promise<{ rootReal: string; target: string; rel: string }> {
  const cleanRel = relPath.replace(/^\/+/, '');
  if (/[\0\r\n]/.test(cleanRel)) {
    throw new WorkspacePathError('path contains illegal control characters');
  }
  const rootReal = await fs.realpath(workspaceRoot);
  const candidate = path.resolve(rootReal, cleanRel);
  if (!isInsideRoot(rootReal, candidate)) {
    throw new WorkspacePathError(`path '${relPath}' escapes workspace root`);
  }

  try {
    const targetReal = await fs.realpath(candidate);
    if (!isInsideRoot(rootReal, targetReal)) {
      throw new WorkspacePathError(`symlink '${relPath}' escapes workspace root`);
    }
    return {
      rootReal,
      target: targetReal,
      rel: path.relative(rootReal, targetReal).split(path.sep).join('/'),
    };
  } catch (err) {
    if (err instanceof WorkspacePathError) throw err;
    if (opts?.allowMissingLeaf && (err as NodeJS.ErrnoException).code === 'ENOENT') {
      const parentReal = await fs.realpath(path.dirname(candidate));
      if (!isInsideRoot(rootReal, parentReal)) {
        throw new WorkspacePathError(`parent of '${relPath}' escapes workspace root`);
      }
      const target = path.join(parentReal, path.basename(candidate));
      return {
        rootReal,
        target,
        rel: path.relative(rootReal, target).split(path.sep).join('/'),
      };
    }
    throw err;
  }
}

export async function workspaceListDir(
  workspaceRoot: string,
  relPath = '',
): Promise<FsDirEntry[]> {
  const { rootReal, target } = await resolveJailedPath(workspaceRoot, relPath);
  const dirents = await fs.readdir(target, { withFileTypes: true });
  const entries: FsDirEntry[] = [];
  for (const d of dirents) {
    if (entries.length >= MAX_LIST_ENTRIES) break;
    if (d.name === '.git') continue;
    const full = path.join(target, d.name);
    const rel = path.relative(rootReal, full).split(path.sep).join('/');
    let kind: FsDirEntry['kind'] = d.isDirectory() ? 'dir' : d.isSymbolicLink() ? 'symlink' : 'file';
    let size: number | undefined;
    try {
      const st = await fs.lstat(full);
      if (st.isFile()) size = st.size;
      if (st.isSymbolicLink()) kind = 'symlink';
    } catch {
      // Ignore transient disappeared entry
    }
    entries.push({ name: d.name, relPath: rel, kind, ...(size !== undefined ? { size } : {}) });
  }
  entries.sort((a, b) => {
    if (a.kind === 'dir' && b.kind !== 'dir') return -1;
    if (a.kind !== 'dir' && b.kind === 'dir') return 1;
    return a.name.localeCompare(b.name);
  });
  return entries;
}

export async function workspaceReadFile(
  workspaceRoot: string,
  relPath: string,
  maxBytes = DEFAULT_MAX_READ_BYTES,
): Promise<FsReadResult> {
  const { target, rel } = await resolveJailedPath(workspaceRoot, relPath);
  const cap = Math.min(Math.max(1024, maxBytes), HARD_MAX_READ_BYTES);
  const st = await fs.stat(target);
  if (!st.isFile()) {
    throw new WorkspacePathError(`'${relPath}' is not a regular file`);
  }
  const fh = await fs.open(target, 'r');
  try {
    const readLen = Math.min(st.size, cap);
    const buf = Buffer.alloc(readLen);
    if (readLen > 0) {
      await fh.read(buf, 0, readLen, 0);
    }
    const probeLen = Math.min(buf.length, 8192);
    let binary = false;
    for (let i = 0; i < probeLen; i++) {
      if (buf[i] === 0) {
        binary = true;
        break;
      }
    }
    return {
      relPath: rel,
      binary,
      truncated: st.size > cap,
      size: st.size,
      content: binary ? '' : buf.toString('utf8'),
    };
  } finally {
    await fh.close();
  }
}

export async function workspaceWriteFile(
  workspaceRoot: string,
  relPath: string,
  content: string,
): Promise<{ ok: boolean }> {
  const { target, rel } = await resolveJailedPath(workspaceRoot, relPath, {
    allowMissingLeaf: true,
  });
  if (isInsideGitDir(rel)) {
    throw new WorkspacePathError(`'${relPath}' belongs to git and cannot be written here`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    // The path is resolved, so a link still at its end is one that points at nothing yet.
    const { O_WRONLY, O_CREAT, O_TRUNC, O_NOFOLLOW } = constants;
    await fs.writeFile(target, content, {
      encoding: 'utf8',
      flag: O_WRONLY | O_CREAT | O_TRUNC | (O_NOFOLLOW ?? 0),
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ELOOP') throw err;
    throw new WorkspacePathError(`'${relPath}' is a link to a file that does not exist`);
  }
  return { ok: true };
}

export async function workspaceSearchFiles(
  workspaceRoot: string,
  query: string,
  limit = 50,
): Promise<string[]> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const needle = query.trim().toLowerCase();
  const cap = Math.min(Math.max(1, limit), 200);
  const results: string[] = [];

  async function walk(dir: string, depth: number): Promise<void> {
    if (results.length >= cap || depth > 12) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of entries) {
      if (results.length >= cap) return;
      if (IGNORED_DIRS.has(d.name)) continue;
      const full = path.join(dir, d.name);
      const rel = path.relative(rootReal, full).split(path.sep).join('/');
      if (d.isDirectory()) {
        await walk(full, depth + 1);
      } else if (d.isFile()) {
        if (!needle || rel.toLowerCase().includes(needle)) {
          results.push(rel);
        }
      }
    }
  }

  await walk(rootReal, 0);
  return results;
}

// Without these, a plain `git status` can run a program: a hook, an fsmonitor, or
// one named by a folder that only looks like a bare repository.
const NO_REPO_PROGRAMS = [
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.fsmonitor=false',
  '-c', 'safe.bareRepository=explicit',
];

export async function runGit(
  cwd: string,
  args: string[],
  opts: { env?: Record<string, string>; signal?: AbortSignal; timeout?: number } = {},
): Promise<string> {
  try {
    // A path is a name here, never a pattern.
    const fixed = [...NO_REPO_PROGRAMS, '--literal-pathspecs'];
    const { stdout } = await execFileAsync('git', [...fixed, ...args], {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      ...opts,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...opts.env },
    });
    return stdout;
  } catch (err) {
    const { code, stdout, stderr } = err as { code?: unknown; stdout?: string; stderr?: string };
    // That there is nothing to commit, it says on stdout.
    const said = stderr?.trim() || (typeof code === 'number' && stdout?.trim());
    throw said ? new Error(said, { cause: err }) : err;
  }
}

/** Whether this machine has a git that runs. */
export async function gitWorks(): Promise<boolean> {
  try {
    await runGit(process.cwd(), ['--version']);
    return true;
  } catch {
    return false;
  }
}

export async function workspaceGitStatus(
  workspaceRoot: string,
  env?: Record<string, string>,
): Promise<GitStatusResult> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  try {
    const out = await runGit(rootReal, ['status', '--porcelain=v1', '-b', '-z'], { env });
    const fields = out.split('\0').filter(Boolean).values();
    let branch = 'HEAD';
    let ahead = 0;
    let behind = 0;
    const entries: GitStatusEntry[] = [];
    for (const line of fields) {
      if (line.startsWith('## ')) {
        const header = line.slice(3);
        const branchPart = header.split('...')[0].replace(/^No commits yet on /, '').trim();
        if (branchPart) branch = branchPart;
        const aheadMatch = /ahead (\d+)/.exec(header);
        const behindMatch = /behind (\d+)/.exec(header);
        if (aheadMatch) ahead = Number(aheadMatch[1]);
        if (behindMatch) behind = Number(behindMatch[1]);
        continue;
      }
      if (line.length >= 4) {
        entries.push({
          index: line[0],
          workingTree: line[1],
          path: line.slice(3),
        });
        // The old name of a moved file follows as a field of its own.
        if (/^.?[RC]/.test(line)) fields.next();
      }
    }
    return { branch, ahead, behind, entries, dirty: entries.length > 0 };
  } catch {
    return { branch: '', ahead: 0, behind: 0, entries: [], dirty: false };
  }
}

export async function workspaceGitDiff(
  workspaceRoot: string,
  relPath?: string,
  staged = false,
  env?: Record<string, string>,
): Promise<{ diff: string }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const args = ['diff', '--no-ext-diff', '--no-textconv'];
  if (staged) args.push('--cached');
  if (relPath) {
    const safe = await resolveJailedPath(workspaceRoot, relPath, { allowMissingLeaf: true });
    args.push('--', safe.rel);
  }
  const diff = await runGit(rootReal, args, { env });
  return { diff };
}

export async function workspaceGitStage(
  workspaceRoot: string,
  paths: string[],
  env?: Record<string, string>,
): Promise<{ ok: boolean }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const safePaths: string[] = [];
  for (const p of paths) {
    const safe = await resolveJailedPath(workspaceRoot, p, { allowMissingLeaf: true });
    safePaths.push(safe.rel);
  }
  if (safePaths.length > 0) {
    await runGit(rootReal, ['add', '--', ...safePaths], { env });
  }
  return { ok: true };
}

export async function workspaceGitUnstage(
  workspaceRoot: string,
  paths: string[],
  env?: Record<string, string>,
): Promise<{ ok: boolean }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const safePaths: string[] = [];
  for (const p of paths) {
    const safe = await resolveJailedPath(workspaceRoot, p, { allowMissingLeaf: true });
    safePaths.push(safe.rel);
  }
  if (safePaths.length > 0) {
    await runGit(rootReal, ['reset', 'HEAD', '--', ...safePaths], { env });
  }
  return { ok: true };
}

export async function workspaceGitCommit(
  workspaceRoot: string,
  message: string,
  env?: Record<string, string>,
): Promise<{ sha: string }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  if (!message.trim()) throw new Error('commit message is required');
  await runGit(rootReal, ['commit', '-m', message], { env });
  const sha = (await runGit(rootReal, ['rev-parse', 'HEAD'], { env })).trim();
  return { sha };
}

export async function workspaceGitLog(
  workspaceRoot: string,
  limit = 20,
  env?: Record<string, string>,
): Promise<Array<{ sha: string; subject: string; author: string; date: string }>> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const cap = Math.min(Math.max(1, limit), 100);
  try {
    const out = await runGit(
      rootReal,
      ['log', '-n', String(cap), '--pretty=format:%H%x1f%s%x1f%an%x1f%aI'],
      { env },
    );
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [sha, subject, author, date] = line.split('\x1f');
        return { sha, subject, author, date };
      });
  } catch {
    return [];
  }
}
