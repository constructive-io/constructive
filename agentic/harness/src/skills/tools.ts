import * as fs from 'fs';
import { z } from 'zod';

import { defineHarnessTool, strictObject,type ToolFailureCode } from '../tools/tool';
import { parseSkillFrontmatterLenient } from './frontmatter';
import { isBinaryBuffer, isPathInside, resolveSkillPath, skillResourceEntries } from './paths';
import type { LocatedSkill } from './source';

export const MAX_SKILL_RESOURCE_BYTES = 256 * 1024;

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[char]!);
}

export function formatSkillsForExternalHarness(
  skills: readonly Pick<LocatedSkill, 'name' | 'description' | 'disableModelInvocation'>[]
): string {
  const visible = skills.filter((skill) => !skill.disableModelInvocation);
  if (!visible.length) return '';
  return [
    '## Available skills', '',
    'Call `activate_skill` with the skill name when its description matches your task.',
    'Use `read_skill_resource` with the skill name and relative path for referenced files.', '',
    '<available_skills>',
    ...visible.map(({ name, description }) =>
      `  <skill><name>${escapeXml(name)}</name><description>${escapeXml(description)}</description></skill>`),
    '</available_skills>'
  ].join('\n');
}

export function listSkillResources(baseDir: string, limit = 100): string[] {
  const resources: string[] = [];
  if (!fs.existsSync(baseDir)) return resources;
  for (const { relative } of skillResourceEntries(baseDir)) {
    if (resources.length >= limit) break;
    resources.push(relative);
  }
  return resources;
}

export function activateSkill(skill: LocatedSkill): { text: string; resourceCount: number } {
  const raw = readSkillResource(skill, 'SKILL.md');
  if (!('text' in raw)) throw new Error('SKILL.md is not text');
  const parsed = parseSkillFrontmatterLenient(raw.text, { parentDirName: skill.name });
  if ('error' in parsed) throw new Error(parsed.error);
  const resources = listSkillResources(skill.baseDir);
  return {
    text: [
      `<skill_content name="${escapeXml(skill.name)}">`, parsed.data.body.trim(),
      ...(skill.compatibility ? [`Compatibility: ${skill.compatibility}`] : []),
      ...(resources.length ? [
        `Use \`read_skill_resource({ name: ${JSON.stringify(skill.name)}, path: "<relPath>" })\` to read a file.`,
        '<skill_resources>', ...resources.map((resource) => `  <file>${escapeXml(resource)}</file>`), '</skill_resources>'
      ] : []),
      '</skill_content>'
    ].join('\n'),
    resourceCount: resources.length
  };
}

export type SkillResource =
  | { binary: false; bytes: number; text: string }
  | { binary: true; bytes: number };

export function readSkillResource(skill: Pick<LocatedSkill, 'baseDir'>, relative: string): SkillResource {
  const base = fs.realpathSync(skill.baseDir);
  const target = fs.realpathSync(resolveSkillPath(base, relative));
  if (!isPathInside(base, target) || !fs.statSync(target).isFile()) {
    throw new SkillResourceError('Resource is not a regular file inside the skill directory');
  }
  const fd = fs.openSync(target, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new SkillResourceError('Resource is not a regular file');
    const limit = MAX_SKILL_RESOURCE_BYTES;
    const tooLarge = () => new SkillResourceError(`Resource exceeds the ${limit / 1024} KB read limit`);
    if (stat.size > limit) throw tooLarge();
    const buffer = Buffer.alloc(limit + 1);
    let bytes = 0;
    while (bytes <= limit) {
      const read = fs.readSync(fd, buffer, bytes, buffer.length - bytes, null);
      if (!read) break;
      bytes += read;
    }
    if (bytes > limit) throw tooLarge();
    const data = buffer.subarray(0, bytes);
    return isBinaryBuffer(data) ? { binary: true, bytes } : { binary: false, bytes, text: data.toString('utf8') };
  } finally {
    fs.closeSync(fd);
  }
}

export function createSkillTools(
  getSkills: () => readonly LocatedSkill[] | Promise<readonly LocatedSkill[]>,
  initialNames: readonly string[] = []
) {
  const name = initialNames.length
    ? z.enum(initialNames).describe('Name of the skill from the available skills catalog.')
    : z.string().trim().min(1).describe('Name of the skill from the available skills catalog.');
  const result = <T>(text: string, details: T, code?: ToolFailureCode) => ({
    content: [{ type: 'text' as const, text }], details,
    ...(code ? { failure: { code, message: text } } : {})
  });
  const activate = defineHarnessTool({
    name: 'activate_skill',
    label: 'Load skill',
    description: 'Load the full instructions and bundled resource listing for a skill.',
    parameters: strictObject('activate_skill', { name }),
    effect: 'read',
    async execute({ name: skillName }) {
      const skills = await getSkills();
      const skill = skills.find((candidate) => candidate.name === skillName);
      if (!skill) {
        const available = skills.filter((candidate) => !candidate.disableModelInvocation).map((candidate) => candidate.name);
        return result(`Unknown skill "${skillName}". Available skills: ${available.join(', ') || '(none)'}.`,
          { skillName, found: false }, 'not-found');
      }
      try {
        const { text, resourceCount } = activateSkill(skill);
        return result(text, { skillName, found: true, sourceName: skill.sourceName, resourceCount });
      } catch {
        return result(`Skill "${skillName}" could not be read safely.`, { skillName, found: false }, 'failed');
      }
    }
  });
  const read = defineHarnessTool({
    name: 'read_skill_resource',
    label: 'Read skill resource',
    description: 'Read a text reference file bundled inside a skill.',
    parameters: strictObject('read_skill_resource', {
      name, path: z.string().trim().min(1).describe('Relative path inside the skill directory.')
    }),
    effect: 'read',
    async execute({ name: skillName, path }) {
      const skill = (await getSkills()).find((candidate) => candidate.name === skillName);
      const details = { skillName, path };
      if (!skill) return result(`Unknown skill "${skillName}".`, { ...details, found: false }, 'not-found');
      try {
        const resource = readSkillResource(skill, path);
        const text = 'text' in resource
          ? resource.text
          : `Resource "${path}" is a binary asset (${resource.bytes} bytes) and cannot be displayed as text.`;
        return result(text, { ...details, found: true, binary: resource.binary, bytes: resource.bytes });
      } catch (error) {
        const message = error instanceof SkillResourceError ? error.message : `Resource "${path}" could not be read safely.`;
        return result(message, { ...details, found: false }, 'failed');
      }
    }
  });
  return { activate, read };
}

class SkillResourceError extends Error {}
