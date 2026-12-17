import type { ApiStructure, ConstructiveAPIToken, RequestProtection } from '@constructive-io/express-context';

export type { ConstructiveAPIToken } from '@constructive-io/express-context';

export type RequestAuthMode = 'anonymous' | 'bearer' | 'cookie' | 'header';

export interface GraphQLRequestSummary {
  operationType?: 'query' | 'mutation' | 'subscription';
  operationName?: string;
  rootFields?: string[];
  errorCodes?: string[];
  errorClass?: 'public' | 'internal';
  errorId?: string;
}

declare global {
  namespace Express {
    interface Request {
      api?: ApiStructure;
      svc_key?: string;
      /** Cache generation under which this request resolved its API. */
      apiGeneration?: number;
      clientIp?: string;
      databaseId?: string;
      requestId?: string;
      token?: ConstructiveAPIToken;
      /** Credential mechanism evaluated for this request. */
      authMode?: RequestAuthMode;
      /** PII-safe GraphQL operation and refusal/failure metadata for request logging. */
      graphqlSummary?: GraphQLRequestSummary;
      /** Device token from constructive_device_token cookie for trusted device tracking */
      deviceToken?: string;
      /**
       * Per-request protection bounds, resolved from the tenant's
       * database/API settings and clamped by the platform. Set by
       * `createRequestProtectionMiddleware`.
       */
      requestProtection?: RequestProtection;
    }
  }
}
