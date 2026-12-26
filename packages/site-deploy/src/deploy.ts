/**
 * The deploy pipeline.
 *
 * Everything below the manifest is server-owned: writing the release row fires
 * the trigger that commits the manifest into the site's own merkle store, so
 * the commit id this returns *is* the release — history, time travel and
 * rollback are then pointer moves, not client bookkeeping.
 *
 * Ordering is the contract: bytes land before the manifest names them, and the
 * manifest lands before anything points at it. A failure anywhere leaves the
 * live site exactly as it was.
 */

import { diffCas, errorMessage, throwIfAborted, uploadMissing, waitForConfirmation } from './cas-upload';
import type { ReleaseRow, SiteDeployApiClient } from './client';
import {
  createRelease as createReleaseRow,
  findRelease,
  provisionPreview,
  setActiveCommit,
  setPreview,
  updateRelease as updateReleaseRow,
} from './client';
import type { HashedFile } from './manifest';
import { buildManifest, hashFile, manifestsEqual } from './manifest';
import type {
  DeployFile,
  DeploySiteOptions,
  DeploySiteResult,
  DeploySource,
  PublishCommitOptions,
  ReleaseManifest,
  SiteDeployScope,
} from './types';
import { DeployError } from './types';
import { walkDirectory } from './walk';

/** Preview ref names become hostname labels, so they must be one. */
const PREVIEW_NAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const siteLocks = new Map<string, Promise<void>>();

/**
 * Deploy a build as an immutable release.
 *
 * Hashes every file, uploads only the bytes the server does not already have,
 * writes one manifest — and optionally publishes it or points a preview ref at
 * it.
 */
export async function deploySite(options: DeploySiteOptions): Promise<DeploySiteResult> {
  const {
    api,
    uploadApi,
    siteId,
    databaseId,
    scope = 'database',
    publish = false,
    preview,
    previewApex,
    concurrency = 8,
    batchSize = 100,
    retries = 2,
    skipIfUnchanged = false,
    dryRun = false,
    signal,
    onProgress,
  } = options;

  if (!uploadApi) {
    throw new TypeError('deploySite requires uploadApi for the published storage endpoint.');
  }
  if (preview !== undefined && !PREVIEW_NAME_PATTERN.test(preview)) {
    throw new DeployError(
      'INVALID_PREVIEW_NAME',
      `Preview name must be a lowercase DNS label: "${preview}"`,
    );
  }

  // 1. Hash the build. Content addressing means this is also the diff key.
  const files: HashedFile[] = [];
  let index = 0;
  for await (const file of iterateSource(options.source, options.ignore)) {
    throwIfAborted(signal);
    if (options.ignore?.(file.path)) continue;
    const hashed = hashFile(file, options.contentTypes);
    files.push(hashed);
    onProgress?.({
      type: 'hashed',
      path: hashed.path,
      hash: hashed.hash,
      size: hashed.size,
      index: index++,
    });
  }
  const manifest = buildManifest(files);

  // 2. The release row is UNIQUE per site, so the first deploy creates it and
  //    every later one patches it — the caller should not have to know which.
  const existing = await findRelease(api, scope, siteId);

  if (
    skipIfUnchanged &&
    existing?.commitId &&
    existing.storeId &&
    existing.manifest &&
    manifestsEqual(existing.manifest, manifest)
  ) {
    onProgress?.({ type: 'unchanged', commitId: existing.commitId });
    return {
      commitId: existing.commitId,
      storeId: existing.storeId,
      releaseId: existing.id,
      manifest,
      files: manifest.file_count,
      uploaded: 0,
      skipped: manifest.file_count,
      bytesUploaded: 0,
      published: false,
      previewUrl: null,
      unchanged: true,
    };
  }

  // 3. Register the bytes and learn which ones are missing.
  const uploadOptions = {
    storage: uploadApi,
    scope,
    siteId,
    batchSize,
    concurrency,
    retries,
    putObject: options.putObject,
    signal,
  };
  const diff = await diffCas(files, uploadOptions, dryRun);
  const toUpload = dryRun ? diff.absent : diff.missing.map(({ file }) => file);
  onProgress?.({
    type: 'diffed',
    files: manifest.file_count,
    toUpload: toUpload.length,
    skipped: diff.deduplicated.length,
    bytesToUpload: toUpload.reduce((sum, file) => sum + file.size, 0),
  });

  if (dryRun) {
    return {
      commitId: existing?.commitId ?? '',
      storeId: existing?.storeId ?? '',
      releaseId: existing?.id ?? '',
      manifest,
      files: manifest.file_count,
      uploaded: 0,
      skipped: diff.deduplicated.length,
      bytesUploaded: 0,
      published: false,
      previewUrl: null,
      unchanged: false,
    };
  }

  // 4. Upload. Any failure here throws, so the manifest is never written over
  //    bytes that are not there.
  let done = 0;
  const uploadResult = await uploadMissing(diff, {
    ...uploadOptions,
    onUploaded: (file, physicalKey) => {
      done += 1;
      onProgress?.({
        type: 'uploaded',
        path: file.path,
        key: physicalKey,
        size: file.size,
        done,
        total: diff.missing.length,
      });
    },
  });
  await waitForConfirmation([...diff.missing.map(({ file }) => file), ...diff.pending], uploadOptions);

  // 5. Write the manifest — this is the commit.
  const release = await withSiteLock(siteId, () => {
    throwIfAborted(signal);
    return existing
      ? updateRelease(api, scope, existing.id, manifest)
      : createRelease(api, scope, siteId, databaseId, manifest);
  });
  onProgress?.({
    type: 'manifest',
    commitId: release.commitId,
    storeId: release.storeId,
    created: !existing,
  });

  const result: DeploySiteResult = {
    commitId: release.commitId,
    storeId: release.storeId,
    releaseId: release.id,
    manifest,
    files: manifest.file_count,
    uploaded: uploadResult.uploaded,
    skipped: uploadResult.skipped,
    bytesUploaded: uploadResult.bytesUploaded,
    published: false,
    previewUrl: null,
    unchanged: false,
  };

  // 6. Point things at the commit. Separate steps: a failure here leaves a
  //    complete, retryable release rather than a half-published site.
  if (preview !== undefined) {
    result.previewUrl = await pointPreview(api, scope, {
      siteId,
      name: preview,
      commitId: release.commitId,
      apex: previewApex,
    });
    onProgress?.({
      type: 'preview',
      name: preview,
      commitId: release.commitId,
      url: result.previewUrl,
    });
  }

  if (publish) {
    result.published = await activateCommit(api, siteId, release.commitId, { onlyIfLatest: true, scope, signal });
    if (result.published) {
      onProgress?.({ type: 'published', commitId: release.commitId });
    }
  }

  return result;
}

/** Move `site.activeCommitId`, optionally skipping commits that are no longer the release head. */
export async function publishCommit(
  api: SiteDeployApiClient,
  siteId: string,
  commitId: string,
  options?: PublishCommitOptions,
): Promise<void> {
  await activateCommit(api, siteId, commitId, options);
}

async function activateCommit(
  api: SiteDeployApiClient,
  siteId: string,
  commitId: string,
  options?: PublishCommitOptions,
): Promise<boolean> {
  const { onlyIfLatest, scope = 'database', signal } = options ?? {};
  return withSiteLock(siteId, async () => {
    try {
      throwIfAborted(signal);
      const existing = onlyIfLatest ? await findRelease(api, scope, siteId) : null;
      throwIfAborted(signal);
      if (existing?.commitId && existing.commitId !== commitId) return false;
      await setActiveCommit(api, scope, siteId, commitId);
      return true;
    } catch (err) {
      if (err instanceof DeployError && err.code === 'ABORTED') throw err;
      throw new DeployError(
        'PUBLISH_FAILED',
        `Release ${commitId} was written but publishing it failed: ${errorMessage(err)}`,
        err,
      );
    }
  });
}

async function withSiteLock<T>(siteId: string, fn: () => Promise<T>): Promise<T> {
  const previous = siteLocks.get(siteId) ?? Promise.resolve();
  const work = previous.then(fn);
  const settled = work.then((): void => undefined, (): void => undefined);
  siteLocks.set(siteId, settled);
  try {
    return await work;
  } finally {
    if (siteLocks.get(siteId) === settled) siteLocks.delete(siteId);
  }
}

async function* iterateSource(
  source: DeploySource,
  ignore?: (path: string) => boolean,
): AsyncGenerator<DeployFile> {
  if (typeof source === 'string') {
    yield* walkDirectory(source, ignore);
    return;
  }
  if (Symbol.asyncIterator in source) {
    yield* source as AsyncIterable<DeployFile>;
    return;
  }
  yield* source as Iterable<DeployFile>;
}

interface WrittenRelease {
  id: string;
  commitId: string;
  storeId: string;
}

async function createRelease(
  api: SiteDeployApiClient,
  scope: SiteDeployScope,
  siteId: string,
  databaseId: string | undefined,
  manifest: ReleaseManifest,
): Promise<WrittenRelease> {
  // Only the tenant scope carries a scope key; a platform release has none.
  if (scope === 'database' && !databaseId) {
    throw new DeployError(
      'MISSING_DATABASE_ID',
      `Site ${siteId} has no release yet, so databaseId is required to create one`,
    );
  }
  return readWrittenRelease(await createReleaseRow(api, scope, { siteId, databaseId, manifest }));
}

async function updateRelease(
  api: SiteDeployApiClient,
  scope: SiteDeployScope,
  releaseId: string,
  manifest: ReleaseManifest,
): Promise<WrittenRelease> {
  return readWrittenRelease(await updateReleaseRow(api, scope, releaseId, manifest));
}

/**
 * Read back the versioning the trigger stamped on the row.
 *
 * A release without a commit is not a release: it cannot be published, rolled
 * back to, or previewed, so a missing id is a hard failure rather than a
 * result with empty strings in it.
 */
function readWrittenRelease(row: Partial<Omit<ReleaseRow, 'manifest'>> | null | undefined): WrittenRelease {
  if (!row?.id || !row.commitId || !row.storeId) {
    throw new DeployError(
      'RELEASE_NOT_VERSIONED',
      'Release row came back without a commitId/storeId — the manifest was not committed',
    );
  }
  return { id: row.id, commitId: row.commitId, storeId: row.storeId };
}

async function pointPreview(
  api: SiteDeployApiClient,
  scope: SiteDeployScope,
  args: { siteId: string; name: string; commitId: string; apex?: string },
): Promise<string | null> {
  try {
    // With an apex, provision so the hostname and its route exist (idempotent
    // and it moves the ref too); without one, just move the ref.
    if (args.apex) {
      const hostname = await provisionPreview(api, scope, {
        siteId: args.siteId,
        name: args.name,
        commitId: args.commitId,
        apex: args.apex,
      });
      return hostname ? `https://${hostname}` : null;
    }
    await setPreview(api, scope, {
      targetSiteId: args.siteId,
      targetName: args.name,
      targetCommitId: args.commitId,
    });
    return null;
  } catch (err) {
    throw new DeployError(
      'PREVIEW_FAILED',
      `Release ${args.commitId} was written but preview "${args.name}" could not be pointed at it: ${errorMessage(err)}`,
      err,
    );
  }
}
