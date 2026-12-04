import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

import { generateEndpointFiles } from '../../core/codegen/endpoints';

const DATA = {
  name: 'prod',
  endpoint: 'https://api-crm.example.com/graphql',
  targets: {
    app: { endpoint: 'https://api-crm.example.com/graphql', kind: 'graphql', tags: ['role:data', 'sdk:app'] },
    auth: { endpoint: 'https://auth-crm.example.com/graphql', kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
    files: { endpoint: 'https://storage-crm.example.com', kind: 'storage', tags: ['role:data'] }
  }
};

/** Writes the generated files, the JSON and `app.ts` to a directory, and returns its type errors and its compiled module. */
function build(data: unknown, app: string) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.endpoints-'));
  const files = [...generateEndpointFiles(['app', 'auth']).map((file) => ({ path: file.fileName, content: file.content })), { path: 'app.ts', content: app }];
  fs.writeFileSync(path.join(dir, 'prod.json'), JSON.stringify(data));
  const fileNames = files.map((file) => {
    fs.writeFileSync(path.join(dir, file.path), file.content);
    return path.join(dir, file.path);
  });
  const program = ts.createProgram(fileNames, {
    outDir: path.join(dir, 'out'),
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    esModuleInterop: true,
    resolveJsonModule: true,
    strict: true
  });
  const errors = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file?.fileName.startsWith(dir))
    .map((d) => `${path.relative(dir, d.file!.fileName)}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
  program.emit();
  return { errors, load: () => require(path.join(dir, 'out', 'app.js')), clean: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const APP = "import data from './prod.json';\nimport { defineEndpoints } from './endpoints';\nexport const endpoints = defineEndpoints(data);\n";

describe('generated endpoints', () => {
  it('reads the endpoints of an environment from imported JSON, by target, kind and tag', () => {
    const built = build(DATA, APP);
    try {
      expect(built.errors).toEqual([]);
      const { endpoints } = built.load();
      expect(endpoints.name).toBe('prod');
      expect(endpoints.endpoint('auth')).toBe('https://auth-crm.example.com/graphql');
      expect(endpoints.filter({ kind: 'graphql' }).map((target: { name: string }) => target.name)).toEqual(['app', 'auth']);
      expect(endpoints.filter({ tags: ['role:data'] }).map((target: { name: string }) => target.name)).toEqual(['app', 'files']);
      expect(endpoints.filter({ tags: ['sdk'] }).map((target: { name: string }) => target.name)).toEqual(['app', 'auth']);
      expect(endpoints.one({ tags: ['sdk:auth'] }).endpoint).toBe('https://auth-crm.example.com/graphql');
      expect(() => endpoints.one({ tags: ['role:data'] })).toThrow('found 2 (app, files)');
      expect(() => endpoints.one({ kind: 'realtime' })).toThrow('found 0');
    } finally {
      built.clean();
    }
  });

  it('does not compile a target the project has no SDK for', () => {
    const built = build(DATA, `${APP}endpoints.endpoint('admin');\n`);
    try {
      expect(built.errors).toEqual([`app.ts: Argument of type '"admin"' is not assignable to parameter of type '"app" | "auth"'.`]);
    } finally {
      built.clean();
    }
  });

  it('does not compile, and does not load, data that lacks a target', () => {
    const targets = { app: DATA.targets.app, files: DATA.targets.files };
    const built = build({ ...DATA, targets }, APP);
    try {
      expect(built.errors).toHaveLength(1);
      expect(built.errors[0]).toContain("Property 'auth' is missing");
      expect(() => built.load()).toThrow('The endpoints of "prod" have no auth target.');
    } finally {
      built.clean();
    }
  });

  it('refuses a target whose endpoint is a truthy value that is not a string', () => {
    const malformed = { ...DATA, targets: { ...DATA.targets, app: { ...DATA.targets.app, endpoint: { url: 'x' } } } };
    const built = build(malformed, "import data from './prod.json';\nimport { defineEndpoints } from './endpoints';\nexport const endpoints = defineEndpoints(data as never);\n");
    try {
      expect(() => built.load()).toThrow('The endpoints of "prod" have no usable app target: its endpoint is not a non-empty string.');
    } finally {
      built.clean();
    }
  });

  it('refuses a malformed target the project has no SDK for either: every target in the data is validated', () => {
    const malformed = { ...DATA, targets: { ...DATA.targets, files: { endpoint: 42 } } };
    const built = build(malformed, "import data from './prod.json';\nimport { defineEndpoints } from './endpoints';\nexport const endpoints = defineEndpoints(data as never);\n");
    try {
      expect(() => built.load()).toThrow('have no usable files target');
    } finally {
      built.clean();
    }
  });

  it('refuses a target that is not an object at all', () => {
    const malformed = { ...DATA, targets: { ...DATA.targets, auth: 'https://auth-crm.example.com/graphql' } };
    const built = build(malformed, "import data from './prod.json';\nimport { defineEndpoints } from './endpoints';\nexport const endpoints = defineEndpoints(data as never);\n");
    try {
      expect(() => built.load()).toThrow('have no usable auth target');
    } finally {
      built.clean();
    }
  });
});
