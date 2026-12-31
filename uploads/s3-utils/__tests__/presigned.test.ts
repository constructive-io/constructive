/**
 * Tests for presigned URL helpers.
 *
 * These tests verify the function signatures and parameter handling.
 * Actual S3 integration is tested in the server-test suite.
 */

import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import {
  formatContentDisposition,
  headObject,
  presignGetUrl,
  presignPutUrl,
} from '../src/presigned';

// Mock the AWS SDK modules
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn().mockResolvedValue('https://mock-presigned-url.example.com'),
}));

const mockGetSignedUrl = getSignedUrl as jest.MockedFunction<typeof getSignedUrl>;

jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    PutObjectCommand: jest.fn().mockImplementation((params) => ({ input: params })),
    GetObjectCommand: jest.fn().mockImplementation((params) => ({ input: params })),
    HeadObjectCommand: jest.fn().mockImplementation((params) => ({ input: params })),
  };
});

const mockClient = {
  send: jest.fn(),
} as any;

describe('presignPutUrl', () => {
  it('generates a presigned PUT URL', async () => {
    const url = await presignPutUrl(mockClient, {
      bucket: 'test-bucket',
      key: 'uploads/photo.jpg',
      contentType: 'image/jpeg',
      contentLength: 102400,
    });
    expect(url).toBe('https://mock-presigned-url.example.com');
  });

  it('uses default expiresIn of 900 seconds', async () => {
    await presignPutUrl(mockClient, {
      bucket: 'test-bucket',
      key: 'test.txt',
      contentType: 'text/plain',
      contentLength: 100,
    });
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      mockClient,
      expect.anything(),
      { expiresIn: 900 },
    );
  });

  it('respects custom expiresIn', async () => {
    await presignPutUrl(mockClient, {
      bucket: 'test-bucket',
      key: 'test.txt',
      contentType: 'text/plain',
      contentLength: 100,
      expiresIn: 1800,
    });
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      mockClient,
      expect.anything(),
      { expiresIn: 1800 },
    );
  });
});

describe('presignGetUrl', () => {
  it('generates a presigned GET URL', async () => {
    const url = await presignGetUrl(mockClient, {
      bucket: 'test-bucket',
      key: 'uploads/photo.jpg',
    });
    expect(url).toBe('https://mock-presigned-url.example.com');
  });

  it('uses default expiresIn of 3600 seconds', async () => {
    await presignGetUrl(mockClient, {
      bucket: 'test-bucket',
      key: 'test.txt',
    });
    expect(mockGetSignedUrl).toHaveBeenCalledWith(
      mockClient,
      expect.anything(),
      { expiresIn: 3600 },
    );
  });

  it('sets RFC 6266 / RFC 5987 ResponseContentDisposition for non-ASCII filenames', async () => {
    const mockGetObjectCommand = GetObjectCommand as unknown as jest.Mock;
    mockGetObjectCommand.mockClear();

    await presignGetUrl(mockClient, {
      bucket: 'test-bucket',
      key: 'originals/abc',
      filename: 'Screenshot 2026-12-20 at 10.53.11\u202fPM.png',
    });

    expect(mockGetObjectCommand).toHaveBeenCalledWith({
      Bucket: 'test-bucket',
      Key: 'originals/abc',
      ResponseContentDisposition:
        'attachment; filename="Screenshot 2026-12-20 at 10.53.11 PM.png"; filename*=UTF-8\'\'Screenshot%202026-12-20%20at%2010.53.11%E2%80%AFPM.png',
    });
  });
});

describe('formatContentDisposition', () => {
  it('keeps plain ASCII filenames simple', () => {
    expect(formatContentDisposition('report-2026.pdf')).toBe(
      'attachment; filename="report-2026.pdf"',
    );
  });

  it('sanitizes quotes, backslashes, and control characters in ASCII filenames', () => {
    expect(formatContentDisposition('bad "name"\\file\r\n.txt')).toBe(
      'attachment; filename="bad _name__file__.txt"',
    );
  });

  it('formats macOS screenshot U+202F narrow no-break space as ASCII fallback + UTF-8 filename*', () => {
    const header = formatContentDisposition('Screenshot 2026-12-20 at 10.53.11\u202fPM.png');
    expect(header).toBe(
      'attachment; filename="Screenshot 2026-12-20 at 10.53.11 PM.png"; filename*=UTF-8\'\'Screenshot%202026-12-20%20at%2010.53.11%E2%80%AFPM.png',
    );
    // Every character must be printable US-ASCII (guaranteed ISO-8859-1 safe for S3).
    expect(/^[\x20-\x7e]+$/.test(header)).toBe(true);
  });

  it('formats accented, CJK, emoji, and RFC 5987 reserved characters safely', () => {
    const header = formatContentDisposition("café 报告 🎉 (1)'*.pdf");
    expect(header).toBe(
      'attachment; filename="caf_ __ __ (1)\'*.pdf"; filename*=UTF-8\'\'caf%C3%A9%20%E6%8A%A5%E5%91%8A%20%F0%9F%8E%89%20%281%29%27%2A.pdf',
    );
    expect(/^[\x20-\x7e]+$/.test(header)).toBe(true);
  });

  it('handles lone UTF-16 surrogates without throwing', () => {
    const header = formatContentDisposition('broken-\ud800-name.bin');
    expect(/^[\x20-\x7e]+$/.test(header)).toBe(true);
    expect(header).toContain('filename="broken-_-name.bin"');
    expect(header).toContain("filename*=UTF-8''broken-%EF%BF%BD-name.bin");
  });
});

describe('headObject', () => {
  beforeEach(() => {
    mockClient.send.mockReset();
  });

  it('returns metadata when object exists', async () => {
    mockClient.send.mockResolvedValue({
      ContentType: 'image/jpeg',
      ContentLength: 102400,
    });

    const result = await headObject(mockClient, 'test-bucket', 'photo.jpg');
    expect(result).toEqual({
      contentType: 'image/jpeg',
      contentLength: 102400,
    });
  });

  it('returns null when object does not exist (NotFound)', async () => {
    mockClient.send.mockRejectedValue(
      Object.assign(new Error('Not Found'), { name: 'NotFound' }),
    );

    const result = await headObject(mockClient, 'test-bucket', 'missing.jpg');
    expect(result).toBeNull();
  });

  it('returns null when object does not exist (404)', async () => {
    mockClient.send.mockRejectedValue(
      Object.assign(new Error('Not Found'), { $metadata: { httpStatusCode: 404 } }),
    );

    const result = await headObject(mockClient, 'test-bucket', 'missing.jpg');
    expect(result).toBeNull();
  });

  it('throws on other errors', async () => {
    mockClient.send.mockRejectedValue(new Error('Access Denied'));

    await expect(
      headObject(mockClient, 'test-bucket', 'secret.jpg'),
    ).rejects.toThrow('Access Denied');
  });
});
