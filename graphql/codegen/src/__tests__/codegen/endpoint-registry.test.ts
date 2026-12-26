import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vm from 'node:vm';

import * as ts from 'typescript';

import { generateMultiTargetBarrel } from '../../core/codegen/barrel';
import { generateEndpointFiles } from '../../core/codegen/endpoints';
import * as endpointRegistry from '../../core/codegen/templates/endpoint-registry';
import { generateMulti } from '../../core/generate';

const EXAMPLE_SCHEMA = path.resolve(
  __dirname,
  '../../../examples/example.schema.graphql',
);

const gatewayContext = {
  name: 'production',
  endpoint: 'https://edge.example.com/control',
  targets: {
    app: { endpoint: 'https://app-api.example.net/query', kind: 'graphql', tags: ['role:app'], metadata: { region: 'west' } },
    storage: { endpoint: 'https://objects.example.org/service' },
  },
};

function mockFetch(response: Response) {
  return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValue(response);
}

describe('loadEndpointContext', () => {
  it('reads the well-known config as supplied without rewriting endpoints', async () => {
    const fetchImpl = mockFetch(Response.json(gatewayContext));

    await expect(endpointRegistry.loadEndpointContext(undefined, fetchImpl)).resolves.toEqual(gatewayContext);
    expect(fetchImpl).toHaveBeenCalledWith('/.well-known/constructive/config.json');
  });

  it('accepts an endpoint context that declares no targets', async () => {
    const context = { ...gatewayContext, targets: {} };
    const configUrl = 'https://example.com/config';
    const fetchImpl = mockFetch(Response.json(context));

    await expect(endpointRegistry.loadEndpointContext(configUrl, fetchImpl)).resolves.toEqual(context);
    expect(fetchImpl).toHaveBeenCalledWith(configUrl);
  });

  it.each([
    null,
    { ...gatewayContext, name: 1 },
    { ...gatewayContext, endpoint: ' ' },
    { ...gatewayContext, targets: [] },
    { ...gatewayContext, targets: { app: null } },
    { ...gatewayContext, targets: { app: { endpoint: false } } },
    { ...gatewayContext, targets: { app: { endpoint: '/app', kind: 1 } } },
    { ...gatewayContext, targets: { app: { endpoint: '/app', tags: [1] } } },
    { ...gatewayContext, targets: { app: { endpoint: '/app', metadata: [] } } },
  ])('rejects an invalid endpoint context: %j', async (context) => {
    const fetchImpl = mockFetch(Response.json(context));

    await expect(endpointRegistry.loadEndpointContext(undefined, fetchImpl)).rejects.toThrow('is not a valid EndpointContext');
  });

  it('reports an HTTP error rather than reading the response body', async () => {
    const fetchImpl = mockFetch(new Response('Not found', { status: 404 }));

    await expect(endpointRegistry.loadEndpointContext(undefined, fetchImpl)).rejects.toThrow('HTTP 404');
  });

  it('reports an invalid JSON response', async () => {
    const fetchImpl = mockFetch(new Response('<html>'));

    await expect(endpointRegistry.loadEndpointContext(undefined, fetchImpl)).rejects.toThrow('is not valid JSON');
  });
});

describe('generated loadEndpoints', () => {
  function loadGeneratedEndpoints() {
    const [, file] = generateEndpointFiles(['app', 'storage']);
    const { outputText } = ts.transpileModule(file.content, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {} as {
      loadEndpoints: (url?: string, fetchImpl?: typeof fetch) => Promise<endpointRegistry.EndpointRegistry<'app' | 'storage'>>;
    };
    vm.runInNewContext(outputText, { exports, require: () => endpointRegistry });
    return exports;
  }

  it('loads the gateway context into the generated registry', async () => {
    const { loadEndpoints } = loadGeneratedEndpoints();
    const configUrl = 'https://example.com/config';
    const fetchImpl = mockFetch(Response.json(gatewayContext));

    const registry = await loadEndpoints(configUrl, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(configUrl);
    expect(registry.endpoint('app')).toBe(gatewayContext.targets.app.endpoint);
    expect(registry.one({ tags: ['role:app'] })).toMatchObject({ name: 'app', endpoint: gatewayContext.targets.app.endpoint });
    expect(registry.endpoint('storage')).toBe(gatewayContext.targets.storage.endpoint);
  });

  it('rejects gateway contexts that omit a generated target', async () => {
    const { loadEndpoints } = loadGeneratedEndpoints();
    const fetchImpl = mockFetch(Response.json({ ...gatewayContext, targets: { app: gatewayContext.targets.app } }));

    await expect(loadEndpoints(undefined, fetchImpl)).rejects.toThrow('no storage target');
  });

  it('propagates gateway load errors', async () => {
    const { loadEndpoints } = loadGeneratedEndpoints();
    const error = new Error('Connection failed');
    const fetchImpl = jest.fn().mockRejectedValue(error);

    await expect(loadEndpoints(undefined, fetchImpl)).rejects.toBe(error);
  });
});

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
