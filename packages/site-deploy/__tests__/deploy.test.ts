import { deploySite, publishCommit } from '../src';
import type { DeployProgress, PutObject } from '../src/types';
import { DeployError } from '../src/types';
import { apiClient, createMockServer, failingPut, file, hashOf, storageClient } from './mock-api';

const base = {
  siteId: 'site-1',
  databaseId: 'db-1',
};

const build = [file('index.html', '<h1>home</h1>'), file('assets/app.js', 'console.log(1)')];

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('deploySite', () => {
  it('hashes the build, uploads the bytes and commits one manifest', async () => {
    const server = createMockServer();
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
    });

    expect(result).toMatchObject({
      commitId: 'commit-1',
      storeId: 'store-1',
      files: 2,
      uploaded: 2,
      skipped: 0,
      published: false,
      unchanged: false,
    });
    expect(result.manifest.files['index.html']).toEqual({
      hash: hashOf('<h1>home</h1>'),
      content_type: 'text/html; charset=utf-8',
      size: 13,
    });
    expect(server.puts).toHaveLength(2);
    expect(server.puts.find((put) => put.url.endsWith(hashOf('<h1>home</h1>')))?.headers).toEqual({
      'Content-Type': 'text/html; charset=utf-8',
      'x-amz-checksum-sha256': Buffer.from(hashOf('<h1>home</h1>'), 'hex').toString('base64'),
      'x-amz-meta-upload-id': `file-${hashOf('<h1>home</h1>').slice(0, 8)}`,
    });
    expect(server.countOf('createSiteRelease')).toBe(1);
    expect(server.countOf('updateSiteRelease')).toBe(0);
  });

  it('requests content-addressed uploads for the site without physical keys', async () => {
    const server = createMockServer();
    await deploySite({ ...base, api: server.api, uploadApi: server.uploadApi, putObject: server.putObject, source: build });

    const upload = server.firstCall('uploadSiteFiles') as any;
    expect(upload.input).toEqual({
      siteId: 'site-1',
      files: [
        { contentHash: hashOf('<h1>home</h1>'), contentType: 'text/html; charset=utf-8', size: 13, filename: 'index.html' },
        { contentHash: hashOf('console.log(1)'), contentType: 'text/javascript; charset=utf-8', size: 14, filename: 'app.js' },
      ],
    });
  });

  it('refuses to send requests if the upload API is omitted', async () => {
    const api = jest.fn();
    const options = { ...base, api, source: build };

    await expect(Reflect.apply(deploySite, undefined, [options]))
      .rejects.toThrow('deploySite requires uploadApi for the published storage endpoint.');
    expect(api).not.toHaveBeenCalled();
  });

  it('uses the supplied upload API for tickets and confirmation without sending release writes there', async () => {
    const storage = createMockServer();
    const site = createMockServer();
    await deploySite({ ...base, api: site.api, uploadApi: storage.uploadApi, putObject: storage.putObject, source: build });

    expect(storage.countOf('uploadSiteFiles')).toBeGreaterThan(1);
    expect(storage.countOf('createSiteRelease')).toBe(0);
    expect(site.countOf('uploadSiteFiles')).toBe(0);
    expect(site.countOf('createSiteRelease')).toBe(1);
  });

  it('patches the existing row on later deploys instead of creating a second one', async () => {
    const server = createMockServer({
      release: {
        id: 'release-1',
        commitId: 'commit-0',
        storeId: 'store-1',
        manifest: { files: {}, file_count: 0, total_bytes: 0 },
      },
    });
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
    });

    expect(server.countOf('createSiteRelease')).toBe(0);
    expect(server.countOf('updateSiteRelease')).toBe(1);
    expect(result.releaseId).toBe('release-1');
    // The trigger stamps a new commit on every manifest write.
    expect(result.commitId).toBe('commit-1');
  });

  it('requires a databaseId only for the first deploy', async () => {
    const server = createMockServer();
    await expect(
      deploySite({
        ...base,
        databaseId: undefined,
        api: server.api,
        uploadApi: server.uploadApi,
        putObject: server.putObject,
        source: build,
      }),
    ).rejects.toMatchObject({ code: 'MISSING_DATABASE_ID' });
    expect(server.countOf('createSiteRelease')).toBe(0);
  });

  it('skips bytes the server already has', async () => {
    const server = createMockServer({ existing: [hashOf('<h1>home</h1>')] });
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
    });

    expect(result).toMatchObject({ files: 2, uploaded: 1, skipped: 1 });
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].url).toContain(hashOf('console.log(1)'));
  });

  it('re-uploads only the changed file when one file changes', async () => {
    const server = createMockServer();
    await deploySite({ ...base, api: server.api, uploadApi: server.uploadApi, putObject: server.putObject, source: build });
    const afterFirst = server.puts.length;

    const changed = [file('index.html', '<h1>home v2</h1>'), build[1]];
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: changed,
    });

    expect(afterFirst).toBe(2);
    expect(result).toMatchObject({ uploaded: 1, skipped: 1 });
    expect(server.puts[2].url).toContain(hashOf('<h1>home v2</h1>'));
  });

  it('splits registration into batches the server will accept', async () => {
    const server = createMockServer();
    const many = Array.from({ length: 25 }, (_, i) => file(`page-${i}.html`, `page ${i}`));
    await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: many,
      batchSize: 10,
    });

    expect(server.calls.filter((call) => call.operation === 'uploadSiteFiles' &&
      !(call.variables.input as { checkOnly?: boolean }).checkOnly)).toHaveLength(3);
    expect(server.puts).toHaveLength(25);
  });

  it('publishes by moving the site pointer, after the manifest lands', async () => {
    const server = createMockServer();
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
      publish: true,
    });

    expect(result.published).toBe(true);
    expect(server.activeCommitId).toBe(result.commitId);
    expect(server.calls.map((c) => c.operation)).toEqual([
      'siteReleases',
      'uploadSiteFiles',
      'uploadSiteFiles',
      'createSiteRelease',
      'siteReleases',
      'updateSite',
    ]);
  });

  it('does not publish a release superseded while previewing it', async () => {
    const server = createMockServer();
    const firstPreviewed = deferred();
    const resumeFirst = deferred();
    const firstEvents: DeployProgress[] = [];
    const firstApi = apiClient(async (query, variables) => {
      const data = await server.execute(query, variables);
      if (data.setSitePreview) {
        firstPreviewed.resolve();
        await resumeFirst.promise;
      }
      return data;
    });
    const options = { ...base, putObject: server.putObject, publish: true };
    const first = deploySite({
      ...options,
      api: firstApi,
      uploadApi: server.uploadApi,
      source: build,
      preview: 'staging',
      onProgress: (event) => firstEvents.push(event),
    });

    await firstPreviewed.promise;
    try {
      const second = await deploySite({
        ...options,
        api: server.api,
        uploadApi: server.uploadApi,
        source: [file('index.html', '<h1>new home</h1>')],
      });
      expect(second).toMatchObject({ commitId: 'commit-2', published: true });
      expect(server.activeCommitId).toBe(second.commitId);
    } finally {
      resumeFirst.resolve();
    }

    await expect(first).resolves.toMatchObject({ commitId: 'commit-1', published: false });
    expect(firstEvents.some((event) => event.type === 'published')).toBe(false);
    expect(server.activeCommitId).toBe('commit-2');
    expect(server.countOf('updateSite')).toBe(1);
  });

  it('waits for activation before writing a new preview manifest for the same site', async () => {
    const server = createMockServer();
    const updating = deferred();
    const resume = deferred();
    const options = { ...base, api: server.api, uploadApi: server.uploadApi, putObject: server.putObject };
    const first = await deploySite({ ...options, source: build });
    const api = apiClient(async (query, variables) => {
      if (query.includes('updateSite(')) {
        updating.resolve();
        await resume.promise;
      }
      return server.execute(query, variables);
    });
    const publish = publishCommit(api, base.siteId, first.commitId, { onlyIfLatest: true });
    await updating.promise;
    const preview = deploySite({
      ...options,
      source: [file('index.html', '<h1>new home</h1>')],
      preview: 'staging',
    });

    await new Promise<void>((resolve) => setImmediate(resolve));
    resume.resolve();
    await Promise.all([publish, preview]);

    const writes = server.calls.map(({ operation }) => operation)
      .filter((operation) => operation === 'updateSite' || operation === 'updateSiteRelease');
    expect(writes).toEqual(['updateSite', 'updateSiteRelease']);
    expect(server.activeCommitId).toBe(first.commitId);
  });

  it('points a preview ref at the new commit and returns its hostname', async () => {
    const server = createMockServer();
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
      preview: 'pr-42',
      previewApex: 'preview.test',
    });

    expect(server.previewRefs['pr-42']).toBe(result.commitId);
    expect(result.previewUrl).toBe('https://pr-42--docs.preview.test');
    expect(result.published).toBe(false);
  });

  it('moves an existing ref without provisioning when no apex is given', async () => {
    const server = createMockServer();
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
      preview: 'staging',
    });

    expect(server.countOf('setSitePreview')).toBe(1);
    expect(server.countOf('provisionSitePreview')).toBe(0);
    expect(result.previewUrl).toBeNull();
  });

  it('rejects a preview name that cannot be a hostname label', async () => {
    const server = createMockServer();
    await expect(
      deploySite({
        ...base,
        api: server.api,
        uploadApi: server.uploadApi,
        putObject: server.putObject,
        source: build,
        preview: 'Feature/One',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PREVIEW_NAME' });
    expect(server.calls).toHaveLength(0);
  });

  it('never writes a manifest after an upload failure', async () => {
    const server = createMockServer();
    await expect(
      deploySite({ ...base, api: server.api, uploadApi: server.uploadApi, putObject: failingPut, source: build, retries: 0 }),
    ).rejects.toMatchObject({ code: 'UPLOAD_FAILED' });

    expect(server.countOf('createSiteRelease')).toBe(0);
    expect(server.release).toBeNull();
    expect(server.activeCommitId).toBeNull();
  });

  it('refuses to upload a file the server returned no signed headers for', async () => {
    const server = createMockServer();
    const unsigned = storageClient(async (query, variables) => {
      const data = await server.execute(query, variables);
      for (const result of (data.uploadSiteFiles as any)?.files ?? []) result.uploadHeaders = null;
      return data;
    });
    await expect(
      deploySite({ ...base, api: server.api, uploadApi: unsigned, putObject: server.putObject, source: build }),
    ).rejects.toMatchObject({ code: 'UPLOAD_FAILED' });
    expect(server.puts).toHaveLength(0);
    expect(server.countOf('createSiteRelease')).toBe(0);
  });

  it('retries a transient upload failure before giving up', async () => {
    const server = createMockServer();
    let attempts = 0;
    const flaky: PutObject = async (url, body, contentType, signal, contentHash, headers) => {
      attempts += 1;
      if (attempts === 1) throw new Error('502 bad gateway');
      await server.putObject(url, body, contentType, signal, contentHash, headers);
    };

    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: flaky,
      source: [build[0]],
      retries: 2,
    });

    expect(attempts).toBe(2);
    expect(result.uploaded).toBe(1);
  });

  it('fails before uploading when the server returns a fixed CAS object key', async () => {
    const server = createMockServer({ corruptKeyFor: 'index.html' });
    await expect(
      deploySite({ ...base, api: server.api, uploadApi: server.uploadApi, putObject: server.putObject, source: build }),
    ).rejects.toMatchObject({ code: 'KEY_MISMATCH' });

    expect(server.puts).toHaveLength(0);
    expect(server.countOf('createSiteRelease')).toBe(0);
  });

  it('leaves the release usable when publishing fails', async () => {
    const server = createMockServer({ failOn: { updateSite: new Error('permission denied') } });
    await expect(
      deploySite({
        ...base,
        api: server.api,
        uploadApi: server.uploadApi,
        putObject: server.putObject,
        source: build,
        publish: true,
      }),
    ).rejects.toMatchObject({ code: 'PUBLISH_FAILED' });

    // The commit exists and can be published on a retry.
    expect(server.release?.commitId).toBe('commit-1');
    expect(server.activeCommitId).toBeNull();
  });

  it('surfaces a release row that came back without versioning', async () => {
    const server = createMockServer();
    const api = apiClient(async (query, variables) => {
      const data = await server.execute(query, variables);
      if (data.createSiteRelease) {
        return { createSiteRelease: { siteRelease: { id: 'release-1' } } };
      }
      return data;
    });

    await expect(
      deploySite({ ...base, api, uploadApi: server.uploadApi, putObject: server.putObject, source: build }),
    ).rejects.toMatchObject({ code: 'RELEASE_NOT_VERSIONED' });
  });

  it('reuses the live release when nothing changed and skipIfUnchanged is set', async () => {
    const server = createMockServer();
    const first = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
    });

    const second = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
      skipIfUnchanged: true,
    });

    expect(second).toMatchObject({
      commitId: first.commitId,
      unchanged: true,
      uploaded: 0,
      skipped: 2,
    });
    expect(server.countOf('updateSiteRelease')).toBe(0);
    expect(server.countOf('uploadSiteFiles')).toBe(2);
  });

  it('commits again when the tree changed even with skipIfUnchanged', async () => {
    const server = createMockServer();
    await deploySite({ ...base, api: server.api, uploadApi: server.uploadApi, putObject: server.putObject, source: build });
    const second = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: [file('index.html', 'changed'), build[1]],
      skipIfUnchanged: true,
    });

    expect(second.unchanged).toBe(false);
    expect(second.commitId).toBe('commit-2');
  });

  it('writes nothing on a dry run', async () => {
    const server = createMockServer();
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
      dryRun: true,
    });

    expect(result.files).toBe(2);
    expect(server.puts).toHaveLength(0);
    expect(server.release).toBeNull();
    expect(server.firstCall('uploadSiteFiles')).toMatchObject({ input: { checkOnly: true } });
  });

  it('skips ignored paths', async () => {
    const server = createMockServer();
    const result = await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: [...build, file('stats.json', '{}')],
      ignore: (path) => path === 'stats.json',
    });

    expect(Object.keys(result.manifest.files)).toEqual(['index.html', 'assets/app.js']);
  });

  it('emits progress for every stage', async () => {
    const server = createMockServer();
    const events: DeployProgress[] = [];
    await deploySite({
      ...base,
      api: server.api,
      uploadApi: server.uploadApi,
      putObject: server.putObject,
      source: build,
      publish: true,
      preview: 'pr-42',
      previewApex: 'preview.test',
      onProgress: (event) => events.push(event),
    });

    expect(events.map((event) => event.type)).toEqual([
      'hashed',
      'hashed',
      'diffed',
      'uploaded',
      'uploaded',
      'manifest',
      'preview',
      'published',
    ]);
  });

  it('stops when the caller aborts', async () => {
    const server = createMockServer();
    const controller = new AbortController();
    controller.abort();

    await expect(
      deploySite({
        ...base,
        api: server.api,
        uploadApi: server.uploadApi,
        putObject: server.putObject,
        source: build,
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(DeployError);
    expect(server.calls).toHaveLength(0);
  });

  it('does not write the manifest when aborted during the final status request', async () => {
    const server = createMockServer();
    const controller = new AbortController();
    const api = storageClient(async (query, variables) => {
      const response = await server.execute(query, variables);
      if ((variables.input as { checkOnly?: boolean } | undefined)?.checkOnly) {
        controller.abort();
      }
      return response;
    });

    await expect(deploySite({
      ...base, api: server.api, uploadApi: api, putObject: server.putObject, source: build, signal: controller.signal, publish: true,
    })).rejects.toMatchObject({ code: 'ABORTED' });
    expect(server.puts).toHaveLength(build.length);
    expect(server.release).toBeNull();
    expect(server.activeCommitId).toBeNull();
  });

  it('does not activate the release when aborted during the latest-release check', async () => {
    const server = createMockServer();
    const controller = new AbortController();
    const api = apiClient(async (query, variables) => {
      const response = await server.execute(query, variables);
      if (response.siteReleases && server.release) controller.abort();
      return response;
    });

    await expect(deploySite({
      ...base, api, uploadApi: server.uploadApi, putObject: server.putObject, source: build, signal: controller.signal, publish: true,
    })).rejects.toMatchObject({ name: 'DeployError', code: 'ABORTED' });
    expect(server.release?.commitId).toBe('commit-1');
    expect(server.countOf('updateSite')).toBe(0);
    expect(server.activeCommitId).toBeNull();
  });

  it('talks to the platform surface when asked', async () => {
    const server = createMockServer();
    const seen: string[] = [];
    const api = apiClient(async (query) => {
      seen.push(query);
      throw new Error('stop');
    });

    await expect(
      deploySite({
        ...base,
        api,
        uploadApi: server.uploadApi,
        putObject: server.putObject,
        source: build,
        scope: 'platform',
      }),
    ).rejects.toThrow('stop');
    expect(seen[0]).toContain('platformSiteReleases');
  });
});

describe('publishCommit', () => {

  it('skips a stale commit in latest-only mode but allows explicit rollback', async () => {
    const server = createMockServer();
    const options = { ...base, api: server.api, uploadApi: server.uploadApi, putObject: server.putObject };
    const first = await deploySite({ ...options, source: build });
    const second = await deploySite({
      ...options,
      source: [file('index.html', '<h1>new home</h1>')],
      publish: true,
    });

    await expect(publishCommit(server.api, base.siteId, first.commitId, { onlyIfLatest: true }))
      .resolves.toBeUndefined();
    expect(server.activeCommitId).toBe(second.commitId);
    expect(server.countOf('updateSite')).toBe(1);

    await expect(publishCommit(server.api, base.siteId, first.commitId)).resolves.toBeUndefined();
    expect(server.activeCommitId).toBe(first.commitId);
  });

  it('waits for an in-flight activation before checking a second activation for the same site', async () => {
    const server = createMockServer();
    const updating = deferred();
    const resume = deferred();
    const api = apiClient(async (query, variables) => {
      if (query.includes('updateSite(')) {
        updating.resolve();
        await resume.promise;
      }
      return server.execute(query, variables);
    });
    const first = publishCommit(api, base.siteId, 'commit-1', { onlyIfLatest: true });
    await updating.promise;
    const second = publishCommit(server.api, base.siteId, 'commit-2', { onlyIfLatest: true });

    await new Promise<void>((resolve) => setImmediate(resolve));
    resume.resolve();
    await Promise.all([first, second]);

    expect(server.calls.map((call) => call.operation)).toEqual([
      'siteReleases',
      'updateSite',
      'siteReleases',
      'updateSite',
    ]);
    expect(server.activeCommitId).toBe('commit-2');
  });

  it('rejects a failed latest-release check without blocking the next activation', async () => {
    const failure = new Error('permission denied');
    const server = createMockServer({ failOn: { siteReleases: failure } });
    const options = { onlyIfLatest: true };
    const first = publishCommit(server.api, base.siteId, 'commit-1', options);
    const retry = publishCommit(server.api, base.siteId, 'commit-2', options);

    await expect(first).rejects.toMatchObject({ code: 'PUBLISH_FAILED', cause: failure });
    await expect(retry).resolves.toBeUndefined();
    expect(server.countOf('updateSite')).toBe(1);
    expect(server.activeCommitId).toBe('commit-2');
  });
});

describe('platform scope', () => {
  it('deploys, previews and publishes through the platform-prefixed operations', async () => {
    const storage = createMockServer();
    const site = createMockServer();
    const platformBase = { siteId: base.siteId };
    const result = await deploySite({
      ...platformBase,
      scope: 'platform',
      api: site.api,
      uploadApi: storage.uploadApi,
      putObject: storage.putObject,
      source: build,
      publish: true,
      preview: 'staging',
      previewApex: 'example.com',
    });

    expect(result).toMatchObject({ published: true, previewUrl: 'https://staging--docs.example.com' });
    expect(new Set(storage.calls.map((call) => call.operation))).toEqual(new Set(['uploadPlatformSiteFiles']));
    expect(site.calls.map((call) => call.operation)).toEqual([
      'platformSiteReleases',
      'createPlatformSiteRelease',
      'platformProvisionSitePreview',
      'platformDomains',
      'platformSiteReleases',
      'updatePlatformSite',
    ]);
    expect(site.activeCommitId).toBe(result.commitId);
    expect(site.firstCall('createPlatformSiteRelease')).toMatchObject({
      input: { platformSiteRelease: { siteId: base.siteId } },
    });
    expect(
      (site.firstCall('createPlatformSiteRelease') as any).input.platformSiteRelease,
    ).not.toHaveProperty('databaseId');

    await deploySite({
      ...base,
      scope: 'platform',
      api: site.api,
      uploadApi: storage.uploadApi,
      putObject: storage.putObject,
      source: [file('index.html', '<h1>next</h1>')],
      preview: 'staging',
    });
    expect(site.countOf('updatePlatformSiteRelease')).toBe(1);
    expect(site.countOf('platformSetSitePreview')).toBe(1);
  });

  it('rolls back through updatePlatformSite', async () => {
    const server = createMockServer();
    await publishCommit(server.api, base.siteId, 'commit-1', { scope: 'platform' });
    expect(server.calls.map((call) => call.operation)).toEqual(['updatePlatformSite']);
    expect(server.firstCall('updatePlatformSite')).toEqual({
      input: { id: base.siteId, platformSitePatch: { activeCommitId: 'commit-1' } },
    });
  });
});

describe('generated documents', () => {
  it('sends typed input variables and selects only what the deploy reads', async () => {
    const documents: Record<string, string> = {};
    const server = createMockServer();
    const record = (query: string, variables: Record<string, unknown>) => {
      documents[query.match(/\{\s*(\w+)\(/)[1]] = query;
      return server.execute(query, variables);
    };
    await deploySite({
      ...base,
      api: apiClient(record),
      uploadApi: storageClient(record),
      putObject: server.putObject,
      source: build,
      publish: true,
    });

    expect(documents.uploadSiteFiles).toContain('$input: UploadSiteFileBulkInput!');
    expect(documents.uploadSiteFiles).toContain('uploadHeaders');
    expect(documents.createSiteRelease).toContain('$input: CreateSiteReleaseInput!');
    expect(documents.updateSite).toContain('$input: UpdateSiteInput!');
    expect(server.firstCall('createSiteRelease')).toMatchObject({
      input: { siteRelease: { siteId: base.siteId, databaseId: base.databaseId } },
    });
  });
});
