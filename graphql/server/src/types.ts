import type { ConstructiveOptions } from '@constructive-io/graphql-types';

// Re-export shared types from express-context (single source of truth)
export type {
  ApiConfigResult,
  ApiError,
  ApiStructure,
  AuthSettings,
  DatabaseSettings,
  PubkeyChallengeSettings,
  RlsModule,
  WebauthnSettings,
} from '@constructive-io/express-context';

export type ApiOptions = Pick<ConstructiveOptions, 'pg' | 'routerPg' | 'api'>;
