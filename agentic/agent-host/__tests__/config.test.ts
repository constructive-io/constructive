import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

import {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  DEFAULT_HOST_CONFIG,
  defaultHostConfigPath,
  HOST_CONFIG_FILE,
  loadHostConfig,
  parseHostConfig,
  resolveHostCwd
} from '../src';

describe('host config', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'agent-host-config-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('lives beside the CLI config by default', () => {
    expect(path.basename(defaultHostConfigPath())).toBe(HOST_CONFIG_FILE);
    expect(path.dirname(defaultHostConfigPath())).toMatch(/config$/);
  });

  it('is optional at the default path and required at an explicit one', () => {
    const missing = path.join(dir, HOST_CONFIG_FILE);
    expect(loadHostConfig(missing, { explicit: false })).toEqual(DEFAULT_HOST_CONFIG);
    expect(() => loadHostConfig(missing, { explicit: true })).toThrow(/cannot read/);
  });

  it('parses the fields it knows and refuses the ones it cannot read', () => {
    const file = path.join(dir, HOST_CONFIG_FILE);
    writeFileSync(
      file,
      JSON.stringify({
        context: 'work',
        agentDir: '/home/me/.pi',
        gate: { rules: [{ tool: 'read', decision: 'allow' }], defaultDecision: 'ask' },
        approvals: { timeoutMs: 1000, onTimeout: 'allow', intervalMs: 50 }
      })
    );
    expect(loadHostConfig(file, { explicit: true })).toEqual({
      context: 'work',
      agentDir: '/home/me/.pi',
      gate: { rules: [{ tool: 'read', decision: 'allow' }], defaultDecision: 'ask' },
      approvals: { timeoutMs: 1000, onTimeout: 'allow', intervalMs: 50 }
    });

    writeFileSync(file, '{not json');
    expect(() => loadHostConfig(file, { explicit: false })).toThrow(/not valid JSON/);
  });

  it('defaults to asking about everything with a five-minute deadline that denies', () => {
    expect(parseHostConfig({})).toEqual({
      gate: {},
      approvals: { timeoutMs: DEFAULT_APPROVAL_TIMEOUT_MS, onTimeout: 'deny' }
    });
  });

  it.each([
    [[], 'must be an object'],
    [{ context: '' }, "'context'"],
    [{ gate: { defaultDecision: 'maybe' } }, "'gate.defaultDecision'"],
    [{ gate: { rules: [{ tool: 'x', decision: 'yes' }] } }, "'gate.rules[0]'"],
    [{ gate: { rules: [{ decision: 'allow' }] } }, "'gate.rules[0]'"],
    [{ approvals: { timeoutMs: 0 } }, "'approvals.timeoutMs'"],
    [{ approvals: { onTimeout: 'ask' } }, "'approvals.onTimeout'"],
    [{ approvals: { intervalMs: -1 } }, "'approvals.intervalMs'"]
  ])('refuses %j', (raw, message) => {
    expect(() => parseHostConfig(raw)).toThrow(message);
  });
});

describe('resolveHostCwd', () => {
  const root = path.resolve('/srv/work');
  it('stays under the root it was started in', () => {
    expect(resolveHostCwd(root, undefined)).toBe(root);
    expect(resolveHostCwd(root, '.')).toBe(root);
    expect(resolveHostCwd(root, 'repo')).toBe(path.join(root, 'repo'));
    expect(resolveHostCwd(root, path.join(root, 'a', 'b'))).toBe(path.join(root, 'a', 'b'));
    expect(() => resolveHostCwd(root, '..')).toThrow(/outside the working directory/);
    expect(() => resolveHostCwd(root, '/etc')).toThrow(/outside the working directory/);
    expect(() => resolveHostCwd(root, 'repo/../../x')).toThrow(/outside the working directory/);
  });
});
