/**
 * Endpoint registry: the endpoints of one environment as plain data, with a typed reader.
 *
 * NOTE: This file is read at codegen time and written to output.
 * Any changes here will affect all generated endpoint registries.
 */

/** One endpoint. `kind` says what speaks at the URL ("graphql", "storage"); tags are `key:value` strings. */
export interface EndpointTarget {
  endpoint: string;
  kind?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

/**
 * The endpoints of one environment, in the shape of a stored CLI context (`name`, `endpoint`, `targets`), so the
 * same JSON serves the CLI and a built app. It holds no credentials.
 */
export interface EndpointContext<T extends string = string> {
  name: string;
  /** The main endpoint of the environment. */
  endpoint: string;
  targets: Record<T, EndpointTarget>;
}

export interface NamedEndpoint extends EndpointTarget {
  name: string;
}

/** Every given field must match. A tag without a value (`role`) matches any value of that key. */
export interface EndpointQuery {
  name?: string;
  kind?: string;
  /** All of these tags. */
  tags?: string[];
  /** At least one of these tags. */
  anyTags?: string[];
}

export class EndpointRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EndpointRegistryError';
  }
}

export interface EndpointRegistry<T extends string> {
  /** The name of the environment the data is for. */
  name: string;
  targets: Record<T, EndpointTarget>;
  /** The URL of a target this project has an SDK for. */
  endpoint(target: T): string;
  /** Every endpoint in the data that matches, in the order of the data. */
  filter(query?: EndpointQuery): NamedEndpoint[];
  /** The one endpoint that matches; throws when none or several do. */
  one(query: EndpointQuery): NamedEndpoint;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isEndpointTarget(value: unknown): value is EndpointTarget {
  return isRecord(value)
    && isNonEmptyString(value.endpoint)
    && (value.kind === undefined || typeof value.kind === 'string')
    && (value.tags === undefined || (Array.isArray(value.tags) && value.tags.every((tag) => typeof tag === 'string')))
    && (value.metadata === undefined || isRecord(value.metadata));
}

function isEndpointContext(value: unknown): value is EndpointContext {
  return isRecord(value)
    && isNonEmptyString(value.name)
    && isNonEmptyString(value.endpoint)
    && isRecord(value.targets)
    && Object.values(value.targets).every(isEndpointTarget);
}

/** Read the credential-free endpoint context published by the gateway. */
export async function loadEndpointContext(
  url = '/.well-known/constructive/config.json',
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<EndpointContext> {
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new EndpointRegistryError(`Could not load endpoint config from "${url}": HTTP ${response.status}.`);
  }
  let context: unknown;
  try {
    context = await response.json();
  } catch {
    throw new EndpointRegistryError(`Endpoint config from "${url}" is not valid JSON.`);
  }
  if (!isEndpointContext(context)) {
    throw new EndpointRegistryError(`Endpoint config from "${url}" is not a valid EndpointContext.`);
  }
  return context;
}

function hasTag(target: EndpointTarget, tag: string): boolean {
  const tags = target.tags ?? [];
  return tag.includes(':') ? tags.includes(tag) : tags.some((candidate) => candidate === tag || candidate.startsWith(`${tag}:`));
}

function matches(target: NamedEndpoint, query: EndpointQuery): boolean {
  if (query.name !== undefined && target.name !== query.name) return false;
  if (query.kind !== undefined && target.kind !== query.kind) return false;
  if (query.tags && !query.tags.every((tag) => hasTag(target, tag))) return false;
  if (query.anyTags && !query.anyTags.some((tag) => hasTag(target, tag))) return false;
  return true;
}

/**
 * A reader over the endpoints of one environment. It checks that every target in `targetNames` has an endpoint, so
 * data that lacks one fails here and not at the first request.
 */
export function createEndpointRegistry<T extends string>(targetNames: readonly T[], context: EndpointContext<T>): EndpointRegistry<T> {
  // Every target in the data, required or not: a truthy value that is not a non-empty endpoint string
  // (a malformed file, a hand-edit) fails here, never as a URL the first request goes to.
  for (const [name, target] of Object.entries(context.targets ?? {})) {
    if (!target || typeof target !== 'object' || typeof (target as EndpointTarget).endpoint !== 'string' || (target as EndpointTarget).endpoint.length === 0) {
      throw new EndpointRegistryError(`The endpoints of "${context.name}" have no usable ${name} target: its endpoint is not a non-empty string. Link the database in Constructive Desktop again, or export its app context.`);
    }
  }
  const missing = targetNames.filter((name) => !context.targets?.[name]?.endpoint);
  if (missing.length > 0) {
    throw new EndpointRegistryError(`The endpoints of "${context.name}" have no ${missing.join(', ')} target. Link the database in Constructive Desktop again, or export its app context.`);
  }
  const all: NamedEndpoint[] = Object.entries<EndpointTarget>(context.targets).map(([name, target]) => ({ name, ...target }));
  const filter = (query: EndpointQuery = {}) => all.filter((target) => matches(target, query));
  return {
    name: context.name,
    targets: context.targets,
    endpoint: (target) => context.targets[target].endpoint,
    filter,
    one(query) {
      const found = filter(query);
      if (found.length !== 1) {
        throw new EndpointRegistryError(
          `Expected one endpoint of "${context.name}" for ${JSON.stringify(query)}, found ${found.length}${found.length ? ` (${found.map((target) => target.name).join(', ')})` : ''}.`
        );
      }
      return found[0];
    }
  };
}
