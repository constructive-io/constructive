/**
 * The generated SDK operations a deploy uses, picked per scope.
 *
 * Site metadata, releases and previews live on the `api` endpoint; upload
 * tickets live on the dedicated `storage` endpoint. Every operation is
 * generated per scope: unprefixed for the tenant (`database`) scope,
 * `platform`-prefixed for the self-hosted lane.
 */

import type { api, storage } from '@constructive-io/sdk';

import type { ReleaseManifest, SiteDeployScope } from './types';

/** Generated client for the `api` endpoint: sites, releases and previews. */
export type SiteDeployApiClient = ReturnType<typeof api.createClient>;

/** Generated client for the `storage` endpoint: upload tickets and confirmation. */
export type SiteDeployStorageClient = ReturnType<typeof storage.createClient>;

/** One file of a site upload request. */
export interface SiteUploadFile {
  contentHash: string;
  contentType: string;
  size: number;
  filename?: string;
  /** Mutable route. Omit for release content. */
  route?: string;
}

/** One upload ticket, in request order. */
export interface SiteUploadTicket {
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, unknown> | null;
  fileId?: string | null;
  key?: string | null;
  logicalKey: string;
  deduplicated: boolean;
  pending?: boolean | null;
}

export interface SiteUploadInput {
  siteId: string;
  files: SiteUploadFile[];
  /** Read upload status without issuing PUT URLs. */
  checkOnly?: boolean;
}

/** The site's release row. */
export interface ReleaseRow {
  id: string;
  commitId: string | null;
  storeId: string | null;
  manifest: ReleaseManifest | null;
}

const TICKET_SELECT = {
  files: {
    select: {
      uploadUrl: true,
      uploadHeaders: true,
      fileId: true,
      key: true,
      logicalKey: true,
      deduplicated: true,
      pending: true,
    },
  },
} as const;

const RELEASE_SELECT = { id: true, commitId: true, storeId: true, manifest: true } as const;
const WRITTEN_RELEASE_SELECT = { id: true, commitId: true, storeId: true } as const;
const SITE_SELECT = { id: true, activeCommitId: true } as const;

/** Name of the site upload mutation for a scope, as the storage endpoint exposes it. */
export function uploadMutationName(scope: SiteDeployScope): string {
  return scope === 'platform' ? 'uploadPlatformSiteFiles' : 'uploadSiteFiles';
}

/** Request upload tickets (or, with `checkOnly`, upload status) for a site's files. */
export async function requestSiteUploads(
  client: SiteDeployStorageClient,
  scope: SiteDeployScope,
  input: SiteUploadInput,
): Promise<SiteUploadTicket[] | null> {
  if (scope === 'platform') {
    const data = await client.mutation
      .uploadPlatformSiteFiles({ input }, { select: TICKET_SELECT })
      .unwrap();
    return data.uploadPlatformSiteFiles?.files ?? null;
  }
  const data = await client.mutation.uploadSiteFiles({ input }, { select: TICKET_SELECT }).unwrap();
  return data.uploadSiteFiles?.files ?? null;
}

/** The site's existing release row, if it has one (the row is UNIQUE per site). */
export async function findRelease(
  client: SiteDeployApiClient,
  scope: SiteDeployScope,
  siteId: string,
): Promise<ReleaseRow | null> {
  const args = { where: { siteId: { equalTo: siteId } }, first: 1, select: RELEASE_SELECT };
  if (scope === 'platform') {
    const data = await client.platformSiteRelease.findMany(args).unwrap();
    return toReleaseRow(data.platformSiteReleases?.nodes?.[0]);
  }
  const data = await client.siteRelease.findMany(args).unwrap();
  return toReleaseRow(data.siteReleases?.nodes?.[0]);
}

function toReleaseRow(
  row: { id: string; commitId?: string | null; storeId?: string | null; manifest?: Record<string, unknown> | null } | undefined,
): ReleaseRow | null {
  if (!row) return null;
  return {
    id: row.id,
    commitId: row.commitId ?? null,
    storeId: row.storeId ?? null,
    // The manifest column is JSON; this package is its only writer.
    manifest: (row.manifest as ReleaseManifest | null | undefined) ?? null,
  };
}

type WrittenRow = { id?: string | null; commitId?: string | null; storeId?: string | null } | null | undefined;

export async function createRelease(
  client: SiteDeployApiClient,
  scope: SiteDeployScope,
  row: { siteId: string; databaseId?: string; manifest: ReleaseManifest },
): Promise<WrittenRow> {
  if (scope === 'platform') {
    const data = await client.platformSiteRelease
      .create({ data: { siteId: row.siteId, manifest: row.manifest }, select: WRITTEN_RELEASE_SELECT })
      .unwrap();
    return data.createPlatformSiteRelease?.platformSiteRelease;
  }
  const data = await client.siteRelease
    .create({
      data: { siteId: row.siteId, databaseId: row.databaseId, manifest: row.manifest },
      select: WRITTEN_RELEASE_SELECT,
    })
    .unwrap();
  return data.createSiteRelease?.siteRelease;
}

export async function updateRelease(
  client: SiteDeployApiClient,
  scope: SiteDeployScope,
  releaseId: string,
  manifest: ReleaseManifest,
): Promise<WrittenRow> {
  const args = { where: { id: releaseId }, data: { manifest }, select: WRITTEN_RELEASE_SELECT };
  if (scope === 'platform') {
    const data = await client.platformSiteRelease.update(args).unwrap();
    return data.updatePlatformSiteRelease?.platformSiteRelease;
  }
  const data = await client.siteRelease.update(args).unwrap();
  return data.updateSiteRelease?.siteRelease;
}

/** Publishing and rollback are the same mutation: move the pointer. */
export async function setActiveCommit(
  client: SiteDeployApiClient,
  scope: SiteDeployScope,
  siteId: string,
  commitId: string,
): Promise<void> {
  const args = { where: { id: siteId }, data: { activeCommitId: commitId }, select: SITE_SELECT };
  if (scope === 'platform') {
    await client.platformSite.update(args).unwrap();
    return;
  }
  await client.site.update(args).unwrap();
}

/** Claims (or reuses) the preview hostname, points the ref at a commit, and returns the hostname. */
export async function provisionPreview(
  client: SiteDeployApiClient,
  scope: SiteDeployScope,
  input: { siteId: string; name: string; commitId: string; apex: string },
): Promise<string | null> {
  if (scope === 'platform') {
    const data = await client.mutation
      .platformProvisionSitePreview({ input }, { select: { result: { select: { id: true, domainId: true } } } })
      .unwrap();
    const domainId = data.platformProvisionSitePreview?.result?.domainId;
    if (!domainId) return null;
    const domain = await client.platformDomain
      .findOne({ id: domainId, select: { hostname: true } })
      .unwrap();
    return domain.platformDomain?.hostname ?? null;
  }
  const data = await client.mutation
    .provisionSitePreview({ input }, { select: { result: { select: { id: true, domainId: true } } } })
    .unwrap();
  const domainId = data.provisionSitePreview?.result?.domainId;
  if (!domainId) return null;
  const domain = await client.domain.findOne({ id: domainId, select: { hostname: true } }).unwrap();
  return domain.domain?.hostname ?? null;
}

/** Moves an existing ref without touching routing. */
export async function setPreview(
  client: SiteDeployApiClient,
  scope: SiteDeployScope,
  input: { targetSiteId: string; targetName: string; targetCommitId: string },
): Promise<void> {
  if (scope === 'platform') {
    await client.mutation.platformSetSitePreview({ input }, { select: { result: true } }).unwrap();
    return;
  }
  await client.mutation.setSitePreview({ input }, { select: { result: true } }).unwrap();
}
