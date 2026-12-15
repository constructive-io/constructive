// The working directory a run gets. The directory the host was started in is
// the root it may work under — the machine runner starts it in the policy's
// `cwd` — and a requested directory is honoured only inside that root, so a
// client cannot point the agent at the rest of the filesystem by naming it.
//
// The comparison is on real paths: on macOS `/tmp` is a symlink to `/private/tmp`,
// and the runner resolves the root while the app sends the folder as typed. A
// folder that does not exist yet is resolved through its nearest existing
// parent, and a symlink inside the root that points out is still refused —
// including a dangling one, whose target may be created later.

import { lstatSync, readlinkSync, realpathSync } from 'fs';
import path from 'path';

/** How many links a dangling chain may follow before it is treated as a loop. */
const MAX_SYMLINK_DEPTH = 32;

const loopError = (target: string): Error =>
  new Error(`agent-host: too many levels of symbolic links resolving '${target}'`);

/** The link target when `target` is a symlink, else undefined. */
function linkTarget(target: string): string | undefined {
  try {
    return lstatSync(target).isSymbolicLink() ? readlinkSync(target) : undefined;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

/**
 * The real path of `target`: its resolved path when it exists, the resolved
 * target of a dangling symlink, or the nearest existing parent plus the rest
 * for a plain missing folder.
 */
function realPath(target: string, links = 0): string {
  try {
    return realpathSync(target);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ELOOP') throw loopError(target);
    if (code !== 'ENOENT') throw err;
    const parent = path.dirname(target);
    if (parent === target) throw err;
    const link = linkTarget(target);
    if (link !== undefined) {
      if (links >= MAX_SYMLINK_DEPTH) throw loopError(target);
      return realPath(path.resolve(parent, link), links + 1);
    }
    return path.join(realPath(parent, links), path.basename(target));
  }
}

export function resolveHostCwd(root: string, requested: string | undefined): string {
  const realRoot = realPath(root);
  if (requested === undefined) return realRoot;
  const resolved = realPath(path.resolve(root, requested));
  const relative = path.relative(realRoot, resolved);
  // A parent is `..` itself or a path through one; a child whose own name
  // begins with two dots (`..cache`) is still a child.
  const outside =
    relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
  if (outside) {
    throw new Error(
      `agent-host: requested cwd '${requested}' is outside the working directory '${root}'`
    );
  }
  return resolved;
}
