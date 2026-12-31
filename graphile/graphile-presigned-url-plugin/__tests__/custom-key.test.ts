/**
 * Unit tests for custom object-key validation.
 *
 * The rule being pinned is containment, not aesthetics: a key may look however a
 * build tool wants it to as long as it cannot escape the bucket's namespace or
 * mean something different to S3 than to the gateway serving it. A static export
 * puts its immutable assets under `_next/static/**`, so a leading underscore must
 * be accepted while the traversal guards stay in force.
 */

import { validateCustomKey } from '../src/custom-key';

describe('validateCustomKey', () => {
  it.each([
    '_next/static/chunks/main-abc123.js',
    '_next/static/css/app.css',
    '_headers',
    'index.html',
    'assets/img/logo.svg',
    'docs/v1.2.3/guide.pdf',
    'a',
    'my-file_name.v2.tar.gz',
    // Next.js segment-prefetch files of a static export.
    '__next.!KGFwcCk.__PAGE__.txt',
    'tools/__next.!KGFwcCk.tools.__PAGE__.txt',
    'sign-in/__next.!KGF1dGgp.sign-in.__PAGE__.txt',
    'tools/__next.!KGFwcCk.tools.$d$id.__PAGE__.txt',
    'inbox/__next.@modal.__PAGE__.txt',
  ])('accepts %s', (key) => {
    expect(validateCustomKey(key)).toBeNull();
  });

  it('accepts a key at the length limit and rejects one past it', () => {
    expect(validateCustomKey('a'.repeat(1024))).toBeNull();
    expect(validateCustomKey('a'.repeat(1025))).toMatch(/INVALID_KEY_LENGTH/);
  });

  it('rejects an empty key', () => {
    expect(validateCustomKey('')).toMatch(/INVALID_KEY_LENGTH/);
  });

  it.each(['../etc/passwd', 'assets/../../secret', '_next/../..'])(
    'rejects path traversal in %s',
    (key) => {
      expect(validateCustomKey(key)).toMatch(/path traversal/);
    },
  );

  it('rejects a leading slash', () => {
    expect(validateCustomKey('/_next/static/main.js')).toMatch(/leading slash/);
  });

  it('rejects NUL bytes', () => {
    expect(validateCustomKey('index.html\0.png')).toMatch(/null bytes/);
  });

  it.each([
    '-leading-hyphen.js',
    '.leading-dot.js',
    'has space.js',
    'has:colon.js',
    'has?query=1',
    'emoji-🚀.png',
    '!leading-bang.txt',
    '$leading-dollar.txt',
    '@leading-at.txt',
    'has#hash.txt',
    'has%25percent.txt',
  ])('rejects %s', (key) => {
    expect(validateCustomKey(key)).toMatch(/^INVALID_KEY:/);
  });

  // The `.versions/` suffix remains reserved in logical-key syntax;
  // physical storage isolation no longer depends on this validation.
  it.each(['photo.png.versions/secret.webp', 'a/b.versions/c/d.txt'])('rejects %s: the versions prefix is reserved', (key) => {
    expect(validateCustomKey(key)).toMatch(/reserved/);
  });

  it('accepts a key that only mentions versions', () => {
    expect(validateCustomKey('docs/versions/v1.versions.txt')).toBeNull();
  });
});

describe('validateCustomKey for site routes', () => {
  it.each([
    '.well-known/security.txt',
    '.well-known/acme-challenge/x',
    'docs/v1.2.html',
  ])('accepts %s', (key) => {
    expect(validateCustomKey(key, { siteRoute: true })).toBeNull();
  });

  it.each([
    '.git/config',
    'a/.env',
    '.well-known/.env',
    'a/.well-known/x',
    '.well-known/./x',
    '.well-known/../x',
    '.well-known',
    '.well-known/',
    '.well-known//x',
    '.well-known-extra/x',
    '.well-known/%2e/x',
  ])('rejects %s', (key) => {
    expect(validateCustomKey(key, { siteRoute: true })).toMatch(/^INVALID_KEY:/);
  });

  it('counts the .well-known/ prefix toward the full key length', () => {
    expect(validateCustomKey(`.well-known/${'a'.repeat(1012)}`, { siteRoute: true })).toBeNull();
    expect(validateCustomKey(`.well-known/${'a'.repeat(1013)}`, { siteRoute: true })).toMatch(/INVALID_KEY_LENGTH/);
  });

  it.each([
    '.well-known/constructive/config.json',
    '.well-known/Constructive/CONFIG.JSON',
    '.well-known/constructive//config.json',
    '.well-known/constructive/config.json/',
  ])('reserves %s for the gateway for all custom uploads', (key) => {
    expect(validateCustomKey(key, { siteRoute: true })).toMatch(/reserved/);
    expect(validateCustomKey(key, { siteRoute: false })).toMatch(/reserved/);
  });

  it('leaves generic custom keys unchanged', () => {
    expect(validateCustomKey('.well-known/security.txt')).toMatch(/^INVALID_KEY:/);
    expect(validateCustomKey('a/.env')).toBeNull();
  });
});
