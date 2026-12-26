import { linkKey, snakeName } from '../app-spec/names';
import { type LoadAppSpecSchemaOptions, loadAppSpecSchemaWithSource } from '../app-spec/schema-loader';
import { scopeAccessErrors, scopeColumn, scopeOfAccess } from '../app-spec/scope-access';
import { plannedScopeTree, type ScopeInfo } from '../app-spec/scope-tree';
import { type ModelTable, ownTables, type SpecModel, specModel } from '../app-spec/spec-model';
import {
  accessOf,
  accessPlan,
  APP_STORAGE,
  belongsToRelation,
  type BlueprintRelation,
  type BlueprintTable,
  entityTable,
  linkTable,
  scopeBucket,
  scopeStorageBlueprint
} from '../app-spec/translate';
import type { AppSpec } from '../app-spec/types';
import {
  type AppSpecError,
  formatAppSpecErrors,
  validateAppSpec,
  type ValidateOptions
} from '../app-spec/validate';
import { isFileType } from '../app-spec/vocabulary';
import { CURATED_BLUEPRINTS, type CuratedBlueprint, curatedDefaultBucket, curatedTables } from '../blueprints/curated';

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
  model: SpecModel,
  scopes: readonly ScopeInfo[],
  warnings: string[],
  blueprint: CuratedBlueprint | undefined
) {
  const tables: BlueprintTable[] = [];
  const relations: BlueprintRelation[] = [];
  const errors: AppSpecError[] = [];
  const entityTypes = new Map((blueprint?.entity_types ?? []).map((entry) => [entry.prefix, entry] as const));
  const columnOf = (table: ModelTable) => {
    if (!scopeOfAccess(table.access)) return null;
    const column = scopeColumn(model, table, scopes);
    if (!('problem' in column)) return column;
    errors.push({ path: `${table.path}.access`, message: column.problem });
    return undefined;
  };

  for (const table of ownTables(model)) {
    if (table.entity) {
      const column = columnOf(table);
      if (column === undefined) continue;
      const key = column?.kind === 'inherited'
        ? table.keys.get(column.via.field)
        : column?.kind === 'key' ? table.keys.get(column.field) : undefined;
      const plan = accessPlan(accessOf(table.entity), column, key?.required ?? true);
      const { scope } = plan.storage;
      if (scope !== APP_STORAGE && table.entity.fields.some((field) => isFileType(field.type))) {
        const info = scopes.find((entry) => entry.scope === scope);
        const bucket = !info?.files ? scopeBucket(scope) : blueprint && curatedDefaultBucket(blueprint, scope);
        if (!info?.files) {
          const [entry] = scopeStorageBlueprint(scope).entity_types;
          entityTypes.set(scope, { ...entityTypes.get(scope), ...entry });
        }
        if (bucket) plan.storage = { scope, bucket };
      }
      tables.push(entityTable(table.entity, warnings, plan));
      for (const { key, required } of table.keys.values()) {
        relations.push(belongsToRelation(table.name, key, required));
      }
    } else if (table.link) {
      const sides = table.link.between.map((side) => model.tables.get(side));
      const scopedSide = table.access === 'private'
        ? undefined
        : sides.find((side) => side && scopeOfAccess(side.access));
      const sideColumn = scopedSide ? columnOf(scopedSide) : null;
      if (sideColumn === undefined) continue;
      const scoped = scopedSide && sideColumn
        ? accessPlan(scopedSide.access, {
          kind: 'inherited',
          scope: sideColumn.scope,
          field: sideColumn.field,
          via: { field: linkKey(scopedSide.name), to: scopedSide.name, onDelete: 'cascade' },
          parent: scopedSide.name,
          ...(sideColumn.kind !== 'workspace' && { membershipType: sideColumn.membershipType })
        })
        : undefined;
      const built = linkTable(table.link, (side) => model.tables.get(side)?.access ?? 'shared', scoped);
      tables.push(built.table);
      relations.push(...built.relations);
    }
  }

  return { tables, relations, errors, entityTypes: [...entityTypes.values()] };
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
  const bp = spec.backend.kind === 'blueprint' ? CURATED_BLUEPRINTS[spec.backend.slug] : undefined;
  if (spec.backend.kind === 'blueprint' && !bp) {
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
  const scopes = plannedScopeTree(bp);
  const model = specModel(spec);
  const errors = scopeAccessErrors(model, scopes);
  if (errors.length > 0) {
    return { ok: false, schemaSource: loaded.source, errors, formattedErrors: formatAppSpecErrors(errors) };
  }
  const warnings: string[] = [];
  const built = buildEntitiesAndLinks(model, scopes, warnings, bp);
  if (built.errors.length > 0) {
    return { ok: false, schemaSource: loaded.source, errors: built.errors, formattedErrors: formatAppSpecErrors(built.errors) };
  }
  const seedRows = Object.values(spec.seed ?? {}).reduce(
    (sum, rows) => sum + (Array.isArray(rows) ? rows.length : 0),
    0
  );

  if (spec.backend.kind === 'blueprint') {
    const baseTables = [...curatedTables(bp).keys()];
    const allTables = [...(bp.tables ?? []), ...built.tables];
    const allRelations = [...(bp.relations ?? []), ...built.relations];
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
        ...(bp.entity_types || built.entityTypes.length > 0 ? { entity_types: built.entityTypes } : {})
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
      relations: built.relations,
      ...(built.entityTypes.length > 0 ? { entity_types: built.entityTypes } : {})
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
