import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GraphQLSDKConfigTarget } from '@constructive-io/graphql-codegen';

const SITE_UPLOAD_OPERATIONS = [
  /\buploadSiteFiles\s*\(/,
  /\buploadPlatformSiteFiles\s*\(/,
];

/**
 * Compose contracts implemented by the dedicated storage service with the
 * database-exported schema when that export does not include them.
 */
export function applySchemaOverlays(
  targets: Record<string, GraphQLSDKConfigTarget>
): () => void {
  const storage = targets.storage;
  if (!storage?.schemaFile) return () => undefined;

  const schema = fs.readFileSync(storage.schemaFile, 'utf8');
  const presentOperations = SITE_UPLOAD_OPERATIONS.filter((operation) =>
    operation.test(schema)
  );
  if (presentOperations.length === SITE_UPLOAD_OPERATIONS.length) {
    return () => undefined;
  }
  if (presentOperations.length > 0) {
    throw new Error(
      'Storage schema must define both site-upload operations or neither.'
    );
  }

  const overlayPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../schema-overlays/storage-site-uploads.graphql'
  );
  const overlay = fs.readFileSync(overlayPath, 'utf8');
  const temporaryDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'constructive-schema-')
  );
  const composedPath = path.join(temporaryDirectory, 'storage.graphql');
  fs.writeFileSync(composedPath, `${schema.trimEnd()}\n\n${overlay}`);
  storage.schemaFile = composedPath;

  return () => fs.rmSync(temporaryDirectory, { recursive: true, force: true });
}
