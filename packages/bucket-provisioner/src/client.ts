import type { S3Client } from '@aws-sdk/client-s3';
import { createS3Client as createS3ClientFromUtils, S3ConfigError } from '@constructive-io/s3-utils';

import type { StorageConnectionConfig } from './types';
import type { ProvisionerErrorCode } from './types';
import { ProvisionerError } from './types';

/**
 * Create an S3Client from a storage connection config, reporting
 * S3ConfigError as ProvisionerError.
 */
export function createS3Client(config: StorageConnectionConfig): S3Client {
  try {
    return createS3ClientFromUtils(config);
  } catch (err) {
    if (err instanceof S3ConfigError) {
      throw new ProvisionerError(err.code as ProvisionerErrorCode, err.message);
    }
    throw err;
  }
}
