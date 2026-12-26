import type { GraphileConfig } from 'graphile-config';
import { GraphQLList, GraphQLNonNull, GraphQLObjectType, GraphQLString } from 'graphql';

export interface MetaApi {
  name: string;
  url: string;
  kind: string;
  tags: string[];
}

interface MetaApisContext {
  readMetaApis?: () => Promise<MetaApi[]>;
}

export const MetaApisPlugin: GraphileConfig.Plugin = {
  name: 'MetaApisPlugin',
  version: '1.0.0',
  schema: {
    hooks: {
      GraphQLObjectType_fields(fields, build, { scope }) {
        if (!scope.isConstructiveMetaSchema) return fields;
        const MetaApiType = new GraphQLObjectType({
          name: 'MetaApi',
          fields: {
            name: { type: new GraphQLNonNull(GraphQLString) },
            url: { type: new GraphQLNonNull(GraphQLString) },
            kind: { type: new GraphQLNonNull(GraphQLString) },
            tags: { type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(GraphQLString))) }
          }
        });
        return build.extend(fields, {
          apis: {
            type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(MetaApiType))),
            resolve(_source: unknown, _args: unknown, context: MetaApisContext | undefined) {
              return context?.readMetaApis ? context.readMetaApis() : [];
            }
          }
        }, 'MetaApisPlugin');
      }
    }
  }
};
