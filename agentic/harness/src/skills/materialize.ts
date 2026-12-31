import * as fs from 'fs';
import * as path from 'path';

import { HarnessSkill } from '../types';
import { resolveSkillPath } from './paths';

export interface MaterializeOptions {
  /**
   * `{{VAR}}` substitutions applied to every skill file, e.g.
   * `{ HARNESS_TEMPLATES_DIR: '/abs/path' }`. Host adapters supply real paths.
   */
  templateVars?: Record<string, string>;
}

/**
 * Write a resolved skill set to `<targetDir>/<skill-name>/…`, replacing any
 * previous contents so removed skills do not linger.
 */
export function materializeSkills(
  targetDir: string,
  skills: HarnessSkill[],
  options: MaterializeOptions = {}
): string[] {
  fs.rmSync(targetDir, { recursive: true, force: true });
  return writeSkills(targetDir, skills, options);
}

function writeSkills(targetDir: string, skills: readonly HarnessSkill[], options: MaterializeOptions): string[] {
  fs.mkdirSync(targetDir, { recursive: true });
  return skills.map((skill) => {
    if (/[\\/]/.test(skill.name)) throw new Error(`Invalid skill name: ${skill.name}`);
    const skillDir = resolveSkillPath(targetDir, skill.name);
    fs.mkdirSync(skillDir, { recursive: true });
    for (const file of skill.files) {
      const dest = resolveSkillPath(skillDir, file.relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, typeof file.contents === 'string'
        ? substitute(file.contents, options.templateVars)
        : file.contents);
    }
    return skillDir;
  });
}

export async function materializeSkillsAtomically(
  targetDir: string,
  skills: readonly HarnessSkill[],
  options: MaterializeOptions = {}
): Promise<void> {
  const target = path.resolve(targetDir);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const work = fs.mkdtempSync(`${target}.stage-`);
  const staged = path.join(work, 'new');
  const previous = path.join(work, 'old');
  let restoreFailed = false;
  try {
    writeSkills(staged, skills, options);
    const exists = fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined;
    if (exists) fs.renameSync(target, previous);
    try {
      fs.renameSync(staged, target);
    } catch (error) {
      if (exists) {
        try {
          fs.renameSync(previous, target);
        } catch (restoreError) {
          restoreFailed = true;
          throw new AggregateError([error, restoreError], `Previous skills retained at ${previous}`);
        }
      }
      throw error;
    }
  } finally {
    if (!restoreFailed) fs.rmSync(work, { recursive: true, force: true });
  }
}

export function remapMaterializedSkills<T extends HarnessSkill>(
  targetDir: string, skills: readonly T[]
): Array<T & { baseDir: string; filePath: string }> {
  return skills.map((skill) => {
    const baseDir = resolveSkillPath(targetDir, skill.name);
    return { ...skill, baseDir, filePath: path.join(baseDir, 'SKILL.md') };
  });
}

function substitute(contents: string, vars?: Record<string, string>): string {
  if (!vars) return contents;
  return contents.replace(/\{\{([A-Z0-9_]+)\}\}/g, (whole, key: string) =>
    Object.hasOwn(vars, key) ? vars[key] : whole
  );
}
