/**
 * A mock of the deploy surface — bulk upload, the release row, the site
 * pointer and preview refs — so the example's deploy path is exercised with no
 * database and no network.
 *
 * It models the two server behaviours the pipeline leans on: dedupe (a hash the
 * bucket already holds comes back `deduplicated: true` with no upload URL) and
 * the versioning trigger (every manifest write stamps a fresh commit id).
 */

import { api as constructiveApi, storage as constructiveStorage } from '@constructive-io/sdk';
import type {
  PutObject,
  ReleaseManifest,
  SiteDeployApiClient,
  SiteDeployStorageClient,
} from '@constructive-io/site-deploy';

/** Answers one generated document with its `data`. */
type Execute = (query: string, variables: Record<string, unknown>) => Promise<Record<string, any>>;

function adapter(execute: Execute) {
  return {
    execute: async <T>(document: string, variables?: Record<string, unknown>) => ({
      ok: true as const,
      data: (await execute(document, variables ?? {})) as T,
      errors: undefined as undefined,
    }),
  };
}

interface ReleaseRow {
  id: string;
  commitId: string;
  storeId: string;
  manifest: ReleaseManifest;
}

export interface MockServer {
  /** Generated `api` client over the mock. */
  api: SiteDeployApiClient;
  /** Generated `storage` client over the mock. */
  uploadApi: SiteDeployStorageClient;
  putObject: PutObject;
  /** Managed object keys whose bytes the bucket holds. */
  storedKeys: string[];
  /** Hashes the bucket holds, as dedupe sees them. */
  storedHashes: Set<string>;
  release: ReleaseRow | null;
  activeCommitId: string | null;
  previewRefs: Record<string, string>;
  /** The manifest of each commit, so a rollback can be checked. */
  commits: Record<string, ReleaseManifest>;
}

export function createMockServer(): MockServer {
  let commitCount = 0;
  const hashes = new Set<string>();

  const server: MockServer = {
    storedKeys: [],
    storedHashes: hashes,
    release: null,
    activeCommitId: null,
    previewRefs: {},
    commits: {},
    api: undefined as unknown as SiteDeployApiClient,
    uploadApi: undefined as unknown as SiteDeployStorageClient,
    putObject: async (url, body, contentType, _signal, _contentHash, headers) => {
      assertSignedHeaders(url, headers);
      const hash = url.slice(url.lastIndexOf('/') + 1);
      hashes.add(hash);
      server.storedKeys.push(`originals/${hash}`);
      void body;
      void contentType;
    },
  };

  function handle(operation: string, variables: Record<string, unknown>) {
    const input = (variables.input ?? {}) as Record<string, any>;
    switch (operation) {
    case 'uploadSiteFiles':
      return {
        uploadSiteFiles: {
          files: (input.files as any[]).map((file) => {
            const deduplicated = hashes.has(file.contentHash);
            const logicalKey = `cas/sha256/${file.contentHash}`;
            if (input.checkOnly && !deduplicated) {
              return { logicalKey, key: null as string | null, deduplicated: false, pending: false };
            }
            return {
              fileId: `file-${file.contentHash.slice(0, 8)}`,
              key: `originals/${file.contentHash}`,
              logicalKey,
              deduplicated,
              pending: false,
              uploadUrl: deduplicated ? null : `https://s3.test/put/${file.contentHash}`,
              uploadHeaders: deduplicated ? null : signedHeaders(file),
            };
          }),
        },
      };
    case 'siteReleases':
      return { siteReleases: { nodes: server.release ? [server.release] : [] } };
    case 'createSiteRelease': {
      server.release = commit('release-1', 'store-1', input.siteRelease.manifest);
      return { createSiteRelease: { siteRelease: server.release } };
    }
    case 'updateSiteRelease': {
      server.release = commit(
        input.id as string,
        server.release?.storeId ?? 'store-1',
        input.siteReleasePatch.manifest,
      );
      return { updateSiteRelease: { siteRelease: server.release } };
    }
    case 'updateSite':
      server.activeCommitId = input.sitePatch.activeCommitId as string;
      return { updateSite: { site: { id: input.id, activeCommitId: server.activeCommitId } } };
    case 'provisionSitePreview':
      server.previewRefs[input.name as string] = input.commitId as string;
      return {
        provisionSitePreview: {
          result: {
            id: 'route-1',
            domainId: `${input.name}--example.${input.apex}`,
          },
        },
      };
    case 'domains':
      return { domains: { nodes: [{ hostname: (variables.where as any).id.equalTo as string }] } };
    case 'setSitePreview':
      server.previewRefs[input.targetName as string] = input.targetCommitId as string;
      return { setSitePreview: { result: input.targetCommitId } };
    default:
      throw new Error(`Unexpected operation: ${operation}`);
    }
  }

  function commit(id: string, storeId: string, manifest: ReleaseManifest): ReleaseRow {
    commitCount += 1;
    const commitId = `commit-${commitCount}`;
    server.commits[commitId] = manifest;
    return { id, commitId, storeId, manifest };
  }

  const execute: Execute = async (query, variables) => handle(operationName(query), variables);
  server.api = constructiveApi.createClient({ adapter: adapter(execute) });
  server.uploadApi = constructiveStorage.createClient({ adapter: adapter(execute) });
  return server;
}

function operationName(query: string): string {
  const match = query.match(/\{\s*(\w+)\(/);
  if (!match) throw new Error(`Could not read an operation from: ${query}`);
  return match[1];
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
