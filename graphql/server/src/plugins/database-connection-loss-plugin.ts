import type { Request } from 'express';
import type { GraphileConfig } from 'graphile-config';
import { getOperationAST, type GraphQLError } from 'graphql';

import { DATABASE_RETRY_AFTER_SECONDS, isDatabaseUnavailableError } from '../errors/database-availability';

export const connectionLossOperations = new WeakMap<GraphQLError, 'query' | 'mutation'>();

const retryableRequests = new WeakSet<Request>();
const expressRequest = (context: Partial<Grafast.RequestContext> | undefined): Request | undefined =>
  (context as { expressv4?: { req?: Request } } | undefined)?.expressv4?.req;

export const DatabaseConnectionLossPlugin: GraphileConfig.Plugin = {
  name: 'DatabaseConnectionLossPlugin',
  version: '1.0.0',
  grafast: {
    middleware: {
      async execute(next, { args }) {
        const result = await next();
        if (Symbol.asyncIterator in result || !result.errors?.length) return result;

        const operation = getOperationAST(args.document, args.operationName)?.operation;
        if (operation !== 'query' && operation !== 'mutation') return result;

        for (const error of result.errors) {
          if (!isDatabaseUnavailableError(error)) continue;
          connectionLossOperations.set(error, operation);
          if (operation === 'query') {
            const req = expressRequest(args.requestContext);
            if (req) retryableRequests.add(req);
          }
        }
        return result;
      }
    }
  },
  grafserv: {
    middleware: {
      async processRequest(next, { requestDigest }) {
        const result = await next();
        const req = expressRequest(requestDigest.requestContext);
        if (!req || !retryableRequests.delete(req) || (result?.type !== 'json' && result?.type !== 'buffer')) {
          return result;
        }
        return {
          ...result,
          statusCode: 503,
          headers: { ...result.headers, 'retry-after': String(DATABASE_RETRY_AFTER_SECONDS) }
        };
      }
    }
  }
};
