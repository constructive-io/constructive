/**
 * `artifact(kind)` field for files tables with an artifacts companion.
 *
 * constructive-db's `ProcessArtifact` derives a `<files>_artifacts` table from a
 * storage files table and names it on the files table:
 *   @hasArtifacts {"artifactsTable": "files_artifacts", "parentFk": "files_id", "parentPk": "id"}
 *
 * The companion is unique per (file, kind, name, lang_code), so `kind` alone can
 * match several rows: `name` defaults to the empty name of an only artifact, and
 * without `langCode` the artifact made first is returned.
 *
 * The read is a plain select on the companion, so its RLS and grants apply.
 */

import 'graphile-build';
import 'graphile-build-pg';

import { TYPES } from '@dataplan/pg';
import { constant } from 'grafast';
import type { GraphileConfig } from 'graphile-config';

export const FILE_ARTIFACT_FIELD = 'artifact';

interface ArtifactsTag {
  artifactsTable: string;
  parentFk: string;
  parentPk: string;
}

function readArtifactsTag(codec: any): ArtifactsTag | null {
  const raw = codec?.extensions?.tags?.hasArtifacts;
  if (!raw) return null;
  const tag = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!tag.artifactsTable || !tag.parentFk || !tag.parentPk) {
    throw new Error(`@hasArtifacts on ${codec.name} must name artifactsTable, parentFk and parentPk`);
  }
  return tag;
}

export function createFileArtifactPlugin(): GraphileConfig.Plugin {
  return {
    name: 'FileArtifactPlugin',
    version: '0.1.0',
    description: 'Adds artifact(kind) to file types tagged with @hasArtifacts',

    schema: {
      hooks: {
        GraphQLObjectType_fields(fields, build, context) {
          const { scope: { pgCodec, isPgClassType } } = context as any;
          if (!isPgClassType || !pgCodec?.attributes) return fields;

          const tag = readArtifactsTag(pgCodec);
          if (!tag) return fields;

          const schemaName = pgCodec.extensions?.pg?.schemaName;
          const artifacts = Object.values(build.input.pgRegistry.pgResources).find((resource: any) => {
            const pg = resource.codec?.extensions?.pg;
            return !resource.parameters && resource.codec?.attributes
              && pg?.name === tag.artifactsTable && pg?.schemaName === schemaName;
          }) as any;
          if (!artifacts || !build.behavior.pgResourceMatches(artifacts, 'resource:select')) return fields;

          const artifactType = build.getGraphQLTypeByPgCodec(artifacts.codec, 'output');
          if (!artifactType) return fields;

          const { sql, graphql: { GraphQLNonNull, GraphQLString } } = build;

          return build.extend(
            fields,
            {
              [FILE_ARTIFACT_FIELD]: context.fieldWithHooks(
                { fieldName: FILE_ARTIFACT_FIELD } as any,
                {
                  description:
                    'The artifact of one kind made from this file, whatever its status. ' +
                    'Null when the file has none.',
                  type: artifactType as any,
                  args: {
                    kind: {
                      type: new GraphQLNonNull(GraphQLString),
                      description: 'Kind of artifact, as its ProcessArtifact node names it.',
                    },
                    name: {
                      type: GraphQLString,
                      defaultValue: '',
                      description: 'Name of the artifact, for a kind that makes several per file.',
                    },
                    langCode: {
                      type: GraphQLString,
                      description: 'Language of the artifact. Omit for the one made first.',
                    },
                  },
                  plan($file: any, fieldArgs: any) {
                    const $artifacts = artifacts.find({ [tag.parentFk]: $file.get(tag.parentPk) });
                    const column = (name: string) => sql`${$artifacts.alias}.${sql.identifier(name)}`;
                    const arg = (name: string) => $artifacts.placeholder(fieldArgs.getRaw(name), TYPES.text);

                    $artifacts.where(sql`${column('kind')} = ${arg('kind')}`);
                    $artifacts.where(sql`${column('name')} = coalesce(${arg('name')}, '')`);
                    const langCode = arg('langCode');
                    $artifacts.where(sql`(${langCode} is null or ${column('lang_code')} = ${langCode})`);
                    $artifacts.orderBy({ attribute: 'created_at', direction: 'ASC' });
                    $artifacts.orderBy({ attribute: 'id', direction: 'ASC' });
                    $artifacts.setFirst(constant(1));
                    return $artifacts.single();
                  },
                },
              ),
            },
            `FileArtifactPlugin adding '${FILE_ARTIFACT_FIELD}' to '${pgCodec.name}'`,
          );
        },
      },
    },
  };
}
