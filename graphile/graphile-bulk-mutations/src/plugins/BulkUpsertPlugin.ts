import '../augmentations';

import { sideEffectWithPgClient } from '@dataplan/pg';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLInputType, GraphQLOutputType } from 'graphql';

import { selectReturningRecords } from '../utils/returning';
import type { ColumnSpec } from '../utils/sql-builder';
import { buildBulkInsertSQL } from '../utils/sql-builder';

const version = '0.1.0';

/**
 * BulkUpsertPlugin
 *
 * Registers `bulkUpsertX` mutation fields for each resource with the
 * `bulkUpsert` behavior. Uses INSERT ... ON CONFLICT DO UPDATE SET.
 *
 * Uses `RETURNING <pk_columns>` (not `RETURNING *`) + follow-up SELECT
 * to respect column-level SELECT grants.
 */
export const BulkUpsertPlugin: GraphileConfig.Plugin = {
  name: 'BulkUpsertPlugin',
  version,
  description: 'Adds bulk upsert (bulkUpsertX) mutations',
  after: ['BulkTypesPlugin'],

  schema: {
    hooks: {
      GraphQLObjectType_fields(fields, build, context) {
        const {
          scope: { isRootMutation }
        } = context;
        if (!isRootMutation) return fields;

        const {
          inflection,
          sql,
          graphql: { GraphQLNonNull },
          options: {
            bulkUpsert: enableUpsert = true,
            bulkMaxRows = 1000
          }
        } = build;

        if (!enableUpsert) return fields;

        const pgRegistry = build.input.pgRegistry;
        for (const [resourceName, resource] of Object.entries(
          pgRegistry.pgResources
        ) as [string, any][]) {
          if (resource.parameters) continue;
          if (!resource.codec.attributes) continue;
          if (resource.codec.polymorphism) continue;
          if (resource.codec.isAnonymous) continue;
          if (!resource.uniques?.length) continue;
          if (!build.behavior.pgResourceMatches(resource, 'bulkUpsert'))
            continue;

          const typeName = inflection.tableType(resource.codec);
          const fieldName = inflection.bulkUpsertField(resourceName);
          const inputTypeName = inflection.bulkUpsertInputType(typeName);
          const payloadTypeName = inflection.bulkUpsertPayloadType(typeName);

          const inputType = build.getTypeByName(inputTypeName) as GraphQLInputType | undefined;
          const payloadType = build.getTypeByName(payloadTypeName) as GraphQLOutputType | undefined;
          if (!inputType || !payloadType) continue;

          const columnSpecs: ColumnSpec[] = [];
          const fieldToAttr: Record<string, string> = {};
          const updatableAttrs = new Set<string>();
          for (const [attrName, attr] of Object.entries(
            resource.codec.attributes
          ) as [string, any][]) {
            if (
              build.behavior.pgCodecAttributeMatches(
                [resource.codec, attrName],
                'attribute:update'
              )
            ) {
              updatableAttrs.add(attrName);
            }
            if (
              !build.behavior.pgCodecAttributeMatches(
                [resource.codec, attrName],
                'attribute:insert'
              )
            ) {
              continue;
            }
            const gqlFieldName = inflection.attribute({
              attributeName: attrName,
              codec: resource.codec
            });
            fieldToAttr[gqlFieldName] = attrName;
            columnSpecs.push({
              name: attrName,
              sqlType: sql.compile(attr.codec.sqlType).text
            });
          }

          // Collect unique constraint attributes for excluding from updateColumns
          const uniqueAttrs = new Set<string>();
          for (const unique of resource.uniques) {
            for (const attr of unique.attributes) {
              uniqueAttrs.add(attr);
            }
          }

          // Extract primary key columns for RETURNING clause
          const primaryUnique = resource.uniques.find((u: any) => u.isPrimary) ?? resource.uniques[0];
          const pkColumns: string[] = primaryUnique.attributes;

          const compiledFrom = sql.compile(resource.from).text;

          // Capture for plan closure
          const executor = resource.executor;
          const maxRows = bulkMaxRows as number;

          fields = build.extend(
            fields,
            {
              [fieldName]: context.fieldWithHooks(
                { fieldName },
                {
                  description: `Bulk upsert rows into ${typeName}. Requires an ON CONFLICT constraint.`,
                  type: payloadType,
                  args: {
                    input: {
                      type: new GraphQLNonNull(inputType)
                    }
                  },
                  plan(_$root: any, args: any) {
                    const $input = args.getRaw('input');
                    const $result = sideEffectWithPgClient(
                      executor,
                      $input,
                      async (pgClient: any, input: any) => {
                        const values = input.values;
                        if (!values || !Array.isArray(values) || values.length === 0) {
                          return { affectedCount: 0, returning: [] };
                        }

                        if (values.length > maxRows) {
                          throw new Error(
                            `Bulk upsert exceeds maximum of ${maxRows} rows (got ${values.length})`
                          );
                        }

                        if (!input.onConflict?.constraint) {
                          throw new Error(
                            'bulkUpsert requires onConflict.constraint'
                          );
                        }

                        const rows = values.map((row: any) => {
                          const mapped: Record<string, unknown> = {};
                          for (const [key, val] of Object.entries(row)) {
                            const attrName = fieldToAttr[key];
                            if (attrName) {
                              mapped[attrName] = val;
                            }
                          }
                          return mapped;
                        });

                        // Determine which columns to update
                        let runs: { rows: Record<string, unknown>[]; updateColumns: string[] }[];
                        if (
                          input.onConflict.updateColumns &&
                          input.onConflict.updateColumns.length > 0
                        ) {
                          runs = [{ rows, updateColumns: input.onConflict.updateColumns }];
                        } else {
                          // Respect column-level UPDATE grants when choosing default SET columns
                          const grantedUpdate = await pgClient.query(
                            sql.compile(sql`
                              SELECT attname FROM pg_catalog.pg_attribute
                              WHERE attrelid = ${sql.value(compiledFrom)}::regclass
                                AND attnum > 0 AND NOT attisdropped
                                AND pg_catalog.has_column_privilege(attrelid, attnum, 'UPDATE')
                            `)
                          );
                          const roleUpdatable = new Set<string>(
                            grantedUpdate.rows.map((r: { attname: string }) => r.attname)
                          );
                          const defaultColumns = columnSpecs
                            .map((c) => c.name)
                            .filter(
                              (n) =>
                                updatableAttrs.has(n) &&
                                roleUpdatable.has(n) &&
                                !uniqueAttrs.has(n)
                            );
                          // A column a row omits reaches EXCLUDED as its default, so
                          // consecutive rows share a statement only if they SET the same columns
                          runs = [];
                          for (const row of rows) {
                            const updateColumns = defaultColumns.filter(
                              (n) => row[n] !== undefined
                            );
                            const last = runs[runs.length - 1];
                            if (last && last.updateColumns.join() === updateColumns.join()) {
                              last.rows.push(row);
                            } else {
                              runs.push({ rows: [row], updateColumns });
                            }
                          }
                        }

                        const batches = runs.flatMap((run) =>
                          buildBulkInsertSQL(compiledFrom, columnSpecs, run.rows, pkColumns, {
                            conflictColumns: (input.onConflict.constraint as string).split(','),
                            action: 'UPDATE',
                            updateColumns: run.updateColumns
                          })
                        );

                        let totalAffected = 0;
                        const allPkRows: Record<string, unknown>[] = [];

                        await pgClient.withTransaction(async (tx: any) => {
                          for (const batch of batches) {
                            const result = await tx.query({
                              text: batch.text,
                              values: batch.values
                            });
                            totalAffected += result.rowCount ?? 0;
                            if (result.rows) {
                              allPkRows.push(...result.rows);
                            }
                          }
                        });

                        // Follow-up SELECT using PKs to respect column-level grants
                        const returning = await selectReturningRecords(
                          pgClient, resource.from, resource.codec, pkColumns, allPkRows
                        );

                        return {
                          affectedCount: totalAffected,
                          returning
                        };
                      }
                    );
                    return $result;
                  }
                }
              )
            },
            `Adding bulk upsert field for ${typeName}`
          );
        }

        return fields;
      }
    }
  }
};
