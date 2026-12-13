import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { BUNDLED_APP_SPEC_SCHEMA } from './contract/schema-data';
import { APP_SPEC_SCHEMA_FILE, TEMPLATE_SPEC_SCHEMA_FILE } from './validate';

/** Where every project's app keeps the schema, relative to the project root. */
export const APP_SPEC_SCHEMA_FILE_IN_PROJECT = `packages/app/${APP_SPEC_SCHEMA_FILE}`;

export type LoadAppSpecSchemaOptions = {
  /** Optional unpacked template/snapshot app directory to check before falling back to bundled. */
  snapshotAppDir?: string | null;
  /** Optional template repo directory (defaults to env CONSTRUCTIVE_TEMPLATE_DIR). */
  templateDir?: string | null;
  /** Environment override for testing. */
  env?: NodeJS.ProcessEnv;
};

export type LoadedAppSpecSchema = {
  schema: Record<string, unknown>;
  source: 'project' | 'snapshot' | 'template' | 'bundled';
  file?: string;
};

/**
 * Loads the AppSpec JSON Schema for a project with a deterministic fallback chain:
 *   1. `<cwd>/packages/app/.constructive/app-spec.schema.json`
 *   2. `<snapshotAppDir>/.constructive/app-spec.schema.json`
 *   3. `<CONSTRUCTIVE_TEMPLATE_DIR>/shared/gen/app-spec.schema.json`
 *   4. Bundled copy shipped inside `@agentic-kit/fast-app`
 *
 * Never fails with "No AppSpec schema" even when `pnpm` or a template checkout is unavailable.
 */
export async function loadAppSpecSchemaWithSource(
  cwd: string,
  options: LoadAppSpecSchemaOptions = {}
): Promise<LoadedAppSpecSchema> {
  const candidates: Array<{ source: 'project' | 'snapshot' | 'template'; file: string }> = [];
  const own = path.join(cwd, APP_SPEC_SCHEMA_FILE_IN_PROJECT);
  candidates.push({ source: 'project', file: own });

  if (options.snapshotAppDir) {
    candidates.push({ source: 'snapshot', file: path.join(options.snapshotAppDir, APP_SPEC_SCHEMA_FILE) });
  }

  const templateDir = options.templateDir ?? (options.env ?? process.env).CONSTRUCTIVE_TEMPLATE_DIR;
  if (templateDir) {
    candidates.push({ source: 'template', file: path.join(templateDir, TEMPLATE_SPEC_SCHEMA_FILE) });
  }

  for (const candidate of candidates) {
    if (!existsSync(candidate.file)) continue;
    try {
      const parsed = JSON.parse(await readFile(candidate.file, 'utf8')) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        return { schema: parsed, source: candidate.source, file: candidate.file };
      }
    } catch {
      // Fall through to the next candidate or bundled contract.
    }
  }

  return { schema: BUNDLED_APP_SPEC_SCHEMA, source: 'bundled' };
}

export async function loadAppSpecSchema(
  cwd: string,
  options: LoadAppSpecSchemaOptions = {}
): Promise<Record<string, unknown>> {
  const loaded = await loadAppSpecSchemaWithSource(cwd, options);
  return loaded.schema;
}

export { BUNDLED_APP_SPEC_SCHEMA };
