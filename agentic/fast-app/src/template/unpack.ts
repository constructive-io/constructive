import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

export type UnpackTarballOptions = {
  /** Optional expected lowercase hex SHA-256 of the compressed .tgz bytes. */
  expectedSha256?: string;
  /** Strip leading path components (defaults to 0). */
  stripComponents?: number;
};

export type UnpackTarballResult = {
  sha256: string;
  filesWritten: number;
  directoriesCreated: number;
};

const BLOCK = 512;

function readString(buf: Buffer, start: number, len: number): string {
  const slice = buf.subarray(start, start + len);
  const zero = slice.indexOf(0);
  return (zero === -1 ? slice : slice.subarray(0, zero)).toString('utf8');
}

function readOctal(buf: Buffer, start: number, len: number): number {
  const raw = readString(buf, start, len).trim();
  if (!raw) return 0;
  return parseInt(raw, 8);
}

function parsePaxHeaders(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  const text = data.toString('utf8');
  let i = 0;
  while (i < text.length) {
    const space = text.indexOf(' ', i);
    if (space === -1) break;
    const recordLen = Number(text.slice(i, space));
    if (!Number.isFinite(recordLen) || recordLen <= 0) break;
    const record = text.slice(space + 1, i + recordLen - 1);
    const eq = record.indexOf('=');
    if (eq !== -1) out[record.slice(0, eq)] = record.slice(eq + 1);
    i += recordLen;
  }
  return out;
}

function sanitizeEntryPath(rawPath: string, stripComponents: number): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Unsafe archive entry (absolute path): ${rawPath}`);
  }
  const parts = normalized.split('/').filter((segment) => segment.length > 0 && segment !== '.');
  for (const part of parts) {
    if (part === '..') {
      throw new Error(`Unsafe archive entry (path traversal): ${rawPath}`);
    }
  }
  const sliced = stripComponents > 0 ? parts.slice(stripComponents) : parts;
  if (sliced.length === 0) return null;
  return sliced.join('/');
}

/**
 * Pure-Node, security-hardened `.tgz` unpacker for pre-composed Option B app templates.
 * Rejects absolute paths, `..` traversal (zip-slip), symlinks (`2`), hardlinks (`1`),
 * and devices (`3`/`4`/`6`), and optionally verifies the archive SHA-256 before writing.
 */
export function unpackTemplateTarball(
  archivePath: string,
  destDir: string,
  options: UnpackTarballOptions = {}
): UnpackTarballResult {
  const compressed = readFileSync(archivePath);
  const sha256 = createHash('sha256').update(compressed).digest('hex');
  if (options.expectedSha256 && sha256 !== options.expectedSha256.toLowerCase()) {
    throw new Error(
      `Template archive SHA-256 mismatch for ${archivePath}: expected ${options.expectedSha256}, got ${sha256}`
    );
  }

  const tar = gunzipSync(compressed);
  const root = path.resolve(destDir);
  mkdirSync(root, { recursive: true });

  const strip = options.stripComponents ?? 0;
  let offset = 0;
  let paxNext: Record<string, string> | null = null;
  let gnuLongName: string | null = null;
  let filesWritten = 0;
  let directoriesCreated = 0;

  while (offset + BLOCK <= tar.length) {
    const header = tar.subarray(offset, offset + BLOCK);
    offset += BLOCK;

    if (header.every((byte) => byte === 0)) break;

    const typeflag = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
    const size = readOctal(header, 124, 12);
    const mode = readOctal(header, 100, 8);
    const prefix = readString(header, 345, 155);
    const nameField = readString(header, 0, 100);
    const rawName = gnuLongName ?? paxNext?.path ?? (prefix ? `${prefix}/${nameField}` : nameField);
    const data = tar.subarray(offset, offset + size);
    offset += Math.ceil(size / BLOCK) * BLOCK;

    if (typeflag === 'x') {
      paxNext = parsePaxHeaders(data);
      continue;
    }
    if (typeflag === 'g') {
      continue;
    }
    if (typeflag === 'L') {
      gnuLongName = data.toString('utf8').replace(/\0+$/, '');
      continue;
    }

    paxNext = null;
    gnuLongName = null;

    if (typeflag === '1' || typeflag === '2') {
      throw new Error(`Unsafe archive entry (symlink/hardlink refused): ${rawName}`);
    }
    if (typeflag === '3' || typeflag === '4' || typeflag === '6') {
      throw new Error(`Unsafe archive entry (special device refused): ${rawName}`);
    }

    const safeRel = sanitizeEntryPath(rawName, strip);
    if (!safeRel) continue;

    const target = path.resolve(root, safeRel);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error(`Unsafe archive entry (escapes target directory): ${rawName}`);
    }

    if (typeflag === '5') {
      mkdirSync(target, { recursive: true });
      directoriesCreated += 1;
      continue;
    }

    if (typeflag === '0') {
      mkdirSync(path.dirname(target), { recursive: true });
      const executable = (mode & 0o111) !== 0;
      writeFileSync(target, data, { mode: executable ? 0o755 : 0o644 });
      filesWritten += 1;
    }
  }

  return { sha256, filesWritten, directoriesCreated };
}
