/**
 * Builds the example site and deploys it as a release.
 *
 * ```bash
 * CONSTRUCTIVE_API_URL=$PUBLISHED_API_URL \
 * CONSTRUCTIVE_STORAGE_URL=$PUBLISHED_STORAGE_URL \
 * CONSTRUCTIVE_TOKEN=$TOKEN \
 * SITE_ID=... DATABASE_ID=... \
 * PREVIEW=play pnpm deploy
 * ```
 *
 * Nothing here is example-specific except the build step: the same twenty
 * lines are what a CI job or an admin UI runs.
 */

import { api as constructiveApi, storage as constructiveStorage } from '@constructive-io/sdk';
import { type DeployProgress, deploySite } from '@constructive-io/site-deploy';
import { join } from 'path';

import { buildSite } from './ssg';

function authHeaders(token?: string): Record<string, string> {
  return token ? { authorization: `Bearer ${token}` } : {};
}

/** Generated client for the published tenant API: releases, previews and the site pointer. */
export function createApiClient(endpoint: string, token?: string) {
  return constructiveApi.createClient({ endpoint, headers: authHeaders(token) });
}

/** Generated client for the published storage API: upload tickets and confirmation. */
export function createStorageClient(endpoint: string, token?: string) {
  return constructiveStorage.createClient({ endpoint, headers: authHeaders(token) });
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function logProgress(event: DeployProgress): void {
  switch (event.type) {
  case 'diffed':
    console.log(
      `diffed ${event.files} files: ${event.toUpload} to upload, ${event.skipped} already stored`,
    );
    break;
  case 'uploaded':
    console.log(`uploaded ${event.path} (${event.done}/${event.total})`);
    break;
  case 'manifest':
    console.log(`${event.created ? 'created' : 'updated'} release → commit ${event.commitId}`);
    break;
  case 'preview':
    console.log(`preview ${event.name} → ${event.url ?? event.commitId}`);
    break;
  case 'published':
    console.log(`published ${event.commitId}`);
    break;
  default:
    break;
  }
}

async function main(): Promise<void> {
  const root = join(__dirname, '..');
  const dist = join(root, 'dist-site');
  const files = await buildSite(join(root, 'content'), dist, { banner: process.env.BANNER });
  console.log(`built ${files.length} files into ${dist}`);

  const api = createApiClient(required('CONSTRUCTIVE_API_URL'), process.env.CONSTRUCTIVE_TOKEN);
  const uploadApi = createStorageClient(required('CONSTRUCTIVE_STORAGE_URL'), process.env.CONSTRUCTIVE_TOKEN);
  const result = await deploySite({
    api,
    uploadApi,
    siteId: required('SITE_ID'),
    databaseId: process.env.DATABASE_ID,
    source: dist,
    preview: process.env.PREVIEW,
    previewApex: process.env.PREVIEW_APEX,
    publish: process.env.PUBLISH === '1',
    onProgress: logProgress,
  });

  console.log(
    `release ${result.commitId}: ${result.files} files, ${result.uploaded} uploaded, ` +
      `${result.skipped} deduplicated, published=${result.published}`,
  );
  if (result.previewUrl) console.log(`preview URL: ${result.previewUrl}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
