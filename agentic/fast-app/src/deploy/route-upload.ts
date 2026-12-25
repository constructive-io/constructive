import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type {
  DeploySiteResult,
  ManifestEntry,
  ReleaseManifest,
  SiteDeployApiClient
} from '@constructive-io/site-deploy';

export type StaticFile = {
  /** POSIX-style path relative to the output dir; the served route key. */
  key: string;
  absPath: string;
  size: number;
  contentHash: string;
  contentType: string;
};

export type UploadFileInput = {
  contentHash: string;
  contentType: string;
  size: number;
  route: string;
  filename: string;
};

export type UploadFileTicket = {
  uploadUrl: string | null;
  uploadHeaders: Record<string, string> | null;
  fileId: string | null;
  key: string | null;
  logicalKey: string;
  deduplicated: boolean;
  pending: boolean | null;
};

export type UnconfirmedFile = { file: StaticFile; message: string };

const UPLOAD_BATCH_SIZE = 100;
const UPLOAD_WAVE_SIZE = 12;
const UPLOAD_CONCURRENCY = 2;
const CONFIRM_TIMEOUT_MS = 240_000;
const CONFIRM_STALL_MS = 90_000;
const CONFIRM_POLL_MS = 1_500;
const BUCKET_RECONCILE_TIMEOUT_MS = 90_000;
const BUCKET_RECONCILE_POLL_MS = 1_500;
const PUT_TIMEOUT_MS = 30_000;
const PUT_FLOOR_BYTES_PER_MS = 64;
const PUT_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 6_000, 8_000];

const UPLOAD_TICKET_SELECT = {
  files: {
    select: {
      uploadUrl: true,
      uploadHeaders: true,
      fileId: true,
      key: true,
      logicalKey: true,
      deduplicated: true,
      pending: true
    }
  }
} as const;

const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  map: 'application/json',
  webmanifest: 'application/manifest+json',
  xml: 'application/xml',
  txt: 'text/plain',
  md: 'text/markdown',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg'
};

export function contentTypeFor(key: string): string {
  const ext = path.posix.extname(key).slice(1).toLowerCase();
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

async function readStaticFile(absPath: string, key: string): Promise<StaticFile> {
  const bytes = await fs.readFile(absPath);
  return {
    key,
    absPath,
    size: bytes.length,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
    contentType: contentTypeFor(key)
  };
}

async function walkStaticDir(
  root: string,
  rel: string,
  files: StaticFile[],
  ignore?: (logicalPath: string) => boolean
): Promise<void> {
  const dir = path.join(root, rel);
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (ignore?.(entryRel)) continue;
    if (entry.isDirectory()) {
      await walkStaticDir(root, entryRel, files, ignore);
    } else if (entry.isFile()) {
      files.push(await readStaticFile(path.join(root, entryRel), entryRel));
    }
  }
}

export async function collectStaticFiles(
  outputDir: string,
  ignore?: (logicalPath: string) => boolean
): Promise<StaticFile[]> {
  const files: StaticFile[] = [];
  await walkStaticDir(outputDir, '', files, ignore);
  files.sort((a, b) => a.key.localeCompare(b.key));
  return files;
}

function toUploadInput(file: StaticFile): UploadFileInput {
  return {
    contentHash: file.contentHash,
    contentType: file.contentType,
    size: file.size,
    route: file.key,
    filename: file.key.split('/').pop() ?? file.key
  };
}

function toUploadTicket(row: {
  uploadUrl?: string | null;
  uploadHeaders?: Record<string, unknown> | null;
  fileId?: string | null;
  key?: string | null;
  logicalKey: string;
  deduplicated: boolean;
  pending?: boolean | null;
}): UploadFileTicket {
  return {
    uploadUrl: row.uploadUrl ?? null,
    uploadHeaders: (row.uploadHeaders as Record<string, string> | null | undefined) ?? null,
    fileId: row.fileId ?? null,
    key: row.key ?? null,
    logicalKey: row.logicalKey,
    deduplicated: row.deduplicated,
    pending: row.pending ?? null
  };
}

const KEY_REFUSED_CODES = new Set(['INVALID_KEY', 'INVALID_KEY_LENGTH']);

/**
 * The server's own error messages (`CODE: detail`). The generated client
 * throws one error carrying every GraphQL error of the response, so read the
 * list when it is there rather than the prefixed summary message.
 */
function serverMessages(err: unknown): string[] {
  if (!(err instanceof Error)) return [];
  const errors = (err as Error & { errors?: unknown }).errors;
  if (Array.isArray(errors)) {
    const messages = errors
      .map((entry) => (entry as { message?: unknown } | null)?.message)
      .filter((message): message is string => typeof message === 'string');
    if (messages.length) return messages;
  }
  return [err.message];
}

function isKeyRefusedError(err: unknown): boolean {
  return serverMessages(err).some((message) => KEY_REFUSED_CODES.has(message.split(':')[0]));
}

export function isBucketNotReconciledError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.message.includes('STORAGE_BUCKET_NOT_RECONCILED');
}

async function waitWhileBucketReconciles<T>(
  op: () => Promise<T>,
  options: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? BUCKET_RECONCILE_TIMEOUT_MS;
  const pollMs = options.pollMs ?? BUCKET_RECONCILE_POLL_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await op();
    } catch (err) {
      if (!isBucketNotReconciledError(err) || options.signal?.aborted || Date.now() >= deadline) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
}

async function requestTicketBatch(
  api: SiteDeployApiClient,
  siteId: string,
  files: StaticFile[],
  checkOnly?: boolean
): Promise<UploadFileTicket[]> {
  const tickets: UploadFileTicket[] = [];
  for (let i = 0; i < files.length; i += UPLOAD_BATCH_SIZE) {
    const batch = files.slice(i, i + UPLOAD_BATCH_SIZE).map(toUploadInput);
    const data = await api.mutation
      .uploadSiteFiles(
        { input: { siteId, files: batch, ...(checkOnly ? { checkOnly } : {}) } },
        { select: UPLOAD_TICKET_SELECT }
      )
      .unwrap();
    const returned = data.uploadSiteFiles?.files;
    if (!returned || returned.length !== batch.length) {
      throw new Error('uploadSiteFiles returned an unexpected number of file tickets.');
    }
    tickets.push(...returned.map(toUploadTicket));
  }
  return tickets;
}

async function findRefusedFiles(
  files: StaticFile[],
  check: (subset: StaticFile[]) => Promise<unknown>
): Promise<StaticFile[]> {
  try {
    await check(files);
    return [];
  } catch (err) {
    if (!isKeyRefusedError(err)) throw err;
    if (files.length === 1) return files;
  }
  const half = Math.ceil(files.length / 2);
  return [
    ...(await findRefusedFiles(files.slice(0, half), check)),
    ...(await findRefusedFiles(files.slice(half), check))
  ];
}

export async function requestRouteUploadTickets(
  api: SiteDeployApiClient,
  siteId: string,
  files: StaticFile[],
  checkOnly?: boolean,
  reconcileOptions?: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal }
): Promise<UploadFileTicket[]> {
  try {
    return await waitWhileBucketReconciles(
      () => requestTicketBatch(api, siteId, files, checkOnly),
      reconcileOptions
    );
  } catch (err) {
    if (!isKeyRefusedError(err)) throw err;
    const refused = await findRefusedFiles(files, (some) => requestTicketBatch(api, siteId, some, true));
    if (!refused.length) throw err;
    const [first, ...rest] = refused;
    const named = rest.length
      ? `"${first.key}" and ${rest.length} other ${rest.length === 1 ? 'file' : 'files'}`
      : `"${first.key}"`;
    throw new Error(
      `The site cannot serve ${named}: rename ${rest.length ? 'them' : 'it'} with letters, digits, "-", "_" or ".", then deploy again.`
    );
  }
}

export type PutRouteFile = (file: StaticFile, ticket: UploadFileTicket, signal?: AbortSignal) => Promise<void>;

class NonRetryablePutError extends Error {}

function isRetryablePutStatus(status: number, contentType: string, bodySnippet: string): boolean {
  if (status >= 500 || status === 429 || status === 408) return true;
  if (status === 404) {
    // An S3/RustFS XML NoSuchBucket error is permanent; a non-XML 404 from an
    // ingress or gateway during brief backend endpoint turnover is transient.
    const isS3Xml =
      contentType.includes('xml') &&
      (bodySnippet.includes('<Code>NoSuchBucket</Code>') || bodySnippet.includes('<Code>NoSuchKey</Code>'));
    return !isS3Xml;
  }
  return false;
}

export async function defaultPutRouteFile(
  file: StaticFile,
  ticket: UploadFileTicket,
  signal?: AbortSignal,
  options: { retryDelaysMs?: number[]; fetchImpl?: typeof fetch } = {}
): Promise<void> {
  if (!ticket.uploadUrl) return;
  const bytes = await fs.readFile(file.absPath);
  const timeoutMs = PUT_TIMEOUT_MS + Math.ceil(file.size / PUT_FLOOR_BYTES_PER_MS);
  const retryDelays = options.retryDelaysMs ?? PUT_RETRY_DELAYS_MS;
  const fetchFn = options.fetchImpl ?? fetch;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const res = await fetchFn(ticket.uploadUrl, {
        method: 'PUT',
        headers: ticket.uploadHeaders ?? { 'content-type': file.contentType },
        body: new Uint8Array(bytes),
        signal: combinedSignal
      });
      if (res.ok) return;
      const contentType = res.headers?.get?.('content-type') ?? '';
      const bodySnippet = await res.text().catch(() => '').then((t) => t.slice(0, 200));
      const message = `PUT ${file.key} failed with HTTP ${res.status}`;
      if (!isRetryablePutStatus(res.status, contentType, bodySnippet)) {
        throw new NonRetryablePutError(message);
      }
      lastError = new Error(message);
    } catch (err) {
      if (err instanceof NonRetryablePutError) throw err;
      if (signal?.aborted) throw err;
      lastError = timeout.aborted
        ? new Error(`Upload stalled for ${file.key}. Check your connection and retry.`)
        : err instanceof Error
          ? err
          : new Error(String(err));
    }
    if (attempt === retryDelays.length) throw lastError ?? new Error(`PUT ${file.key} failed`);
    await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
  }
  if (lastError) throw lastError;
}

export async function waitForUploadConfirmation(
  files: StaticFile[],
  options: {
    check: (waiting: StaticFile[]) => Promise<UploadFileTicket[]>;
    isCanceled?: () => boolean;
    timeoutMs?: number;
    stallMs?: number;
    pollMs?: number;
  }
): Promise<UnconfirmedFile[]> {
  const timeoutMs = options.timeoutMs ?? CONFIRM_TIMEOUT_MS;
  const stallMs = options.stallMs ?? CONFIRM_STALL_MS;
  const pollMs = options.pollMs ?? CONFIRM_POLL_MS;
  const deadline = Date.now() + timeoutMs;
  let lastConfirmedAt = Date.now();
  const unconfirmed: UnconfirmedFile[] = [];
  let waiting = files;

  while (waiting.length > 0) {
    if (options.isCanceled?.()) return [];
    const tickets: UploadFileTicket[] | null = await options
      .check(waiting)
      .catch((): UploadFileTicket[] | null => null);
    if (tickets) {
      waiting.forEach((file, i) => {
        if (!tickets[i]?.deduplicated && !tickets[i]?.pending) {
          unconfirmed.push({ file, message: 'The backend rejected the uploaded bytes.' });
        }
      });
      if (tickets.some((t: UploadFileTicket) => t?.deduplicated)) lastConfirmedAt = Date.now();
      waiting = waiting.filter((_, i) => Boolean(tickets[i]?.pending));
      if (waiting.length === 0) break;
    }
    if (Date.now() >= deadline || Date.now() - lastConfirmedAt >= stallMs) {
      const message = 'The backend did not confirm the upload in time.';
      return [...unconfirmed, ...waiting.map((file) => ({ file, message }))];
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return unconfirmed;
}

function buildManifest(files: StaticFile[]): { manifest: ReleaseManifest; digest: string } {
  const entries: Record<string, ManifestEntry> = {};
  let totalBytes = 0;
  const hasher = createHash('sha256');
  for (const file of files) {
    entries[file.key] = {
      hash: file.contentHash,
      content_type: file.contentType,
      size: file.size
    };
    totalBytes += file.size;
    hasher.update(`${file.key}:${file.contentHash}\n`);
  }
  return {
    manifest: {
      files: entries,
      file_count: files.length,
      total_bytes: totalBytes
    },
    digest: hasher.digest('hex').slice(0, 16)
  };
}

export type DeploySiteByRouteOptions = {
  /** Generated `api` client for the tenant data endpoint. */
  api: SiteDeployApiClient;
  siteId: string;
  outDir: string;
  dryRun?: boolean;
  ignore?: (logicalPath: string) => boolean;
  signal?: AbortSignal;
  putFile?: PutRouteFile;
  confirmTimeoutMs?: number;
  confirmStallMs?: number;
  confirmPollMs?: number;
  bucketReconcileTimeoutMs?: number;
  bucketReconcilePollMs?: number;
  waveSize?: number;
};

/**
 * Route-based static site deploy via `uploadSiteFiles` + presigned PUT + confirmation poll.
 * Used when the target site surface exposes route-based uploads without merkle `SiteRelease.commitId`.
 */
export async function deploySiteByRoute(options: DeploySiteByRouteOptions): Promise<DeploySiteResult> {
  const files = await collectStaticFiles(options.outDir, options.ignore);
  const { manifest, digest } = buildManifest(files);

  if (options.dryRun || files.length === 0) {
    return {
      commitId: digest,
      storeId: '',
      releaseId: '',
      manifest,
      files: files.length,
      uploaded: 0,
      skipped: files.length,
      bytesUploaded: 0,
      published: !options.dryRun,
      previewUrl: null,
      unchanged: true
    };
  }

  const put = options.putFile ?? defaultPutRouteFile;
  const waveSize = Math.max(1, Math.min(UPLOAD_BATCH_SIZE, options.waveSize ?? UPLOAD_WAVE_SIZE));
  let uploaded = 0;
  let skipped = 0;
  let bytesUploaded = 0;
  const uploadedKeys = new Set<string>();
  const pendingKeys = new Set<string>();
  const failures: Array<{ key: string; message: string }> = [];

  // Request tickets and PUT in small waves so each file's bytes land before its
  // backend confirmation job backs off or saturates object storage polling.
  for (let offset = 0; offset < files.length; offset += waveSize) {
    if (options.signal?.aborted) {
      throw new Error('Static site upload was canceled.');
    }
    const wave = files.slice(offset, offset + waveSize);
    const tickets = await requestRouteUploadTickets(options.api, options.siteId, wave, false, {
      timeoutMs: options.bucketReconcileTimeoutMs,
      pollMs: options.bucketReconcilePollMs,
      signal: options.signal
    });
    const ticketByKey = new Map(wave.map((file, i) => [file.key, tickets[i]]));
    const changed = wave.filter((file) => Boolean(ticketByKey.get(file.key)?.uploadUrl));
    skipped += wave.length - changed.length;
    for (const file of wave) {
      if (ticketByKey.get(file.key)?.pending) pendingKeys.add(file.key);
    }

    let cursor = 0;
    const workerCount = Math.min(UPLOAD_CONCURRENCY, Math.max(1, changed.length));
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (cursor < changed.length) {
          if (options.signal?.aborted) {
            throw new Error('Static site upload was canceled.');
          }
          const index = cursor;
          cursor += 1;
          const file = changed[index];
          const ticket = ticketByKey.get(file.key)!;
          try {
            await put(file, ticket, options.signal);
            uploaded += 1;
            bytesUploaded += file.size;
            uploadedKeys.add(file.key);
          } catch (err) {
            if (options.signal?.aborted) throw err;
            failures.push({ key: file.key, message: err instanceof Error ? err.message : String(err) });
          }
        }
      })
    );
  }

  const sent = files.filter((file) => uploadedKeys.has(file.key) || pendingKeys.has(file.key));
  if (sent.length > 0) {
    const unconfirmed = await waitForUploadConfirmation(sent, {
      check: (waiting) => requestRouteUploadTickets(options.api, options.siteId, waiting, true),
      isCanceled: () => Boolean(options.signal?.aborted),
      timeoutMs: options.confirmTimeoutMs,
      stallMs: options.confirmStallMs,
      pollMs: options.confirmPollMs
    });
    for (const item of unconfirmed) {
      if (uploadedKeys.has(item.file.key)) {
        uploaded -= 1;
        bytesUploaded -= item.file.size;
      }
      failures.push({ key: item.file.key, message: item.message });
    }
  }

  if (failures.length > 0) {
    const sample = failures
      .slice(0, 5)
      .map((f) => `${f.key}: ${f.message}`)
      .join('; ');
    const more = failures.length > 5 ? ` (+${failures.length - 5} more)` : '';
    throw new Error(`Static site upload failed for ${failures.length} file(s): ${sample}${more}`);
  }

  return {
    commitId: digest,
    storeId: '',
    releaseId: '',
    manifest,
    files: files.length,
    uploaded,
    skipped,
    bytesUploaded,
    published: true,
    previewUrl: null,
    unchanged: uploaded === 0
  };
}
