import * as fs from 'fs';
import * as path from 'path';
import { stringify } from 'yaml';

import { MAX_ARGUMENT_HINT_LENGTH, MAX_SKILL_DESCRIPTION_LENGTH, validateSkillName } from './frontmatter';
import { isPathInside } from './paths';

export type SaveLocalSkillInput = {
  name: string;
  description: string;
  body: string;
  previousName?: string;
  argumentHint?: string;
  disableModelInvocation?: boolean;
};

export function serializeSkillMarkdown({
  name, description, body, argumentHint, disableModelInvocation
}: SaveLocalSkillInput): string {
  const hint = argumentHint?.trim().slice(0, MAX_ARGUMENT_HINT_LENGTH);
  return `---\n${stringify({
    name,
    description: description.replace(/\s+/g, ' ').trim(),
    ...(hint ? { 'argument-hint': hint } : {}),
    ...(disableModelInvocation ? { 'disable-model-invocation': true } : {})
  })}---\n\n${body.trim()}\n`;
}

function localFolder(root: string, name: string): string {
  const [error] = validateSkillName(name);
  if (error) throw new Error(error);
  const target = path.join(root, name);
  const entry = fs.lstatSync(target, { throwIfNoEntry: false });
  if (entry && (!entry.isDirectory() || !isPathInside(root, fs.realpathSync(target)))) {
    throw new Error(`Local skill "${name}" is not a directory inside the overlay`);
  }
  return target;
}

export function saveLocalOverlaySkill(overlayDir: string, input: SaveLocalSkillInput): string {
  const name = input.name.trim();
  const normalized = { ...input, name, description: input.description.replace(/\s+/g, ' ').trim() };
  if (!normalized.description || normalized.description.length > MAX_SKILL_DESCRIPTION_LENGTH) {
    throw new Error(`Description must be 1 to ${MAX_SKILL_DESCRIPTION_LENGTH} characters.`);
  }
  if (!input.body.trim()) throw new Error('Instructions body is required.');
  fs.mkdirSync(overlayDir, { recursive: true });
  const root = fs.realpathSync(overlayDir);
  const folder = localFolder(root, name);
  const oldName = input.previousName?.trim();
  const previous = oldName && oldName !== name ? localFolder(root, oldName) : undefined;
  const exists = fs.existsSync(folder);
  if (previous && exists) throw new Error(`A local skill named "${name}" already exists.`);
  const moved = previous !== undefined && fs.existsSync(previous);
  if (moved) fs.renameSync(previous!, folder);
  else if (!exists) fs.mkdirSync(folder);
  const filePath = path.join(folder, 'SKILL.md');
  let staging: string | undefined;
  try {
    staging = fs.mkdtempSync(path.join(folder, '.skill-'));
    const file = path.join(staging, 'SKILL.md');
    fs.writeFileSync(file, serializeSkillMarkdown(normalized));
    fs.renameSync(file, filePath);
  } catch (error) {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
    if (moved) fs.renameSync(folder, previous!);
    else if (!exists) fs.rmdirSync(folder);
    throw error;
  }
  fs.rmdirSync(staging);
  return filePath;
}

export function deleteLocalOverlaySkill(overlayDir: string, name: string): void {
  const folder = localFolder(fs.realpathSync(overlayDir), name.trim());
  fs.rmSync(folder, { recursive: true });
}
