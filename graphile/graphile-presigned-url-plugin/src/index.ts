/**
 * Presigned URL Plugin for PostGraphile v5
 *
 * Provides per-table S3 storage middleware for PostGraphile v5:
 * - Upload fields on @storageBuckets types (requestUploadUrl, requestBulkUploadUrls)
 * - downloadUrl computed field on @storageFiles types
 *
 * @example
 * ```typescript
 * import { PresignedUrlPreset } from 'graphile-presigned-url-plugin';
 * const preset = {
 *   extends: [
 *     PresignedUrlPreset({
 *       credentials: () => ({
 *         accessKeyId: process.env.STORAGE_ACCESS_KEY_ID!,
 *         secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY!,
 *       }),
 *     }),
 *   ],
 * };
 * ```
 */

export { createBulkLimitPlugin } from './bulk-limit-field';
export { validateCustomKey } from './custom-key';
export type { ResolvedBucketCoordinate } from './default-bucket';
export { resolveDefaultBucket } from './default-bucket';
export { createDownloadUrlPlugin } from './download-url-field';
export { createFileArtifactPlugin } from './file-artifact-field';
export { buildFileProjection, type FileProjection } from './file-projection';
export {
  createFileRefUrlsPlugin,
  type FileVersion,
  isVersionKeyOf,
  ownVersions,
  pickUrl,
  type ResolvedFile,
} from './file-ref-urls';
export {
  assertBucketReconciled,
  resolveS3ForDatabase,
  StorageBucketNotReconciledError,
  StorageConnectionNotConfiguredError,
  StorageConnectionOverrideError,
} from './physical-bucket';
export { createPresignedUrlPlugin,PresignedUrlPlugin } from './plugin';
export { PresignedUrlPreset } from './preset';
export { describeS3Failure, s3FailureError } from './s3-failure';
export {
  CHECKSUM_SHA256_HEADER,
  checksumSha256Base64,
  copyS3Object,
  deleteS3Object,
  generatePresignedGetUrl,
  generatePresignedPutUrl,
  headObject,
  presignedPutHeaders,
  UPLOAD_ID_HEADER,
  UPLOAD_ID_METADATA_KEY,
} from './s3-signer';
export { clearBucketCache, clearStorageModuleCache, getBucketConfig, loadAllStorageModules,resolveStorageConfigFromCodec, resolveStorageModuleByFileId } from './storage-module-cache';
export type {
  BucketConfig,
  PresignedUrlPluginOptions,
  RequestUploadUrlInput,
  RequestUploadUrlPayload,
  S3Config,
  StorageCredentials,
  StorageModuleConfig,
} from './types';
export { type WithPgClient, withRequestPgClient } from 'graphile-plugin-utils';
