import * as fs from 'fs';
import * as path from 'path';

import { HarnessSkill, SkillFile } from '../types';
import { parseSkillFrontmatterLenient } from './frontmatter';
import { ignoredSkillEntry, isBinaryBuffer, isPathInside, skillResourceEntries } from './paths';

/**
 * A resolvable layer of skills. Implementations: local directory (vendored
 * snapshot, git checkout, unpacked npm release). Network fetchers resolve a
 * release into a local directory and hand it to `DirectorySkillSource`.
 */
export interface SkillSource {
  name: string;
  load(): Promise<HarnessSkill[]>;
}

export type SkillDiagnostic = {
  kind: 'parse-error' | 'io-error' | 'validation' | 'collision';
  path: string;
  sourceName: string;
  message: string;
  name?: string;
  winnerPath?: string;
};

export interface LocatedSkill extends HarnessSkill {
  baseDir: string;
  filePath: string;
  body: string;
  raw: string;
}

export type ScanSkillsDirOptions = {
  dir: string;
  sourceName: string;
  containmentRoot?: string;
  allowExternalRoot?: (realPath: string) => boolean;
  loadAssets?: boolean;
  includeAllAssets?: boolean;
  rootsOnly?: boolean;
  recoverMissingName?: boolean;
};

export type ScannedSkillsResult = {
  skills: LocatedSkill[];
  diagnostics: SkillDiagnostic[];
  readRoots: string[];
};

export function scanSkillsDirectory({
  dir, sourceName, containmentRoot = dir, allowExternalRoot,
  loadAssets = true, includeAllAssets = false, rootsOnly = false, recoverMissingName = true
}: ScanSkillsDirOptions): ScannedSkillsResult {
  const skills: LocatedSkill[] = [];
  const diagnostics: SkillDiagnostic[] = [];
  const readRoots = new Set<string>();
  const result = () => ({ skills, diagnostics, readRoots: [...readRoots] });
  const report = (kind: SkillDiagnostic['kind'], filePath: string, message: string, name?: string) =>
    diagnostics.push({ kind, path: filePath, sourceName, message, ...(name ? { name } : {}) });
  if (!dir || !fs.existsSync(dir)) return result();
  let root: string;
  let physicalRoot: string;
  try {
    root = fs.realpathSync(containmentRoot);
    physicalRoot = fs.realpathSync(dir);
  } catch (err) {
    report('io-error', dir, err instanceof Error ? err.message : String(err));
    return result();
  }
  const visited = new Set<string>();
  if (allowExternalRoot && !allowExternalRoot(physicalRoot)) {
    report('validation', dir, 'Skill directory is not an allowed root');
    return result();
  }
  if (!isPathInside(root, physicalRoot)) {
    report('validation', dir, 'Skill directory escapes its containing root');
    return result();
  }
  readRoots.add(physicalRoot);

  function walk(current: string, boundary: string, depth: number): void {
    if (depth > 4 || visited.size >= 2000) return;
    try {
      const real = fs.realpathSync(current);
      if (!isPathInside(boundary, real)) {
        if (depth !== 1 || !allowExternalRoot?.(real)) {
          report('validation', current, 'Skill directory escapes its containing root');
          return;
        }
        boundary = real;
      }
      if (visited.has(real)) return;
      visited.add(real);
      const entries = fs.readdirSync(current, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name));
      const marker = entries.find((entry) => entry.name === 'SKILL.md');
      const filePath = path.join(current, 'SKILL.md');
      if (marker && (marker.isFile() || marker.isSymbolicLink()) && fs.existsSync(filePath)) {
        const fileReal = fs.realpathSync(filePath);
        if (!isPathInside(real, fileReal)) {
          report('validation', filePath, 'SKILL.md escapes its skill directory');
          return;
        }
        if (!fs.statSync(fileReal).isFile()) return;
        readRoots.add(real);
        if (rootsOnly) return;
        const raw = fs.readFileSync(fileReal, 'utf8');
        const parsed = parseSkillFrontmatterLenient(raw, {
          parentDirName: recoverMissingName ? path.basename(current) : undefined
        });
        if ('error' in parsed) {
          report('parse-error', filePath, parsed.error);
          return;
        }
        for (const warning of parsed.warnings) report('validation', filePath, warning, parsed.data.name);
        const files: SkillFile[] = [{ relPath: 'SKILL.md', contents: raw }];
        if (loadAssets) {
          const assets = skillResourceEntries(real, {
            includeAllAssets,
            onEscape: (file) => report('validation', file, 'Asset escapes its skill directory', parsed.data.name)
          });
          for (const { relative, physical } of assets) {
            try {
              const bytes = fs.readFileSync(physical);
              files.push({ relPath: relative, contents: isBinaryBuffer(bytes) ? bytes : bytes.toString('utf8') });
            } catch (err) {
              report('io-error', physical, err instanceof Error ? err.message : String(err), parsed.data.name);
            }
          }
        }
        skills.push({ ...parsed.data, sourceName, baseDir: current, filePath, raw, files });
        return;
      }
      for (const entry of entries) {
        if (ignoredSkillEntry(entry.name)) continue;
        const child = path.join(current, entry.name);
        if (entry.isDirectory() || (entry.isSymbolicLink() && fs.statSync(child, { throwIfNoEntry: false })?.isDirectory())) {
          walk(child, boundary, depth + 1);
        }
      }
    } catch (err) {
      report('io-error', current, err instanceof Error ? err.message : String(err));
    }
  }

  walk(dir, root, 0);
  return result();
}

/**
 * Loads skills from a directory of `<skill-name>/SKILL.md` folders — the
 * agentskills.io layout used by `constructive-skills` (`.agents/skills/`) and
 * by unpacked release tarballs.
 */
export class DirectorySkillSource implements SkillSource {
  constructor(
    public readonly name: string,
    private readonly dir: string
  ) {}

  async load(): Promise<HarnessSkill[]> {
    if (!fs.existsSync(this.dir)) {
      throw new Error(`Skill source directory not found: ${this.dir}`);
    }
    const { skills, diagnostics } = scanSkillsDirectory({
      dir: this.dir, sourceName: this.name, recoverMissingName: false, includeAllAssets: true
    });
    const failure = diagnostics.find((diagnostic) => diagnostic.kind === 'parse-error' || diagnostic.kind === 'io-error');
    if (failure) throw new Error(`Skill ${failure.path}: ${failure.message}`);
    return skills;
  }
}
