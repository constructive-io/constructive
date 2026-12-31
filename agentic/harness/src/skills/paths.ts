import * as fs from 'fs';
import * as path from 'path';

export const ignoredSkillEntry = (name: string): boolean =>
  name.startsWith('.') || ['node_modules', 'dist', 'build'].includes(name);

export function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

export function resolveSkillPath(root: string, relative: string): string {
  if (!relative || /^[\\/]|^[a-z]:/i.test(relative) ||
    relative.split(/[\\/]/).some((part) => !part || part === '.' || part === '..')) {
    throw new Error(`Invalid skill path: ${relative}`);
  }
  return path.join(root, ...relative.split(/[\\/]/));
}

export function isBinaryBuffer(contents: Buffer): boolean {
  return contents.includes(0) || !Buffer.from(contents.toString('utf8')).equals(contents);
}

export function* skillResourceEntries(
  baseDir: string,
  { onEscape, bundledAssets = false }: {
    onEscape?: (entry: string) => void;
    bundledAssets?: boolean;
  } = {}
): Generator<{ relative: string; physical: string }> {
  const root = fs.realpathSync(baseDir);
  function* walk(folder: string, prefix: string, seen: Set<string>, depth: number): Generator<{
    relative: string;
    physical: string;
  }> {
    if (!bundledAssets && depth > 4) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = prefix + entry.name;
      if (relative === 'SKILL.md' || entry.name === 'node_modules' || (!bundledAssets && ignoredSkillEntry(entry.name))) continue;
      const full = path.join(folder, entry.name);
      const stat = fs.statSync(full, { throwIfNoEntry: false });
      if (!stat) continue;
      const physical = fs.realpathSync(full);
      if (!isPathInside(root, physical)) {
        onEscape?.(full);
      } else if (stat.isFile()) {
        yield { relative, physical };
      } else if (stat.isDirectory() && !seen.has(physical)) {
        yield* walk(physical, `${relative}/`, new Set([...seen, physical]), depth + 1);
      }
    }
  }
  yield* walk(root, '', new Set([root]), 0);
}
