/**
 * The deploy surface of the generated `api` client.
 *
 * Every operation here is a typed call on `@constructive-io/sdk` — no
 * hand-written documents. The site tables are generated once per scope:
 * unprefixed at the tenant (`database`) scope, `platform`-prefixed on the
 * self-hosted lane. This module picks the right half so the pipeline is
 * written once against {@link SiteDeploySurface}.
 */

import type { api } from '@constructive-io/sdk';

import type { ReleaseManifest } from './types';

/** The generated Constructive `api` client, as `api.createClient()` returns it. */
export type SiteDeployApiClient = ReturnType<typeof api.createClient>;

export type SiteDeployScope = 'database' | 'platform';

/** One file of a bulk upload request. */
export interface SiteFileUploadRequest {
  contentHash: string;
  contentType: string;
  size: number;
  filename?: string;
}

/** One entry of the bulk upload payload. */
export interface SiteFileUploadTicket {
  uploadUrl: string | null;
  uploadHeaders: Record<string, string> | null;
  fileId: string | null;
  key: string | null;
  logicalKey: string;
  deduplicated: boolean;
  pending: boolean | null;
}

/** A release row as the deploy reads it back. */
export interface SiteReleaseRow {
  id: string;
  commitId: string | null;
  storeId: string | null;
  manifest: ReleaseManifest | null;
}

/** The scope-bound operations a deploy performs. */
export interface SiteDeploySurface {
  /** Name of the bulk upload mutation, for error messages. */
  uploadMutation: string;
  /** Whether the release row carries a `databaseId`. */
  requiresDatabaseId: boolean;
  uploadFiles(input: {
    siteId: string;
    files: SiteFileUploadRequest[];
    checkOnly?: boolean;
  }): Promise<SiteFileUploadTicket[] | null>;
  /** The site's release row, if it has one (the row is UNIQUE per site). */
  findRelease(siteId: string): Promise<SiteReleaseRow | null>;
  createRelease(input: {
    siteId: string;
    databaseId?: string;
    manifest: ReleaseManifest;
  }): Promise<SiteReleaseRow | null>;
  updateRelease(releaseId: string, manifest: ReleaseManifest): Promise<SiteReleaseRow | null>;
  /** Publishing and rollback are the same mutation: move the pointer. */
  activateCommit(siteId: string, commitId: string): Promise<void>;
  /** Claims (or reuses) the preview hostname and points the ref at a commit. */
  provisionPreview(input: {
    siteId: string;
    name: string;
    commitId: string;
    apex: string;
  }): Promise<string | null>;
  /** Moves an existing ref without touching routing. */
  setPreview(input: { siteId: string; name: string; commitId: string }): Promise<void>;
}

const RELEASE_SELECT = { id: true, commitId: true, storeId: true, manifest: true } as const;
const WRITTEN_RELEASE_SELECT = { id: true, commitId: true, storeId: true } as const;
const UPLOAD_SELECT = {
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
// The preview mutations return the bare route row (no relations), so the
// hostname is a second typed read through the route's domain id.
const PREVIEW_ROUTE_SELECT = { result: { select: { id: true, domainId: true } } } as const;

type UploadRow = {
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, unknown> | null;
  fileId?: string | null;
  key?: string | null;
  logicalKey: string;
  deduplicated: boolean;
  pending?: boolean | null;
};

type ReleaseResult = {
  id: string;
  commitId?: string | null;
  storeId?: string | null;
  manifest?: unknown;
};

/** Bind the generated client to one scope's site tables. */
export function siteDeploySurface(client: SiteDeployApiClient, scope: SiteDeployScope): SiteDeploySurface {
  return scope === 'platform' ? platformSurface(client) : databaseSurface(client);
}

function databaseSurface(client: SiteDeployApiClient): SiteDeploySurface {
  return {
    uploadMutation: 'uploadSiteFiles',
    requiresDatabaseId: true,
    async uploadFiles(input) {
      const data = await client.mutation.uploadSiteFiles({ input }, { select: UPLOAD_SELECT }).unwrap();
      return toTickets(data.uploadSiteFiles?.files);
    },
    async findRelease(siteId) {
      const data = await client.siteRelease
        .findMany({ where: { siteId: { equalTo: siteId } }, first: 1, select: RELEASE_SELECT })
        .unwrap();
      return toRelease(data.siteReleases?.nodes?.[0]);
    },
    async createRelease({ siteId, databaseId, manifest }) {
      const data = await client.siteRelease
        .create({ data: { siteId, databaseId, manifest: manifestJson(manifest) }, select: WRITTEN_RELEASE_SELECT })
        .unwrap();
      return toRelease(data.createSiteRelease?.siteRelease);
    },
    async updateRelease(releaseId, manifest) {
      const data = await client.siteRelease
        .update({ where: { id: releaseId }, data: { manifest: manifestJson(manifest) }, select: WRITTEN_RELEASE_SELECT })
        .unwrap();
      return toRelease(data.updateSiteRelease?.siteRelease);
    },
    async activateCommit(siteId, commitId) {
      await client.site
        .update({ where: { id: siteId }, data: { activeCommitId: commitId }, select: { id: true, activeCommitId: true } })
        .unwrap();
    },
    async provisionPreview(input) {
      const data = await client.mutation.provisionSitePreview({ input }, { select: PREVIEW_ROUTE_SELECT }).unwrap();
      const domainId = data.provisionSitePreview?.result?.domainId;
      if (!domainId) return null;
      const domain = await client.domain.findOne({ id: domainId, select: { hostname: true } }).unwrap();
      return domain.domain?.hostname ?? null;
    },
    async setPreview({ siteId, name, commitId }) {
      await client.mutation
        .setSitePreview(
          { input: { targetSiteId: siteId, targetName: name, targetCommitId: commitId } },
          { select: { result: true } },
        )
        .unwrap();
    },
  };
}

function platformSurface(client: SiteDeployApiClient): SiteDeploySurface {
  return {
    uploadMutation: 'uploadPlatformSiteFiles',
    requiresDatabaseId: false,
    async uploadFiles(input) {
      const data = await client.mutation.uploadPlatformSiteFiles({ input }, { select: UPLOAD_SELECT }).unwrap();
      return toTickets(data.uploadPlatformSiteFiles?.files);
    },
    async findRelease(siteId) {
      const data = await client.platformSiteRelease
        .findMany({ where: { siteId: { equalTo: siteId } }, first: 1, select: RELEASE_SELECT })
        .unwrap();
      return toRelease(data.platformSiteReleases?.nodes?.[0]);
    },
    async createRelease({ siteId, manifest }) {
      const data = await client.platformSiteRelease
        .create({ data: { siteId, manifest: manifestJson(manifest) }, select: WRITTEN_RELEASE_SELECT })
        .unwrap();
      return toRelease(data.createPlatformSiteRelease?.platformSiteRelease);
    },
    async updateRelease(releaseId, manifest) {
      const data = await client.platformSiteRelease
        .update({ where: { id: releaseId }, data: { manifest: manifestJson(manifest) }, select: WRITTEN_RELEASE_SELECT })
        .unwrap();
      return toRelease(data.updatePlatformSiteRelease?.platformSiteRelease);
    },
    async activateCommit(siteId, commitId) {
      await client.platformSite
        .update({ where: { id: siteId }, data: { activeCommitId: commitId }, select: { id: true, activeCommitId: true } })
        .unwrap();
    },
    async provisionPreview(input) {
      const data = await client.mutation
        .platformProvisionSitePreview({ input }, { select: PREVIEW_ROUTE_SELECT })
        .unwrap();
      const domainId = data.platformProvisionSitePreview?.result?.domainId;
      if (!domainId) return null;
      const domain = await client.platformDomain.findOne({ id: domainId, select: { hostname: true } }).unwrap();
      return domain.platformDomain?.hostname ?? null;
    },
    async setPreview({ siteId, name, commitId }) {
      await client.mutation
        .platformSetSitePreview(
          { input: { targetSiteId: siteId, targetName: name, targetCommitId: commitId } },
          { select: { result: true } },
        )
        .unwrap();
    },
  };
}

/** The manifest is a JSON column; the generated input types it as an open record. */
function manifestJson(manifest: ReleaseManifest): Record<string, unknown> {
  return { ...manifest };
}

function toRelease(row: ReleaseResult | null | undefined): SiteReleaseRow | null {
  if (!row) return null;
  return {
    id: row.id,
    commitId: row.commitId ?? null,
    storeId: row.storeId ?? null,
    manifest: (row.manifest as ReleaseManifest | null | undefined) ?? null,
  };
}

function toTickets(rows: UploadRow[] | null | undefined): SiteFileUploadTicket[] | null {
  if (!rows) return null;
  return rows.map((row) => ({
    uploadUrl: row.uploadUrl ?? null,
    uploadHeaders: (row.uploadHeaders as Record<string, string> | null | undefined) ?? null,
    fileId: row.fileId ?? null,
    key: row.key ?? null,
    logicalKey: row.logicalKey,
    deduplicated: row.deduplicated,
    pending: row.pending ?? null,
  }));
}
