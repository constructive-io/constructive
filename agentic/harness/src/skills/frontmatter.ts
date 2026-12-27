import { isScalar, isSeq, parseDocument } from 'yaml';

export interface SkillMetadata {
  disableModelInvocation?: boolean;
  argumentHint?: string;
  compatibility?: string;
  license?: string;
  allowedTools?: string;
  metadata?: Record<string, string>;
}

export interface ParsedSkillFrontmatter extends SkillMetadata {
  name: string;
  description: string;
  /** Skill names this skill depends on (frontmatter `requires:`). */
  requires: string[];
  body: string;
}

export const MAX_SKILL_NAME_LENGTH = 64;
export const MAX_SKILL_DESCRIPTION_LENGTH = 1024;
export const MAX_ARGUMENT_HINT_LENGTH = 80;

export function validateSkillName(name: string): string[] {
  return [
    ...(name.length > MAX_SKILL_NAME_LENGTH ? [`Name exceeds ${MAX_SKILL_NAME_LENGTH} characters.`] : []),
    ...(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
      ? ['Name must use lowercase letters, digits, and single internal hyphens.']
      : [])
  ];
}

const asText = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() || undefined : undefined;

function mapping(value: unknown): Record<string, unknown> {
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('expected a YAML mapping');
  }
  return value as Record<string, unknown>;
}

function parseFields(yaml: string): Record<string, unknown> {
  const document = parseDocument(yaml, { strict: true });
  if (document.errors.length) throw document.errors[0];
  const fields = mapping(document.toJS());
  const numericIdentifier = (node: unknown): string | undefined =>
    isScalar(node) && typeof node.value === 'number' && /^\d+$/.test(node.source ?? '')
      ? node.source
      : undefined;
  const name = numericIdentifier(document.get('name', true));
  if (name !== undefined) fields.name = name;
  const requires = document.get('requires', true);
  if (isSeq(requires) && Array.isArray(fields.requires)) {
    fields.requires = fields.requires.map((value, index) => numericIdentifier(requires.items[index]) ?? value);
  }
  return fields;
}

function readFrontmatter(raw: string): {
  body: string;
  fields: Record<string, unknown>;
  repaired: boolean;
} {
  const match = /^\uFEFF?---\r?\n((?:[\s\S]*?\r?\n)?)^---(?:\r?\n|$)([\s\S]*)/m.exec(raw);
  if (!match || match.index !== 0) throw new Error('missing YAML frontmatter');
  const [, yaml, body] = match;
  try {
    return { body, fields: parseFields(yaml), repaired: false };
  } catch (error) {
    const repaired = yaml.replace(/^([\w-]+:[ \t]+)([^\r\n]+)/gm, (line, key: string, value: string) =>
      /^(?:["'|>[{])/.test(value.trim()) || !/:\s/.test(value)
        ? line
        : key + JSON.stringify(value.trim())
    );
    if (repaired === yaml) throw error;
    return { body, fields: parseFields(repaired), repaired: true };
  }
}

function skillMetadata(fields: Record<string, unknown>): SkillMetadata {
  const { compatibility, license, metadata } = fields;
  const entries = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? Object.entries(metadata).flatMap(([key, value]) => value == null ? [] : [[key, String(value)]])
    : [];
  const argumentHint = asText(fields['argument-hint'])?.slice(0, MAX_ARGUMENT_HINT_LENGTH);
  const allowedTools = asText(fields['allowed-tools']);
  return {
    disableModelInvocation: fields['disable-model-invocation'] === true,
    ...(argumentHint ? { argumentHint } : {}),
    ...(allowedTools ? { allowedTools } : {}),
    ...(asText(license) ? { license: asText(license) } : {}),
    ...(asText(compatibility) ? { compatibility: asText(compatibility) } : {}),
    ...(entries.length ? { metadata: Object.fromEntries(entries) } : {})
  };
}

export type LenientParseResult =
  | { ok: true; data: ParsedSkillFrontmatter; warnings: string[] }
  | { ok: false; error: string };

export function parseSkillFrontmatterLenient(
  raw: string,
  { parentDirName }: { parentDirName?: string } = {}
): LenientParseResult {
  try {
    const { body, fields, repaired } = readFrontmatter(raw);
    const declaredName = asText(fields.name);
    const name = declaredName ?? parentDirName;
    const description = asText(fields.description);
    if (!name) return { ok: false, error: 'frontmatter missing `name`' };
    if (!description) return { ok: false, error: 'frontmatter missing `description`' };
    const requires = Array.isArray(fields.requires)
      ? fields.requires.map(asText).filter((value): value is string => Boolean(value))
      : [];
    const data = { name, description, body, requires, ...skillMetadata(fields) };
    const warnings = validateSkillName(name);
    if (repaired) warnings.push('frontmatter contained an unquoted colon and was repaired automatically');
    if (declaredName && parentDirName && declaredName !== parentDirName) {
      warnings.push(`frontmatter name "${declaredName}" does not match folder "${parentDirName}"`);
    }
    if (description.length > MAX_SKILL_DESCRIPTION_LENGTH) {
      warnings.push(`description exceeds ${MAX_SKILL_DESCRIPTION_LENGTH} characters`);
    }
    if ((data.compatibility?.length ?? 0) > 500) warnings.push('compatibility exceeds 500 characters');
    return { ok: true, data, warnings };
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error);
    return { ok: false, error: message.split(/\r?\n/, 1)[0].replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 180) };
  }
}

export function parseFrontmatter(raw: string): ParsedSkillFrontmatter {
  const parsed = parseSkillFrontmatterLenient(raw);
  if ('error' in parsed) throw new Error(`Skill ${parsed.error}`);
  return parsed.data;
}

export function parsePromptFrontmatter(raw: string): (SkillMetadata & {
  name?: string;
  description?: string;
  body: string;
}) | null {
  try {
    const { fields, body } = readFrontmatter(raw);
    return { name: asText(fields.name), description: asText(fields.description), body, ...skillMetadata(fields) };
  } catch {
    return null;
  }
}
