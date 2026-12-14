import { OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';
import { gzipSync } from 'zlib';

import { createConstructiveCli } from '../src/cli';
import { jsonArgv } from '../test-utils/argv';

function makeTarEntry(name: string, content: Buffer): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, Math.min(name.length, 100), 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header[156] = '0'.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += header[i];
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  const pad = (512 - (content.length % 512)) % 512;
  return Buffer.concat([header, content, Buffer.alloc(pad, 0)]);
}

describe('headless fast-app CLI commands', () => {
  let stash: string;
  let project: string;
  let baseEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-fastapp-stash-'));
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-fastapp-proj-'));
    baseEnv = { ...process.env, CONSTRUCTIVE_STASH_DIR: stash };
    for (const name of OVERRIDE_ENV_VARS) delete baseEnv[name];
  });

  afterEach(() => {
    fs.rmSync(stash, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  });

  async function run(argv: string[], extraEnv: NodeJS.ProcessEnv = {}) {
    let out = '';
    let err = '';
    const stdout = new Writable({ write(chunk, _enc, done) { out += chunk; done(); } });
    const stderr = new Writable({ write(chunk, _enc, done) { err += chunk; done(); } });
    const stdin = new PassThrough();
    stdin.end();
    const code = await createConstructiveCli().run(jsonArgv(argv), {
      stdin,
      stdout,
      stderr,
      env: { ...baseEnv, ...extraEnv },
      cwd: project
    });
    return { code, out, err, json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
  }

  it('serves bundled AppSpec JSON Schema via app spec-schema even in an empty project', async () => {
    const res = await run(['app', 'spec-schema']);
    expect(res.code).toBe(0);
    expect(res.json.data.source).toBe('bundled');
    expect(res.json.data.schema.$id).toBe('urn:constructive:app-spec:v1');
  });

  it('lists curated blueprints via app blueprints', async () => {
    const res = await run(['app', 'blueprints']);
    expect(res.code).toBe(0);
    expect(res.json.data.blueprints.map((b: { slug: string }) => b.slug).sort()).toEqual([
      'agent', 'agentic_crm', 'data_room', 'fundraise'
    ]);
  });

  it('validates a valid AppSpec file via app plan and rejects invalid ones with path errors', async () => {
    const specFile = path.join(project, 'app-spec.json');
    fs.writeFileSync(specFile, JSON.stringify({
      version: 1,
      name: 'Issue Tracker',
      backend: {
        kind: 'custom',
        entities: [
          {
            name: 'issues',
            access: 'shared',
            fields: [
              { name: 'title', type: 'text', required: true },
              { name: 'state', type: 'text', enum: ['open', 'closed'] }
            ]
          }
        ]
      }
    }));

    const ok = await run(['app', 'plan', '--spec', '@app-spec.json']);
    expect(ok.code).toBe(0);
    expect(ok.json.data.summary.tables).toEqual(['issues']);

    const bad = await run(['app', 'plan', '--spec', '{"version":1,"name":"","backend":{"kind":"custom","entities":[]}}']);
    expect(bad.code).toBe(2);
    expect(bad.json.error.code).toBe('invalid-input');
    expect(bad.json.error.details.errors.length).toBeGreaterThan(0);
  });

  it('fails loudly with actionable pnpm install fix when pnpm is missing from PATH', async () => {
    const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-no-pnpm-'));
    try {
      const res = await run(['app', 'init', '--yes'], { PATH: emptyBin });
      expect(res.code).toBe(1);
      expect(res.json.error.code).toBe('unsupported');
      expect(res.json.error.message).toContain('pnpm');
      expect(res.json.error.hint).toContain('corepack');
    } finally {
      fs.rmSync(emptyBin, { recursive: true, force: true });
    }
  });

  it('unpacks an Option B pre-composed archive into packages/app via app init --no-install --yes', async () => {
    const archive = path.join(project, 'template.tgz');
    const tgz = gzipSync(Buffer.concat([
      makeTarEntry('package.json', Buffer.from('{"name":"app","scripts":{"build":"echo ok"}}\n')),
      makeTarEntry('src/app/page.tsx', Buffer.from('export default function Home() { return null; }\n')),
      Buffer.alloc(1024, 0)
    ]));
    fs.writeFileSync(archive, tgz);

    const res = await run(['app', 'init', '--archive', archive, '--no-install', '--yes']);
    expect(res.code).toBe(0);
    expect(res.json.data.mode).toBe('option-b-archive');
    expect(res.json.data.framework).toBe('nextjs');
    expect(res.json.data.outDir).toBe('out');
    expect(fs.existsSync(path.join(project, 'packages', 'app', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(project, 'packages', 'app', 'scripts', 'gen', 'app-spec.schema.json'))).toBe(true);
    expect(fs.existsSync(path.join(project, '.constructive', 'build.json'))).toBe(true);
  });

  it('lists supported React frameworks via app frameworks', async () => {
    const res = await run(['app', 'frameworks']);
    expect(res.code).toBe(0);
    expect(res.json.data.frameworks.map((f: { id: string; outDir: string }) => `${f.id}:${f.outDir}`)).toEqual([
      'nextjs:out',
      'vite:dist',
      'tanstack:dist'
    ]);
  });

  it('scaffolds a Vite fast-app archive and records framework/outDir in build.json', async () => {
    const archive = path.join(project, 'vite-template.tgz');
    const tgz = gzipSync(Buffer.concat([
      makeTarEntry('package.json', Buffer.from('{"name":"app","dependencies":{"vite":"^8.0.0","react-router":"^7.0.0"},"scripts":{"build":"vite build"}}\n')),
      makeTarEntry('.constructive/compose.json', Buffer.from('{"template":"vite/app","framework":"vite","outDir":"dist"}\n')),
      Buffer.alloc(1024, 0)
    ]));
    fs.writeFileSync(archive, tgz);

    const res = await run(['app', 'init', '--framework', 'vite', '--archive', archive, '--no-install', '--yes']);
    expect(res.code).toBe(0);
    expect(res.json.data.framework).toBe('vite');
    expect(res.json.data.outDir).toBe('dist');
    const buildJson = JSON.parse(fs.readFileSync(path.join(project, '.constructive', 'build.json'), 'utf8'));
    expect(buildJson.framework).toBe('vite');
    expect(buildJson.outDir).toBe('dist');
  });
});
