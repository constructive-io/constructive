import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isInsideGitDir, isInsideRoot, WorkspacePathError } from './workspace-ops.js';

export const defaultWorkspaceRoot = () => path.join(os.homedir(), 'constructive-workspaces');

/** Creates the folders if needed and returns their real paths, with the letter case that is on disk. */
export function prepareRoots(dirs: string[] = [defaultWorkspaceRoot()]): string[] {
  return dirs.map((dir) => {
    fs.mkdirSync(dir, { recursive: true });
    return fs.realpathSync.native(dir);
  });
}

/** True when a workspace in `root` could reach `secretDir`, or the other way round. */
export function overlaps(root: string, secretDir: string): boolean {
  return isInsideRoot(root, secretDir) || isInsideRoot(secretDir, root);
}

/**
 * What keeps git from taking a repository above a root, say the home folder, for that
 * of a folder in it. A root inside another one belongs to whatever git finds there.
 */
export function gitCeiling(roots: readonly string[]): { GIT_CEILING_DIRECTORIES: string } {
  const outer = roots.filter((root) => !roots.some((r) => r !== root && isInsideRoot(r, root)));
  return { GIT_CEILING_DIRECTORIES: outer.map((r) => path.dirname(r)).join(path.delimiter) };
}

/**
 * The real path of `dir`, which must be a root or lie below one, and not inside
 * a `.git`. A relative path starts at the first root.
 */
export function resolveInRoots(roots: readonly string[], dir: string): string {
  const asked = path.resolve(roots[0], dir);
  let real: string;
  try {
    real = fs.realpathSync.native(asked);
  } catch {
    throw Object.assign(new Error(`directory does not exist: ${asked}`), { status: 400 });
  }
  const root = roots.map(realRoot).find((r) => r !== undefined && isInsideRoot(r, real));
  if (!root) {
    throw new WorkspacePathError(
      `'${asked}' is outside the folders this machine allows. Its owner can allow a folder there: constructive-host add-root <dir>`,
    );
  }
  if (isInsideGitDir(path.relative(root, real))) {
    throw new WorkspacePathError(`'${asked}' belongs to git and cannot be a workspace`);
  }
  return real;
}

function realRoot(root: string): string | undefined {
  try {
    return fs.realpathSync.native(root);
  } catch {
    return undefined;
  }
}
