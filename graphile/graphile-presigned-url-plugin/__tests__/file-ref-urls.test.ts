import { resolveFileDocument } from '../src/file-ref-urls';

const options = { credentials: { accessKeyId: 'test', secretAccessKey: 'test' } };
const externalUrl = 'https://vimeo.com/123?autoplay=1';
const fileId = '00000000-0000-0000-0000-000000000001';

describe('resolveFileDocument', () => {
  it.each([
    { url: externalUrl, provider: 'vimeo', mime: 'video/mp4', versions: [{ key: 'untrusted' }] },
    { url: 'http://example.com/image.png' },
    { id: undefined, url: externalUrl },
    { id: null, url: externalUrl },
    { id: '', url: externalUrl },
  ])('resolves an external URL without a file lookup (%j)', async (doc) => {
    const withPgClient = jest.fn();
    await expect(resolveFileDocument(options, withPgClient, {}, doc)).resolves.toEqual({ url: doc.url, versions: [] });
    expect(withPgClient).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    '',
    123,
    'not a URL',
    '/image.png',
    '//example.com/image.png',
    'https:example.com/image.png',
    'https:///example.com/image.png',
    'https://',
    'https://[invalid]',
    'javascript:alert(1)',
    'ftp://example.com/image.png',
    'data:text/plain,hello',
  ])('rejects an invalid or unsupported URL (%j)', async (url) => {
    await expect(resolveFileDocument(options, null, null, { url })).resolves.toBeNull();
  });

  it.each(['not-a-uuid', 0, false])('does not treat a malformed file ID as an external link (%j)', async (id) => {
    const withPgClient = jest.fn();
    await expect(resolveFileDocument(options, withPgClient, {}, { id, url: externalUrl })).resolves.toBeNull();
    expect(withPgClient).not.toHaveBeenCalled();
  });

  it.each([true, false])('uses the request-lane file row for a UUID, even with an external URL (visible: %s)', async (visible) => {
    const bucketId = '00000000-0000-0000-0000-000000000002';
    const key = 'source.png';
    const query = jest.fn(async ({ text }: { text: string; values?: unknown[] }) => {
      if (text.includes('set_config')) return { rows: [] };
      if (text.includes('current_database_id')) return { rows: [{ id: fileId }] };
      if (text.includes('function_resolution.storage_modules()')) return { rows: [{
        id: 'module', scope: 'database', key: 'default', buckets_schema: 'storage', buckets_table: 'buckets',
        files_schema: 'storage', files_table: 'files', private_schema: 'storage_private',
        public_url_prefix: 'https://cdn.example.com', provider: 's3', region: 'us-east-1',
      }] };
      if (text.includes('FROM storage.files')) return { rows: visible ? [{
        id: fileId, key, bucket_id: bucketId, status: 'uploaded', is_public: true,
      }] : [] };
      if (text.includes('buckets_physical_name')) return { rows: [{ physical_name: 'physical-bucket' }] };
      throw new Error(`Unexpected SQL: ${text}`);
    });
    const withPgClient = jest.fn(async (_settings, cb) =>
      cb({ withTransaction: (work: (tx: { query: typeof query }) => unknown) => work({ query }) }),
    );

    await expect(resolveFileDocument(options, withPgClient, { role: 'authenticated' }, {
      id: fileId, url: externalUrl, key: 'untrusted.png',
    })).resolves.toEqual(visible ? { url: `https://cdn.example.com/physical-bucket/${key}`, versions: [] } : null);
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('WHERE id = ANY($1::uuid[])'), values: [[fileId]],
    }));
  });
});
