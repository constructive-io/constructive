// Symlink-jailed workspace filesystem operations + safe shell-free git ops.
//
// Security invariant: every relative path is resolved against the workspace's
// realpath and rejected if it traverses outside the workspace root (including
// through symlinks!). Every git invocation uses `execFile` with fixed argv so
// filenames or commit messages can never inject shell commands.

import { execFile } from 'node:child_process';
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

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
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
  const { target } = await resolveJailedPath(workspaceRoot, relPath, { allowMissingLeaf: true });
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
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

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout;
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

export async function workspaceGitStatus(workspaceRoot: string): Promise<GitStatusResult> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  try {
    const out = await runGit(rootReal, ['status', '--porcelain=v1', '-b']);
    const lines = out.split(/\r?\n/).filter(Boolean);
    let branch = 'HEAD';
    let ahead = 0;
    let behind = 0;
    const entries: GitStatusEntry[] = [];
    for (const line of lines) {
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
          path: line.slice(3).trim(),
        });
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
): Promise<{ diff: string }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const args = ['diff'];
  if (staged) args.push('--cached');
  if (relPath) {
    const safe = await resolveJailedPath(workspaceRoot, relPath, { allowMissingLeaf: true });
    args.push('--', safe.rel);
  }
  const diff = await runGit(rootReal, args);
  return { diff };
}

export async function workspaceGitStage(
  workspaceRoot: string,
  paths: string[],
): Promise<{ ok: boolean }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const safePaths: string[] = [];
  for (const p of paths) {
    const safe = await resolveJailedPath(workspaceRoot, p, { allowMissingLeaf: true });
    safePaths.push(safe.rel);
  }
  if (safePaths.length > 0) {
    await runGit(rootReal, ['add', '--', ...safePaths]);
  }
  return { ok: true };
}

export async function workspaceGitUnstage(
  workspaceRoot: string,
  paths: string[],
): Promise<{ ok: boolean }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const safePaths: string[] = [];
  for (const p of paths) {
    const safe = await resolveJailedPath(workspaceRoot, p, { allowMissingLeaf: true });
    safePaths.push(safe.rel);
  }
  if (safePaths.length > 0) {
    await runGit(rootReal, ['reset', 'HEAD', '--', ...safePaths]);
  }
  return { ok: true };
}

export async function workspaceGitCommit(
  workspaceRoot: string,
  message: string,
): Promise<{ sha: string }> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  if (!message.trim()) throw new Error('commit message is required');
  await runGit(rootReal, ['commit', '-m', message]);
  const sha = (await runGit(rootReal, ['rev-parse', 'HEAD'])).trim();
  return { sha };
}

export async function workspaceGitLog(
  workspaceRoot: string,
  limit = 20,
): Promise<Array<{ sha: string; subject: string; author: string; date: string }>> {
  const { rootReal } = await resolveJailedPath(workspaceRoot, '');
  const cap = Math.min(Math.max(1, limit), 100);
  try {
    const out = await runGit(rootReal, [
      'log',
      `-n`,
      String(cap),
      '--pretty=format:%H%x1f%s%x1f%an%x1f%aI',
    ]);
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
