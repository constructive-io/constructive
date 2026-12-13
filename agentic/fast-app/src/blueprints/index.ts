import { CURATED_BLUEPRINTS, type CuratedBlueprint, curatedTables } from './curated';

export {
  blueprintEntries,
  type BlueprintEntry,
  CURATED_BLUEPRINTS,
  type CuratedBlueprint,
  curatedDefaultBucket,
  type CuratedTable,
  curatedTables,
  ENTITY_OWNER_FIELD,
  SET_FOR_YOU
} from './curated';
export {
  ENTITY_TYPE,
  generatedMetaTables,
  isSearchChunkTable,
  SEARCH_CHUNKS
} from './generated-tables';

export type BlueprintSummary = {
  slug: string;
  displayName: string;
  description?: string;
  tables: string[];
  entityTypes: string[];
};

export function listCuratedBlueprints(): BlueprintSummary[] {
  return Object.entries(CURATED_BLUEPRINTS).map(([slug, bp]: [string, CuratedBlueprint]) => ({
    slug,
    displayName: bp.display_name,
    ...(bp.description ? { description: bp.description } : {}),
    tables: [...curatedTables(bp).keys()],
    entityTypes: (bp.entity_types ?? []).map((et) => et.name || et.prefix)
  }));
}
