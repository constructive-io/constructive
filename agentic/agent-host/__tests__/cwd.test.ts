// The working directory a run gets, as real paths: `/tmp` is `/private/tmp` on
// macOS, and a requested folder must still be refused when a symlink inside the
// root points out of it.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'fs';
import os from 'os';
import path from 'path';

import { resolveHostCwd } from '../src';

describe('resolveHostCwd', () => {
  let base: string;
  beforeEach(() => {
    base = mkdtempSync(path.join(os.tmpdir(), 'agent-host-cwd-'));
  });
  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  it('returns the root when nothing is requested', () => {
    expect(resolveHostCwd(base, undefined)).toBe(realpathSync(base));
  });

  it('honours a folder inside the root', () => {
    mkdirSync(path.join(base, 'work'));
    expect(resolveHostCwd(base, 'work')).toBe(path.join(realpathSync(base), 'work'));
  });

  it('honours a folder that does not exist yet under the root', () => {
    expect(resolveHostCwd(base, path.join('not', 'yet'))).toBe(
      path.join(realpathSync(base), 'not', 'yet')
    );
  });

  it('honours a folder inside a symlinked root', () => {
    const real = path.join(base, 'real');
    mkdirSync(real);
    const link = path.join(base, 'link');
    symlinkSync(real, link);
    mkdirSync(path.join(real, 'work'));
    expect(resolveHostCwd(link, path.join(link, 'work'))).toBe(
      path.join(realpathSync(real), 'work')
    );
  });

  it('honours a folder inside the root whose name begins with two dots', () => {
    mkdirSync(path.join(base, '..cache'));
    expect(resolveHostCwd(base, '..cache')).toBe(path.join(realpathSync(base), '..cache'));
    expect(resolveHostCwd(base, path.join('..cache', 'work'))).toBe(
      path.join(realpathSync(base), '..cache', 'work')
    );
  });

  it('refuses a folder outside the root', () => {
    expect(() => resolveHostCwd(base, '../elsewhere')).toThrow(/outside the working directory/);
    expect(() => resolveHostCwd(base, path.join('work', '..', '..', 'elsewhere'))).toThrow(
      /outside the working directory/
    );
  });

  it('refuses a symlink inside the root that points out of it', () => {
    const outside = path.join(base, 'outside');
    mkdirSync(outside);
    const root = path.join(base, 'root');
    mkdirSync(root);
    symlinkSync(outside, path.join(root, 'escape'));
    expect(() => resolveHostCwd(root, 'escape')).toThrow(/outside the working directory/);
  });

  it('refuses a folder under a symlink inside the root that points out of it', () => {
    const outside = path.join(base, 'outside');
    mkdirSync(outside);
    const root = path.join(base, 'root');
    mkdirSync(root);
    symlinkSync(outside, path.join(root, 'escape'));
    expect(() => resolveHostCwd(root, path.join('escape', 'work'))).toThrow(
      /outside the working directory/
    );
  });

  it('refuses a dangling symlink inside the root that points out of it', () => {
    const root = path.join(base, 'root');
    mkdirSync(root);
    const target = path.join(base, 'outside', 'target');
    symlinkSync(target, path.join(root, 'dangling'));
    expect(() => resolveHostCwd(root, 'dangling')).toThrow(/outside the working directory/);
    expect(() => resolveHostCwd(root, path.join('dangling', 'x'))).toThrow(
      /outside the working directory/
    );
  });

  it('accepts a dangling symlink inside the root that points inside it', () => {
    const root = path.join(base, 'root');
    mkdirSync(root);
    symlinkSync('later', path.join(root, 'dangling'));
    expect(resolveHostCwd(root, 'dangling')).toBe(path.join(realpathSync(root), 'later'));
    expect(resolveHostCwd(root, path.join('dangling', 'x'))).toBe(
      path.join(realpathSync(root), 'later', 'x')
    );
  });

  it('refuses a symlink loop with a clear message', () => {
    const root = path.join(base, 'root');
    mkdirSync(root);
    symlinkSync('loop', path.join(root, 'loop'));
    expect(() => resolveHostCwd(root, 'loop')).toThrow(/too many levels of symbolic links/);
  });
});
