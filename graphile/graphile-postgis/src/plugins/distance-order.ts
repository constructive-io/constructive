import 'graphile-build-pg';
import 'graphile-connection-filter';

import type { PgCodec, PgCodecWithAttributes, PgSelectQueryBuilder } from '@dataplan/pg';
import type { GraphileBuild } from 'graphile-build';
import type { GraphileConfig } from 'graphile-config';

import type { DistanceReference } from './spatial-input';
import { distanceReferenceKey } from './spatial-input';

type OrderBuild = Pick<GraphileBuild.Build, 'pgGISExtensionInfo' | 'behavior' | 'inflection'>;

function spatialAttributes(build: OrderBuild, codec: PgCodec | undefined) {
  if (!build.pgGISExtensionInfo || !codec?.attributes || codec.isAnonymous) return [];
  const { geometryCodec, geographyCodec, schemaName } = build.pgGISExtensionInfo;
  return Object.entries(codec.attributes).flatMap(([attributeName, attribute]) => {
    if (attribute.codec !== geometryCodec && attribute.codec !== geographyCodec) return [];
    const tableCodec = codec as PgCodecWithAttributes;
    if (!build.behavior.pgCodecAttributeMatches([tableCodec, attributeName], 'attribute:select')) return [];
    const fieldName = build.inflection.attribute({ codec: tableCodec, attributeName });
    return [{ attributeName, fieldName, schemaName }];
  });
}

function distanceOrders(build: OrderBuild, codec: PgCodec | undefined) {
  return spatialAttributes(build, codec).flatMap((attribute) =>
    (['ASC', 'DESC'] as const).map((direction) => ({
      ...attribute,
      direction,
      name: build.inflection.constantCase(`${attribute.fieldName}_distance_${direction.toLowerCase()}`),
    }))
  );
}

function hasReference(filter: unknown, fieldName: string): boolean {
  if (Array.isArray(filter)) return filter.some((item) => hasReference(item, fieldName));
  if (!filter || typeof filter !== 'object') return false;
  const fields = filter as Record<string, any>;
  const field = fields[fieldName];
  return field?.near != null || field?.withinDistance?.point != null ||
    ['and', 'or', 'not'].some((key) => hasReference(fields[key], fieldName));
}

export const PostgisDistanceOrderPlugin: GraphileConfig.Plugin = {
  name: 'PostgisDistanceOrderPlugin',
  version: '1.0.0',
  description: 'Adds indexable PostGIS distance ordering to geometry and geography columns.',
  after: ['PostgisExtensionDetectionPlugin', 'ConnectionFilterArgPlugin', 'UnifiedSearchPlugin', 'PgOrderAllAttributesPlugin'],
  schema: {
    hooks: {
      GraphQLEnumType_values(values, build, { scope }) {
        if (!scope.isPgRowSortEnum) return values;
        const { sql, EXPORTABLE, graphql: { GraphQLError }, dataplanPg: { TYPES } } = build;
        const filterArgName = build.options.connectionFilterArgumentName ?? 'where';
        for (const order of distanceOrders(build, scope.pgCodec)) {
          const { name, attributeName, fieldName, direction, schemaName } = order;
          if (Object.hasOwn(values, name)) continue;
          const referenceKey = distanceReferenceKey(attributeName);
          const column = sql.identifier(attributeName);
          const schema = sql.identifier(schemaName);
          const message = `Cannot order by ${name}: add ${filterArgName}.${fieldName}.near or ${filterArgName}.${fieldName}.withinDistance.`;
          const apply = EXPORTABLE(
            (sql, column, schema, referenceKey, direction, codec, GraphQLError, message) =>
              (qb: PgSelectQueryBuilder) => {
                const reference = qb.getMetaRaw(referenceKey) as DistanceReference | undefined;
                if (!reference) throw new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
                qb.orderBy({
                  fragment: sql`${qb.alias}.${column} OPERATOR(${schema}.<->) ${reference.sql}`,
                  codec,
                  direction,
                });
              },
            [sql, column, schema, referenceKey, direction, TYPES.float, GraphQLError, message]
          );
          values = build.extend(values, {
            [name]: {
              description: `Order by distance from the reference geometry supplied for ${fieldName}.`,
              extensions: { grafast: { apply }, postgisDistanceField: fieldName },
            },
          }, 'Adding PostGIS distance order');
        }
        return values;
      },

      GraphQLObjectType_fields_field(field, build, { scope }) {
        const { isPgFieldConnection, isPgFieldSimpleCollection, pgFieldResource } = scope;
        if ((!isPgFieldConnection && !isPgFieldSimpleCollection) || !field.plan) return field;
        if (distanceOrders(build, pgFieldResource?.codec).length === 0) return field;
        const { plan } = field;
        const { graphql: { GraphQLError, getNamedType, isEnumType }, grafast: { constant, lambda } } = build;
        const filterArgName = build.options.connectionFilterArgumentName ?? 'where';
        return {
          ...field,
          plan($parent, fieldArgs, info) {
            const $result = plan($parent, fieldArgs, info);
            const args = info?.field?.args ?? [];
            const orderType = getNamedType(args.find(({ name }) => name === 'orderBy')?.type);
            if (!isEnumType(orderType) || !$result) return $result;
            const $select = isPgFieldConnection ? ($result as any).getSubplan() : $result;
            const $filter = args.some(({ name }) => name === filterArgName)
              ? fieldArgs.getRaw(filterArgName)
              : constant(null);
            $select.apply(lambda(
              [fieldArgs.getRaw('orderBy'), $filter],
              ([orderBy, filter]: readonly [unknown, unknown]): undefined => {
                for (const value of Array.isArray(orderBy) ? orderBy : [orderBy]) {
                  const fieldName = orderType.getValue(String(value))?.extensions.postgisDistanceField;
                  if (typeof fieldName === 'string' && !hasReference(filter, fieldName)) {
                    throw new GraphQLError(
                      `Cannot order by ${value}: add ${filterArgName}.${fieldName}.near or ${filterArgName}.${fieldName}.withinDistance.`,
                      { extensions: { code: 'BAD_USER_INPUT' } }
                    );
                  }
                }
                return undefined;
              }
            ));
            return $result;
          },
        };
      },

      GraphQLObjectType_fields_field_args_arg(arg, build, { scope }) {
        const { argName, isPgFieldConnection, isPgFieldSimpleCollection, pgFieldResource } = scope;
        const { applyPlan } = arg;
        if (argName !== 'orderBy' || !applyPlan || (!isPgFieldConnection && !isPgFieldSimpleCollection)) return arg;
        if (distanceOrders(build, pgFieldResource?.codec).length === 0) return arg;
        const { applyInput, ConstantStep, lambda } = build.grafast;
        const { getNamedType, isEnumType } = build.graphql;
        return {
          ...arg,
          applyPlan($parent, $result, input, info) {
            const $orderBy = input.getRaw();
            const orderType = getNamedType(info.arg.type);
            if (!isEnumType(orderType)) return applyPlan($parent, $result, input, info);
            if ($orderBy instanceof ConstantStep &&
              ![$orderBy.data].flat().some((value) => orderType.getValue(value)?.extensions.postgisDistanceField)) {
              return applyPlan($parent, $result, input, info);
            }
            const $select = isPgFieldConnection ? ($result as any).getSubplan() : $result;
            // Apply the full list after the filter, preserving the order of its terms.
            const $apply = applyInput(info.arg.type, $orderBy);
            $select.apply(lambda($apply, (apply) => apply, true));
          },
        };
      },
    },
  },
};
