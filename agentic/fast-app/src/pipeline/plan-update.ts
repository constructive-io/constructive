import { planDelta } from '../app-spec/delta';
import type { AppSpecDelta, DeltaCall, DeltaPlan, DestructiveChange, KeptRemoval } from '../app-spec/delta-types';
import { entityTableColumns, liveColumns, type LiveModel, namedTables, skewOf } from '../app-spec/live-model';
import type { RenderedView } from '../app-spec/live-spec';
import type { ScopeInfo } from '../app-spec/scope-tree';
import { specModel } from '../app-spec/spec-model';
import type { AppSpec } from '../app-spec/types';
import { CURATED_BLUEPRINTS } from '../blueprints/curated';
import { normalizeKey } from '../meta/live-meta-index';

/** Plan against the current database, including the parts the rendered spec cannot represent. */
export function planAppUpdate(
  spec: AppSpec,
  view: RenderedView,
  live: LiveModel,
  scopes?: readonly ScopeInfo[]
): DeltaPlan {
  return planDelta(view.spec, spec, {
    live: liveColumns(live),
    skew: skewOf(live),
    protect: view.protect,
    entityTables: entityTableColumns(live),
    scopes
  });
}

export type ResolvedAppPlan = {
  spec: AppSpec;
  calls: DeltaCall[];
  approved: DestructiveChange[];
  kept: KeptRemoval[];
  left: DestructiveChange[];
  sampleRows: boolean;
};

/** Select destructive calls explicitly, preserving anything the caller did not approve. */
export function resolveAppPlan(
  spec: AppSpec,
  delta: AppSpecDelta,
  approvedIds: readonly string[] = [],
  { live, sampleRows = true }: { live?: LiveModel; sampleRows?: boolean } = {}
): ResolvedAppPlan {
  const ids = new Set(approvedIds);
  const approved = delta.destructive.filter(({ id }) => ids.has(id));
  const selected = new Set(approved.map(({ id }) => id));
  for (const change of approved) {
    const missing = change.requires?.filter((id) => !selected.has(id));
    if (missing?.length) {
      throw new Error(`Approve ${missing.join(', ')} together with ${change.id}.`);
    }
  }
  const declined = delta.destructive.filter(({ id }) => !selected.has(id));
  const kept = declined.flatMap(({ kept }) => kept ? [kept] : []);
  const resolved = sampleRows ? spec : { ...spec };
  if (!sampleRows) delete resolved.seed;
  return {
    spec: restoreRemovals(resolved, kept, live),
    calls: [
      ...delta.calls,
      ...approved.map(({ call }) => call),
      ...declined.flatMap(({ fallback }) => fallback ? [fallback] : [])
    ],
    approved,
    kept,
    left: declined.filter(({ kept }) => !kept),
    sampleRows
  };
}

function restoreRemovals(spec: AppSpec, kept: readonly KeptRemoval[], live?: LiveModel): AppSpec {
  if (!kept.length) return spec;
  const restored = structuredClone(spec);
  const backend = restored.backend;
  const resources = ((restored.ui ??= {}).resources ??= {});
  const uiFor = (table: string) => {
    const alias = Object.keys(resources).find((key) => normalizeKey(key) === normalizeKey(table));
    return (resources[alias ?? table] ??= {});
  };
  const hidden = new Set<string>();
  for (const removal of structuredClone(kept)) {
    if ('entity' in removal) {
      const { entity } = removal;
      const entities = backend.kind === 'custom' ? backend.entities : ((backend.extend ??= {}).entities ??= []);
      entities.push(entity);
      uiFor(entity.name).hidden = true;
      hidden.add(entity.name);
      continue;
    }
    const { table, field, hide } = removal;
    const entities = backend.kind === 'custom' ? backend.entities : backend.extend?.entities;
    const entity = entities?.find(({ name }) => name === table);
    if (entity) entity.fields.push(field);
    else if (backend.kind === 'blueprint') {
      const fields = ((backend.extend ??= {}).fields ??= {});
      (fields[table] ??= []).push(field);
    }
    if (hide) {
      const ui = (uiFor(table).fields ??= {});
      const key = Object.keys(ui).find((name) => normalizeKey(name) === normalizeKey(field.name)) ?? field.name;
      ui[key] = { ...ui[key], hidden: true };
    }
  }
  if (hidden.size && restored.ui?.nav) {
    const aliases = new Map(live ? namedTables(live).map((table) => [table.name, table.metaName]) : []);
    const tables = specModel(restored, CURATED_BLUEPRINTS, live && entityTableColumns(live)).tables;
    restored.ui.nav = restored.ui.nav.filter((entry) => {
      if (tables.has(entry)) return !hidden.has(entry);
      const key = normalizeKey(entry);
      const name = [...tables.keys()].find((table) =>
        normalizeKey(table) === key || normalizeKey(aliases.get(table) ?? '') === key
      );
      return !name || !hidden.has(name);
    });
    if (!restored.ui.nav.length) delete restored.ui.nav;
  }
  return restored;
}
