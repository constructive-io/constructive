# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

## [0.35.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.35.0...@constructive-io/bucket-provisioner@0.35.1) (2027-01-01)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.35.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.34.3...@constructive-io/bucket-provisioner@0.35.0) (2026-12-29)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.34.3](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.34.2...@constructive-io/bucket-provisioner@0.34.3) (2026-12-29)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.34.2](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.34.1...@constructive-io/bucket-provisioner@0.34.2) (2026-12-26)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.34.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.34.0...@constructive-io/bucket-provisioner@0.34.1) (2026-12-25)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.34.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.33.4...@constructive-io/bucket-provisioner@0.34.0) (2026-12-25)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.33.4](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.33.3...@constructive-io/bucket-provisioner@0.33.4) (2026-12-23)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.33.3](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.33.2...@constructive-io/bucket-provisioner@0.33.3) (2026-12-04)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.33.2](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.33.1...@constructive-io/bucket-provisioner@0.33.2) (2026-12-02)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.33.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.33.0...@constructive-io/bucket-provisioner@0.33.1) (2026-11-23)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.33.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.32.0...@constructive-io/bucket-provisioner@0.33.0) (2026-11-11)

### Bug Fixes

- **bucket-provisioner:** keep a bucket's existing tags when claiming it ([57e19d5](https://github.com/constructive-io/constructive/commit/57e19d58fc54c979f0ff46298489396000d496fa))

### Features

- **bucket-provisioner:** one physical bucket per logical bucket ([de5168d](https://github.com/constructive-io/constructive/commit/de5168d64cfc5bd1aca9ede1ebca715bcc2a029c))
- **uploads:** bind presigned PUT URLs to the file row (x-amz-meta-upload-id) and return uploadHeaders ([7a879d3](https://github.com/constructive-io/constructive/commit/7a879d3840bb1cbea7829652678fd31ae72c6ead))

# [0.32.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.31.0...@constructive-io/bucket-provisioner@0.32.0) (2026-11-10)

### Features

- **uploads:** bind presigned PUT URLs to the file's SHA-256 checksum ([8df8ea6](https://github.com/constructive-io/constructive/commit/8df8ea64be5fb97ac29223ba32e35c0e507fea94))

# [0.31.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.30.1...@constructive-io/bucket-provisioner@0.31.0) (2026-10-14)

### Bug Fixes

- **storage:** invalidate schema metadata and allow private download CORS ([770f892](https://github.com/constructive-io/constructive/commit/770f892e5551245b738e3780942cb78aec6d138b))

## [0.30.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.30.0...@constructive-io/bucket-provisioner@0.30.1) (2026-10-14)

### Bug Fixes

- **storage:** re-read unreconciled buckets, expire cache entries on TTL, converge bucket CORS and stop swallowing S3 errors by message text ([6d61ab4](https://github.com/constructive-io/constructive/commit/6d61ab46dde25a4f4bac786a8f331962e99fe8e5))

# [0.30.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.29.0...@constructive-io/bucket-provisioner@0.30.0) (2026-10-13)

### Features

- **storage:** storage coordinates come only from storage_module; STORAGE_* credentials are the only env ([44c4516](https://github.com/constructive-io/constructive/commit/44c4516f347e7021067914f1148ebd87cb2131fb))

# [0.29.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.28.1...@constructive-io/bucket-provisioner@0.29.0) (2026-09-17)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.28.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.28.0...@constructive-io/bucket-provisioner@0.28.1) (2026-09-15)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.28.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.27.0...@constructive-io/bucket-provisioner@0.28.0) (2026-09-01)

### Features

- **storage:** add RustFS as an S3-compatible object store option ([e181767](https://github.com/constructive-io/constructive/commit/e181767e43783ac15a069ab991bb923c9e4630d9))

# [0.27.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.26.0...@constructive-io/bucket-provisioner@0.27.0) (2026-08-28)

### Features

- **storage:** make reconciler sole bucket minting driver ([e15c7b5](https://github.com/constructive-io/constructive/commit/e15c7b58e46490e157542874c07de0adb2d96479))

# [0.26.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.25.1...@constructive-io/bucket-provisioner@0.26.0) (2026-08-28)

### Features

- **bucket-provisioner:** name a bucket from its own identity, and allow no browser origin ([1e87ff2](https://github.com/constructive-io/constructive/commit/1e87ff2adda67f7bfb95841f256610c0ab58d01a))

## [0.25.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.25.0...@constructive-io/bucket-provisioner@0.25.1) (2026-08-27)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.25.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.24.1...@constructive-io/bucket-provisioner@0.25.0) (2026-08-18)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.24.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.24.0...@constructive-io/bucket-provisioner@0.24.1) (2026-08-14)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.24.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.23.3...@constructive-io/bucket-provisioner@0.24.0) (2026-08-02)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.23.3](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.23.2...@constructive-io/bucket-provisioner@0.23.3) (2026-08-01)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.23.2](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.23.1...@constructive-io/bucket-provisioner@0.23.2) (2026-07-31)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.23.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.23.0...@constructive-io/bucket-provisioner@0.23.1) (2026-07-31)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.23.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.22.1...@constructive-io/bucket-provisioner@0.23.0) (2026-07-31)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.22.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.22.0...@constructive-io/bucket-provisioner@0.22.1) (2026-07-30)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.22.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.21.0...@constructive-io/bucket-provisioner@0.22.0) (2026-07-29)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.21.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.20.0...@constructive-io/bucket-provisioner@0.21.0) (2026-07-29)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.20.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.19.0...@constructive-io/bucket-provisioner@0.20.0) (2026-07-28)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.19.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.18.1...@constructive-io/bucket-provisioner@0.19.0) (2026-07-28)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.18.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.18.0...@constructive-io/bucket-provisioner@0.18.1) (2026-07-28)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.18.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.17.0...@constructive-io/bucket-provisioner@0.18.0) (2026-07-27)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.17.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.16.0...@constructive-io/bucket-provisioner@0.17.0) (2026-07-27)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.16.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.15.2...@constructive-io/bucket-provisioner@0.16.0) (2026-07-27)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.15.2](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.15.1...@constructive-io/bucket-provisioner@0.15.2) (2026-07-26)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.15.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.15.0...@constructive-io/bucket-provisioner@0.15.1) (2026-07-26)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.15.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.14.0...@constructive-io/bucket-provisioner@0.15.0) (2026-07-26)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.14.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.13.1...@constructive-io/bucket-provisioner@0.14.0) (2026-07-12)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.13.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.13.0...@constructive-io/bucket-provisioner@0.13.1) (2026-07-11)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.13.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.12.0...@constructive-io/bucket-provisioner@0.13.0) (2026-06-28)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.12.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.11.2...@constructive-io/bucket-provisioner@0.12.0) (2026-05-30)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.11.2](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.11.1...@constructive-io/bucket-provisioner@0.11.2) (2026-05-29)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.11.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.11.0...@constructive-io/bucket-provisioner@0.11.1) (2026-05-21)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.11.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.10.1...@constructive-io/bucket-provisioner@0.11.0) (2026-05-14)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.10.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.10.0...@constructive-io/bucket-provisioner@0.10.1) (2026-05-11)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.10.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.9.0...@constructive-io/bucket-provisioner@0.10.0) (2026-05-11)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.9.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.8.0...@constructive-io/bucket-provisioner@0.9.0) (2026-05-08)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.8.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.7.0...@constructive-io/bucket-provisioner@0.8.0) (2026-05-08)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.7.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.6.0...@constructive-io/bucket-provisioner@0.7.0) (2026-05-06)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.6.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.5.0...@constructive-io/bucket-provisioner@0.6.0) (2026-05-04)

### Features

- remove confirmUpload from upload-client, simplify to 3-step flow ([9a9ffb1](https://github.com/constructive-io/constructive/commit/9a9ffb1bbab0060af8faf02fc5940830885c558c)), closes [constructive-db#996](https://github.com/constructive-db/issues/996)

# [0.5.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.4.1...@constructive-io/bucket-provisioner@0.5.0) (2026-04-30)

### Bug Fixes

- handle MissingContentMD5 error from MinIO edge-cicd in setLifecycleRules ([d8c66fb](https://github.com/constructive-io/constructive/commit/d8c66fb552ac7fa6b76b2ff7b96a6dc90428bcf9))

### Features

- graceful degradation for setBucketPolicy, enableVersioning, setLifecycleRules + MinIO integration tests ([975e1a1](https://github.com/constructive-io/constructive/commit/975e1a11c403bf73e4da76e68166a50f26d03ed8))

## [0.4.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.4.0...@constructive-io/bucket-provisioner@0.4.1) (2026-04-28)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

# [0.4.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.3.0...@constructive-io/bucket-provisioner@0.4.0) (2026-04-27)

### Features

- consolidate S3 client factory + presigned URL helpers into s3-utils ([cf436df](https://github.com/constructive-io/constructive/commit/cf436df711fb239c640a99655e0e1a572480feb7))

# [0.3.0](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.2.1...@constructive-io/bucket-provisioner@0.3.0) (2026-04-18)

**Note:** Version bump only for package @constructive-io/bucket-provisioner

## [0.2.1](https://github.com/constructive-io/constructive/compare/@constructive-io/bucket-provisioner@0.2.0...@constructive-io/bucket-provisioner@0.2.1) (2026-04-11)

### Bug Fixes

- gracefully skip PutBucketCors and DeleteBucketPolicy for S3-compatible backends ([c49d8f5](https://github.com/constructive-io/constructive/commit/c49d8f59c1f7de15ae67c8cc1bb7e3ac02d77fb9))
- gracefully skip PutPublicAccessBlock for S3-compatible backends that don't support it ([b9c2525](https://github.com/constructive-io/constructive/commit/b9c25253ae6867977c851de8c1af2b8e57ca95f6))

# 0.2.0 (2026-04-04)

### Features

- add @constructive-io/bucket-provisioner package — S3-compatible bucket provisioning library ([b68ad19](https://github.com/constructive-io/constructive/commit/b68ad19a87e745b8fd098a4fdffcf78e041a7943))
- add CORS management to bucket provisioner plugin ([e310889](https://github.com/constructive-io/constructive/commit/e3108898c0d78ad100401d3f064161cc840dbcba))
