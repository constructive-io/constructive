import type { SQL } from 'pg-sql2';
import sql from 'pg-sql2';

export function spatialInputSql(
  schemaName: string,
  baseType: string,
  input: unknown,
  $where: any
): SQL {
  const json = sql.value(JSON.stringify(input));
  const geometry = sql.fragment`${sql.identifier(schemaName, 'st_geomfromgeojson')}(${json}::text)`;
  if (baseType === 'geography') {
    return sql.fragment`${geometry}::${sql.identifier(schemaName, 'geography')}`;
  }

  const srid = $where?.extensions?.pgFilterAttribute?.attribute?.extensions?.geometrySrid;
  if (srid && input && typeof input === 'object' && !Object.hasOwn(input, 'crs')) {
    return sql.fragment`${sql.identifier(schemaName, 'st_setsrid')}(${geometry}, ${sql.literal(srid)})`;
  }
  return geometry;
}

export function distanceReferenceKey(attributeName: string): string {
  return `postgis:distanceReference:${attributeName}`;
}

export interface DistanceReference {
  sql: SQL;
  explicit: boolean;
}

export function setDistanceReference($where: any, reference: DistanceReference): void {
  const attributeName = $where?.extensions?.pgFilterAttribute?.attributeName;
  if (!attributeName) return;

  const alias = $where.alias;
  let qb = $where;
  while (qb?.alias === alias && typeof qb.dangerouslyGetParent === 'function') {
    qb = qb.dangerouslyGetParent();
  }
  if (qb?.alias === alias && typeof qb.setMeta === 'function') {
    const key = distanceReferenceKey(attributeName);
    if (reference.explicit || !qb.getMetaRaw(key)?.explicit) {
      qb.setMeta(key, reference);
    }
  }
}
