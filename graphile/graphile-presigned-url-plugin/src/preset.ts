/**
 * PostGraphile v5 Presigned URL Preset
 *
 * Provides a convenient preset for including presigned URL upload support
 * in PostGraphile. Combines the main mutation plugin (requestUploadUrl)
 * with the downloadUrl and artifact(kind) field plugins.
 */

import type { GraphileConfig } from 'graphile-config';

import { createBulkLimitPlugin } from './bulk-limit-field';
import { createDownloadUrlPlugin } from './download-url-field';
import { createFileArtifactPlugin } from './file-artifact-field';
import { createFileRefUrlsPlugin } from './file-ref-urls';
import { createPresignedUrlPlugin } from './plugin';
import type { PresignedUrlPluginOptions } from './types';

/**
 * Creates a preset that includes the presigned URL plugins with the given options.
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
export function PresignedUrlPreset(
  options: PresignedUrlPluginOptions,
): GraphileConfig.Preset {
  return {
    plugins: [
      createPresignedUrlPlugin(options),
      createDownloadUrlPlugin(options),
      createFileRefUrlsPlugin(options),
      createFileArtifactPlugin(),
      createBulkLimitPlugin(),
    ],
  };
}

export default PresignedUrlPreset;
