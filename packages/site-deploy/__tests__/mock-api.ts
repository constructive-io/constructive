/**
 * A mock of the deploy surface: the bulk upload mutation, the release row and
 * the site pointer, with no database and no network.
 *
 * It models the two server behaviours the pipeline depends on — dedupe (a
 * hash it has already seen comes back `deduplicated: true` with no upload URL)
 * and the versioning trigger (every manifest write stamps a fresh commit id on
 * the row) — so the tests exercise real dedupe and rollback semantics.
 */

import { api as constructiveApi } from '@constructive-io/sdk';

import type { SiteDeployApiClient } from '../src/client';
import { casKey, hashBytes } from '../src/manifest';
import type { DeployFile, PutObject, ReleaseManifest } from '../src/types';

/** What the mock transport sees: the generated document and its variables. */
export type MockExecutor = (
  document: string,
  variables: Record<string, unknown>,
) => Promise<Record<string, any>>;

/**
 * The real generated `api` client over a mock transport, so the tests run the
 * same typed operations (and the documents the SDK builds for them) as a
 * deploy against a server does.
 */
export function clientFor(execute: MockExecutor): SiteDeployApiClient {
  return constructiveApi.createClient({
    adapter: {
      execute: async <T>(document: string, variables?: Record<string, unknown>) => ({
        ok: true as const,
        data: (await execute(document, variables ?? {})) as T,
        errors: undefined,
      }),
    },
  });
}

export interface MockCall {
  operation: string;
  variables: Record<string, unknown>;
}

export interface MockServerOptions {
  /** Hashes the bucket already holds. */
  existing?: string[];
  /** Seed an existing release row for the site. */
  release?: { id: string; commitId: string; storeId: string; manifest: ReleaseManifest };
  /** Fail a named operation, once per matching call. */
  failOn?: Partial<Record<string, Error>>;
  /** Return a wrong key for this logical filename. */
  corruptKeyFor?: string;
}

export interface MockServer {
  /** The generated client, bound to this mock. */
  api: SiteDeployApiClient;
  /** The transport under `api`, for tests that intercept individual operations. */
  execute: MockExecutor;
  putObject: PutObject;
  calls: MockCall[];
  puts: { url: string; size: number; contentType: string; headers?: Record<string, string> }[];
  stored: Set<string>;
  release: { id: string; commitId: string; storeId: string; manifest: ReleaseManifest } | null;
  activeCommitId: string | null;
  previewRefs: Record<string, string>;
  /** How many times a given operation ran. */
  countOf: (operation: string) => number;
  /** Variables of the first call to an operation. */
  firstCall: (operation: string) => Record<string, unknown> | undefined;
}

/** Fail every PUT — used to prove a partial upload never reaches a manifest. */
export const failingPut: PutObject = async () => {
  throw new Error('connection reset');
};

export function createMockServer(options: MockServerOptions = {}): MockServer {
  const stored = new Set(options.existing ?? []);
  const failOn = { ...(options.failOn ?? {}) };
  let commits = 0;

  const server: MockServer = {
    calls: [],
    puts: [],
    stored,
    release: options.release ?? null,
    activeCommitId: null,
    previewRefs: {},
    api: undefined as unknown as SiteDeployApiClient,
    execute: async (query, variables) => {
      const operation = operationName(query);
      server.calls.push({ operation, variables });
      const failure = failOn[operation];
      if (failure) {
        delete failOn[operation];
        throw failure;
      }
      return handleScoped(operation, variables);
    },
    putObject: async (url, body, contentType, _signal, _contentHash, headers) => {
      assertSignedHeaders(url, headers);
      server.puts.push({ url, size: body.byteLength, contentType, headers });
      stored.add(url.slice(url.lastIndexOf('/') + 1));
    },
    countOf: (operation) => server.calls.filter((call) => call.operation === operation).length,
    firstCall: (operation) => server.calls.find((call) => call.operation === operation)?.variables,
  };

  server.api = clientFor(server.execute);

  /**
   * The platform lane is the same surface with a `platform` prefix on every
   * operation, input field and payload field, so it is served by un-prefixing
   * the request and re-prefixing the response.
   */
  function handleScoped(operation: string, variables: Record<string, unknown>) {
    const plain = unprefixed(operation);
    if (plain === operation) return handle(operation, variables);
    const input = variables.input as Record<string, unknown> | undefined;
    const data = handle(plain, {
      ...variables,
      ...(input ? { input: mapKeys(input, unprefixed) } : {}),
    }) as Record<string, Record<string, unknown>>;
    const payload = data[plain];
    return { [operation]: payload && !Array.isArray(payload.nodes) ? mapKeys(payload, prefixed) : payload };
  }

  function handle(operation: string, variables: Record<string, unknown>) {
    const input = (variables.input ?? {}) as Record<string, any>;
    switch (operation) {
    case 'uploadSiteFiles':
      return {
        uploadSiteFiles: {
          files: (input.files as any[]).map((file) => {
            const deduplicated = stored.has(file.contentHash);
            const logicalKey = casKey(file.contentHash);
            if (input.checkOnly && !deduplicated) {
              return { logicalKey, key: null as string | null, deduplicated: false, pending: false };
            }
            const key =
                file.filename === options.corruptKeyFor
                  ? casKey(file.contentHash)
                  : `originals/${file.contentHash}`;
            return {
              fileId: `file-${file.contentHash.slice(0, 8)}`,
              key,
              logicalKey,
              deduplicated,
              uploadUrl: deduplicated ? null : `https://s3.test/put/${file.contentHash}`,
              uploadHeaders: deduplicated ? null : signedHeaders(file),
            };
          }),
        },
      };
    case 'siteReleases':
      return { siteReleases: { nodes: server.release ? [server.release] : [] } };
    case 'createSiteRelease': {
      const row = {
        id: 'release-1',
        commitId: nextCommit(),
        storeId: 'store-1',
        manifest: input.siteRelease.manifest as ReleaseManifest,
      };
      server.release = row;
      return { createSiteRelease: { siteRelease: row } };
    }
    case 'updateSiteRelease': {
      const row = {
        id: input.id as string,
        commitId: nextCommit(),
        storeId: server.release?.storeId ?? 'store-1',
        manifest: input.siteReleasePatch.manifest as ReleaseManifest,
      };
      server.release = row;
      return { updateSiteRelease: { siteRelease: row } };
    }
    case 'updateSite':
      server.activeCommitId = input.sitePatch.activeCommitId as string;
      return {
        updateSite: { site: { id: input.id, activeCommitId: server.activeCommitId } },
      };
    case 'provisionSitePreview':
      server.previewRefs[input.name as string] = input.commitId as string;
      return {
        provisionSitePreview: {
          result: {
            id: 'route-1',
            previewRef: `preview/${input.name}`,
            domainId: `${input.name}--docs.${input.apex}`,
          },
        },
      };
    case 'domains': {
      // The mock keys a domain by its hostname.
      const where = variables.where as { id: { equalTo: string } };
      return { domains: { nodes: [{ hostname: where.id.equalTo }] } };
    }
    case 'setSitePreview':
      server.previewRefs[input.targetName as string] = input.targetCommitId as string;
      return { setSitePreview: { result: input.targetCommitId } };
    default:
      throw new Error(`Unexpected operation: ${operation}`);
    }
  }

  function nextCommit(): string {
    commits += 1;
    return `commit-${commits}`;
  }

  return server;
}

const PLATFORM_FIELDS = /^(site|siteRelease|siteReleasePatch|sitePatch)$/;

function unprefixed(name: string): string {
  const match = name.match(/^(.*?)[Pp]latform(.*)$/);
  if (!match) return name;
  return match[1] ? `${match[1]}${match[2]}` : `${match[2][0].toLowerCase()}${match[2].slice(1)}`;
}

function prefixed(name: string): string {
  return PLATFORM_FIELDS.test(name) ? `platform${name[0].toUpperCase()}${name.slice(1)}` : name;
}

function mapKeys(record: Record<string, unknown>, rename: (key: string) => string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [rename(key), value]));
}

/** The mutation/query field being selected, e.g. `uploadSiteFiles`. */
export function operationName(query: string): string {
  const match = query.match(/\{\s*(\w+)\(/);
  if (!match) throw new Error(`Could not read an operation from: ${query}`);
  return match[1];
}

/** A build file from a string body. */
export function file(path: string, body: string): DeployFile {
  return { path, bytes: new TextEncoder().encode(body) };
}

/** The hash of a body, as the bucket's dedupe set records it. */
export function hashOf(body: string): string {
  return hashBytes(new TextEncoder().encode(body));
}

/** What the presigned-url plugin returns: the headers the URL is signed over. */
function signedHeaders(file: { contentHash: string; contentType: string }): Record<string, string> {
  return {
    'Content-Type': file.contentType,
    'x-amz-checksum-sha256': Buffer.from(file.contentHash, 'hex').toString('base64'),
    'x-amz-meta-upload-id': `file-${file.contentHash.slice(0, 8)}`,
  };
}

/** A PUT without every signed header fails the signature, as S3 does. */
export function assertSignedHeaders(url: string, headers: Record<string, string> | undefined): void {
  const hash = url.slice(url.lastIndexOf('/') + 1);
  if (headers?.['x-amz-meta-upload-id'] !== `file-${hash.slice(0, 8)}`) {
    throw new Error('SignatureDoesNotMatch: missing signed header: x-amz-meta-upload-id');
  }
}
