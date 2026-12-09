import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { generateMultiTargetBarrel } from '../../core/codegen/barrel';
import { generateMulti } from '../../core/generate';

const EXAMPLE_SCHEMA = path.resolve(
  __dirname,
  '../../../examples/example.schema.graphql',
);

describe('the multi-target root barrel', () => {
  it('addresses each target index, so a registry file cannot shadow a target named endpoints', () => {
    const barrel = generateMultiTargetBarrel(['app', 'endpoints']);

    expect(barrel).toMatch(/export \* as endpoints from ['"]\.\/endpoints\/index['"];/);
    expect(barrel).toMatch(/export \* as app from ['"]\.\/app\/index['"];/);
  });
});

describe('the endpoint registry write', () => {
  let tempDir: string;
  let originalCwd: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codegen-endpoint-registry-'));
    process.chdir(tempDir);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('reports a failed registry write and keeps the files already written', async () => {
    const outRoot = path.join(tempDir, 'out');
    // A directory under the registry's name makes the write fail, as an unwritable path would.
    fs.mkdirSync(path.join(outRoot, 'endpoint-registry.ts'), { recursive: true });

    const { hasError, errors } = await generateMulti({
      configs: {
        alpha: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'alpha'), endpoints: true },
        beta: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'beta') },
      },
    });

    expect(hasError).toBe(true);
    expect(errors?.join(' ')).toContain('endpoint registry');
    expect(fs.existsSync(path.join(outRoot, 'alpha', 'index.ts'))).toBe(true);
    expect(fs.existsSync(path.join(outRoot, 'endpoints.ts'))).toBe(true);
  });

  it('writes the registry when no target enables it, only if the CLI does', async () => {
    const outRoot = path.join(tempDir, 'out');

    const without = await generateMulti({
      configs: {
        alpha: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'alpha') },
        beta: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'beta') },
      },
    });

    expect(without.hasError).toBe(false);
    expect(fs.existsSync(path.join(outRoot, 'endpoints.ts'))).toBe(false);

    const withCli = await generateMulti({
      configs: {
        alpha: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'alpha') },
        beta: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'beta') },
      },
      cliOverrides: { endpoints: true },
    });

    expect(withCli.hasError).toBe(false);
    expect(fs.existsSync(path.join(outRoot, 'endpoints.ts'))).toBe(true);
  });

  it('lets a CLI false override a target that enables the registry', async () => {
    const outRoot = path.join(tempDir, 'out');

    const { hasError } = await generateMulti({
      configs: {
        alpha: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'alpha'), endpoints: true },
        beta: { schemaFile: EXAMPLE_SCHEMA, orm: true, output: path.join(outRoot, 'beta') },
      },
      cliOverrides: { endpoints: false },
    });

    expect(hasError).toBe(false);
    expect(fs.existsSync(path.join(outRoot, 'endpoints.ts'))).toBe(false);
  });
});
