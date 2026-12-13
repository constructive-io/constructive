import { snakeName } from '../app-spec/names';
import { loadAppSpecSchemaWithSource, type LoadAppSpecSchemaOptions } from '../app-spec/schema-loader';
import {
  accessOf,
  accessPlan,
  belongsToRelation,
  type BlueprintRelation,
  type BlueprintTable,
  entityTable,
  keyIsRequired,
  linkTable
} from '../app-spec/translate';
import type { AppSpec, SpecEntity, SpecLink } from '../app-spec/types';
import {
  type AppSpecError,
  formatAppSpecErrors,
  validateAppSpec,
  type ValidateOptions
} from '../app-spec/validate';
import { CURATED_BLUEPRINTS, curatedTables } from '../blueprints/curated';

export type PlanAppResult =
  | {
      ok: true;
      spec: AppSpec;
      schemaSource: 'project' | 'snapshot' | 'template' | 'bundled';
      warnings: string[];
      blueprintDefinition: {
        name: string;
        display_name: string;
        description?: string;
        tables: unknown[];
        relations: unknown[];
        storage?: unknown[];
        entity_types?: unknown[];
      };
      summary: {
        name: string;
        tagline?: string;
        backendKind: 'blueprint' | 'custom';
        blueprintSlug?: string;
        tables: string[];
        relationsCount: number;
        seedRows: number;
      };
    }
  | {
      ok: false;
      schemaSource: 'project' | 'snapshot' | 'template' | 'bundled';
      errors: AppSpecError[];
      formattedErrors: string;
    };

function buildEntitiesAndLinks(
  entities: readonly SpecEntity[],
  links: readonly SpecLink[] | undefined,
  warnings: string[]
): { tables: BlueprintTable[]; relations: BlueprintRelation[] } {
  const tables: BlueprintTable[] = [];
  const relations: BlueprintRelation[] = [];
  const byName = new Map<string, SpecEntity>();

  for (const entity of entities) {
    byName.set(entity.name, entity);
    const plan = accessPlan(accessOf(entity), null, true);
    tables.push(entityTable(entity, warnings, plan));
    for (const ref of entity.belongsTo ?? []) {
      relations.push(belongsToRelation(entity.name, ref, keyIsRequired(entity, ref)));
    }
  }

  for (const link of links ?? []) {
    const built = linkTable(link, (table) => accessOf(byName.get(table)));
    tables.push(built.table);
    relations.push(...built.relations);
  }

  return { tables, relations };
}

export async function planAppSpec(
  cwd: string,
  rawSpec: unknown,
  options: {
    schema?: LoadAppSpecSchemaOptions;
    validate?: ValidateOptions;
  } = {}
): Promise<PlanAppResult> {
  const loaded = await loadAppSpecSchemaWithSource(cwd, options.schema);
  const checked = validateAppSpec(rawSpec, loaded.schema, options.validate);
  if ('errors' in checked) {
    return {
      ok: false,
      schemaSource: loaded.source,
      errors: checked.errors,
      formattedErrors: formatAppSpecErrors(checked.errors)
    };
  }

  const spec = checked.spec;
  const warnings: string[] = [];
  const seedRows = Object.values(spec.seed ?? {}).reduce(
    (sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0),
    0
  );

  if (spec.backend.kind === 'blueprint') {
    const bp = CURATED_BLUEPRINTS[spec.backend.slug];
    if (!bp) {
      const errors: AppSpecError[] = [
        { path: 'backend.slug', message: `Unknown curated blueprint "${spec.backend.slug}".` }
      ];
      return {
        ok: false,
        schemaSource: loaded.source,
        errors,
        formattedErrors: formatAppSpecErrors(errors)
      };
    }
    const baseTables = [...curatedTables(bp).keys()];
    const extended = spec.backend.extend
      ? buildEntitiesAndLinks(
          spec.backend.extend.entities ?? [],
          spec.backend.extend.links,
          warnings
        )
      : { tables: [], relations: [] };

    const allTables = [...(bp.tables ?? []), ...extended.tables];
    const allRelations = [...(bp.relations ?? []), ...extended.relations];
    const extraTableNames = (spec.backend.extend?.entities ?? []).map((e) => e.name);

    return {
      ok: true,
      spec,
      schemaSource: loaded.source,
      warnings,
      blueprintDefinition: {
        name: bp.name,
        display_name: bp.display_name,
        ...(bp.description ? { description: bp.description } : {}),
        tables: allTables,
        relations: allRelations,
        ...(bp.storage ? { storage: bp.storage } : {}),
        ...(bp.entity_types ? { entity_types: bp.entity_types } : {})
      },
      summary: {
        name: spec.name,
        ...(spec.tagline ? { tagline: spec.tagline } : {}),
        backendKind: 'blueprint',
        blueprintSlug: spec.backend.slug,
        tables: [...baseTables, ...extraTableNames],
        relationsCount: allRelations.length,
        seedRows
      }
    };
  }

  const built = buildEntitiesAndLinks(spec.backend.entities, spec.backend.links, warnings);
  const slug = snakeName(spec.name) || 'app';
  return {
    ok: true,
    spec,
    schemaSource: loaded.source,
    warnings,
    blueprintDefinition: {
      name: slug,
      display_name: spec.name,
      ...(spec.tagline ? { description: spec.tagline } : {}),
      tables: built.tables,
      relations: built.relations
    },
    summary: {
      name: spec.name,
      ...(spec.tagline ? { tagline: spec.tagline } : {}),
      backendKind: 'custom',
      tables: spec.backend.entities.map((e) => e.name),
      relationsCount: built.relations.length,
      seedRows
    }
  };
}
