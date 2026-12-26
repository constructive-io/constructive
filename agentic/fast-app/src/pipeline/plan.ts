import { linkKey, snakeName } from '../app-spec/names';
import { loadAppSpecSchemaWithSource, type LoadAppSpecSchemaOptions } from '../app-spec/schema-loader';
import { scopeAccessErrors, scopeColumn, scopeOfAccess } from '../app-spec/scope-access';
import { plannedScopeTree, scopeFeatureErrors, type ScopeInfo } from '../app-spec/scope-tree';
import type { SpecModel } from '../app-spec/spec-model';
import {
  accessOf,
  accessPlan,
  APP_STORAGE,
  belongsToRelation,
  type BlueprintNode,
  type BlueprintRelation,
  type BlueprintTable,
  entityTable,
  keyIsRequired,
  linkTable,
  scopeBucket,
  scopeStorageBlueprint,
  type StorageTarget
} from '../app-spec/translate';
import type { AppSpec, SpecEntity, SpecLink } from '../app-spec/types';
import {
  type AppSpecError,
  formatAppSpecErrors,
  validateAppSpec,
  type ValidateOptions
} from '../app-spec/validate';
import {
  CURATED_BLUEPRINTS,
  type CuratedBlueprint,
  curatedDefaultBucket,
  curatedTables
} from '../blueprints/curated';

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

function storageForPlan(
  scopes: readonly ScopeInfo[],
  blueprint: CuratedBlueprint | undefined,
  scope: string
): StorageTarget {
  if (scope === APP_STORAGE) return { scope };
  const info = scopes.find((entry) => entry.scope === scope);
  if (!info?.files || info.ownStorage) return { scope, bucket: scopeBucket(scope) };
  const bucket = blueprint ? curatedDefaultBucket(blueprint, scope) : null;
  return bucket ? { scope, bucket } : { scope };
}

function fileRefScope(node: BlueprintNode): string | null {
  if (typeof node === 'string' || node.$type !== 'DataFileRef' || !node.data?.bucket) return null;
  const scope = (node.data.storage as { scope?: unknown } | undefined)?.scope;
  return typeof scope === 'string' ? scope : null;
}

function extraScopeStorageEntityTypes(
  spec: AppSpec,
  tables: readonly BlueprintTable[],
  scopes: readonly ScopeInfo[],
  existingEntityTypes: readonly unknown[] = []
): unknown[] {
  const needed = new Set<string>();
  for (const table of tables) {
    for (const node of table.nodes ?? []) {
      const scope = fileRefScope(node);
      if (scope) needed.add(scope);
    }
  }
  for (const { panels } of Object.values(spec.ui?.resources ?? {})) {
    if (
      panels?.show.includes('files') &&
      !scopes.find((info) => info.scope === panels.scope)?.files
    ) {
      needed.add(panels.scope);
    }
  }
  const existingPrefixes = new Set(
    existingEntityTypes
      .map((entry) =>
        entry && typeof entry === 'object' && 'prefix' in entry
          ? (entry as { prefix?: unknown }).prefix
          : undefined
      )
      .filter((prefix): prefix is string => typeof prefix === 'string')
  );
  const extras: unknown[] = [];
  for (const scope of needed) {
    if (!existingPrefixes.has(scope)) {
      extras.push(...scopeStorageBlueprint(scope).entity_types);
    }
  }
  return extras;
}

function buildEntitiesAndLinks(
  entities: readonly SpecEntity[],
  links: readonly SpecLink[] | undefined,
  model: SpecModel,
  scopes: readonly ScopeInfo[],
  blueprint: CuratedBlueprint | undefined,
  warnings: string[]
): { tables: BlueprintTable[]; relations: BlueprintRelation[] } {
  const tables: BlueprintTable[] = [];
  const relations: BlueprintRelation[] = [];
  const byName = new Map<string, SpecEntity>();

  for (const entity of entities) {
    byName.set(entity.name, entity);
    const modelTable = model.tables.get(entity.name);
    const access = modelTable?.access ?? accessOf(entity);
    const column =
      modelTable && scopeOfAccess(access) ? scopeColumn(model, modelTable, scopes) : null;
    const resolvedColumn = column && !('problem' in column) ? column : null;
    const key =
      resolvedColumn?.kind === 'inherited'
        ? modelTable?.keys.get(resolvedColumn.via.field)
        : resolvedColumn?.kind === 'key'
          ? modelTable?.keys.get(resolvedColumn.field)
          : undefined;
    const basePlan = accessPlan(access, resolvedColumn, key?.required ?? true);
    const plan = {
      ...basePlan,
      storage: storageForPlan(scopes, blueprint, basePlan.storage.scope)
    };
    tables.push(entityTable(entity, warnings, plan));
    for (const ref of entity.belongsTo ?? []) {
      relations.push(belongsToRelation(entity.name, ref, keyIsRequired(entity, ref)));
    }
  }

  for (const link of links ?? []) {
    const sides = link.between.map((side) => model.tables.get(side));
    const linkAccess = sides.some((side) => side?.access === 'private') ? 'private' : 'shared';
    const scopedSide =
      linkAccess === 'private'
        ? undefined
        : sides.find((side) => side && scopeOfAccess(side.access));
    const sideColumn = scopedSide ? scopeColumn(model, scopedSide, scopes) : null;
    const scoped =
      scopedSide && sideColumn && !('problem' in sideColumn)
        ? accessPlan(scopedSide.access, {
            kind: 'inherited',
            scope: sideColumn.scope,
            field: sideColumn.field,
            via: { field: linkKey(scopedSide.name), to: scopedSide.name, onDelete: 'cascade' },
            parent: scopedSide.name,
            ...(sideColumn.kind !== 'workspace' && { membershipType: sideColumn.membershipType })
          })
        : undefined;
    const built = linkTable(
      link,
      (table) => model.tables.get(table)?.access ?? accessOf(byName.get(table)),
      scoped
    );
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
    scopes?: readonly ScopeInfo[];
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
    const scopes = options.scopes ?? plannedScopeTree(bp);
    const scopeErrors = [
      ...scopeAccessErrors(checked.model, scopes),
      ...scopeFeatureErrors(spec, scopes)
    ];
    if (scopeErrors.length > 0) {
      return {
        ok: false,
        schemaSource: loaded.source,
        errors: scopeErrors,
        formattedErrors: formatAppSpecErrors(scopeErrors)
      };
    }
    const baseTables = [...curatedTables(bp).keys()];
    const extended = spec.backend.extend
      ? buildEntitiesAndLinks(
          spec.backend.extend.entities ?? [],
          spec.backend.extend.links,
          checked.model,
          scopes,
          bp,
          warnings
        )
      : { tables: [], relations: [] };

    const allTables = [...(bp.tables ?? []), ...extended.tables];
    const allRelations = [...(bp.relations ?? []), ...extended.relations];
    const extraTableNames = (spec.backend.extend?.entities ?? []).map((e) => e.name);
    const extraEntityTypes = extraScopeStorageEntityTypes(
      spec,
      extended.tables,
      scopes,
      bp.entity_types
    );
    const entityTypes =
      bp.entity_types || extraEntityTypes.length > 0
        ? [...(bp.entity_types ?? []), ...extraEntityTypes]
        : undefined;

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
        ...(entityTypes ? { entity_types: entityTypes } : {})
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

  const scopes = options.scopes ?? plannedScopeTree(undefined);
  const scopeErrors = [
    ...scopeAccessErrors(checked.model, scopes),
    ...scopeFeatureErrors(spec, scopes)
  ];
  if (scopeErrors.length > 0) {
    return {
      ok: false,
      schemaSource: loaded.source,
      errors: scopeErrors,
      formattedErrors: formatAppSpecErrors(scopeErrors)
    };
  }

  const built = buildEntitiesAndLinks(
    spec.backend.entities,
    spec.backend.links,
    checked.model,
    scopes,
    undefined,
    warnings
  );
  const extraEntityTypes = extraScopeStorageEntityTypes(spec, built.tables, scopes);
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
      ...(extraEntityTypes.length > 0 ? { entity_types: extraEntityTypes } : {})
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
