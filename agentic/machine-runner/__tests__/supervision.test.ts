import fs from 'fs';
import os from 'os';
import path from 'path';

import { CliIo, runRunnerCli } from '../src/cli';
import { heartbeatPath, RunnerHealth, writeHeartbeat } from '../src/heartbeat';
import { checkHeartbeat, renderLaunchdPlist, renderSystemdUnit, runWatchdog } from '../src/supervision';

const runners: RunnerHealth[] = [{ machineId: 'local-runner', state: 'degraded', since: 0 }];
let dir: string;
let config: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'machine-runner-watchdog-'));
  config = path.join(dir, 'runner.json');
  file = heartbeatPath(config);
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it('renders a launchd KeepAlive job and escapes values', () => {
  const plist = renderLaunchdPlist({
    label: 'local & remote',
    programArguments: ['/usr/bin/node', '/opt/runner<&>"\'.js'],
    environment: { PATH: '/bin' },
    workingDirectory: '/opt/app',
    stdoutPath: '/var/log/out',
    stderrPath: '/var/log/err'
  });
  expect(plist).toContain('<key>KeepAlive</key><true/>');
  expect(plist).toContain('<key>RunAtLoad</key><true/>');
  expect(plist).toContain('<key>ThrottleInterval</key><integer>10</integer>');
  expect(plist).toContain('<key>Label</key><string>local &amp; remote</string>');
  expect(plist).toContain('<string>/opt/runner&lt;&amp;&gt;&quot;&apos;.js</string>');
  expect(plist).toContain('<key>PATH</key><string>/bin</string>');
  expect(plist).toContain('<key>WorkingDirectory</key><string>/opt/app</string>');
  expect(plist).toContain('<key>StandardOutPath</key><string>/var/log/out</string>');
  expect(plist).toContain('<key>StandardErrorPath</key><string>/var/log/err</string>');
});

it('renders a systemd service with literal argv and environment values', () => {
  const unit = renderSystemdUnit({
    programArguments: ['/usr/bin/node', 'a b', '$VAR', '%n', 'a"b'],
    environment: { PATH: '/path with spaces' },
    workingDirectory: '/path with spaces',
    restartSec: 3
  });
  expect(unit).toContain('Restart=always\nRestartSec=3');
  expect(unit).toContain('ExecStart=:"/usr/bin/node" "a b" "$VAR" "%%n" "a\\"b"\n');
  expect(unit).toContain('Environment="PATH=/path with spaces"');
  expect(unit).toContain('WorkingDirectory=/path with spaces');
  expect(unit).toContain('[Install]\nWantedBy=default.target');
  expect(() => renderSystemdUnit({
    programArguments: ['/usr/bin/node'], workingDirectory: '/tmp\nRestart=no'
  })).toThrow(/invalid value/);
});

it('reads the atomic heartbeat and detects age without using runner state as a liveness signal', async () => {
  writeHeartbeat(file, runners);
  const { writtenAt } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const onStale = jest.fn();
  const ok = await runWatchdog({ heartbeatFile: file, now: () => writtenAt + 59_999, onStale });
  expect(ok).toEqual({ status: 'ok', ageMs: 59_999, pid: process.pid, runners });
  expect(onStale).not.toHaveBeenCalled();
  const stale = await runWatchdog({ heartbeatFile: file, now: () => writtenAt + 60_000, onStale });
  expect(stale).toMatchObject({ status: 'stale', ageMs: 60_000, pid: process.pid, runners });
  expect(onStale).toHaveBeenCalledWith(stale);
});

it('detects missing, malformed and invalid heartbeats', () => {
  expect(checkHeartbeat(file)).toMatchObject({ status: 'missing' });
  fs.writeFileSync(file, '{');
  expect(checkHeartbeat(file)).toMatchObject({ status: 'invalid', reason: expect.stringContaining('JSON') });
  fs.writeFileSync(file, JSON.stringify({ pid: 1, writtenAt: Date.now(), runners: [{}] }));
  expect(checkHeartbeat(file)).toMatchObject({ status: 'invalid', reason: expect.stringContaining('format') });
  fs.writeFileSync(file, JSON.stringify({ pid: 1, writtenAt: Date.now() + 10_000, runners: [] }));
  expect(checkHeartbeat(file)).toMatchObject({ status: 'invalid', reason: expect.stringContaining('future') });
});

it('prints supervisor configs and fails the watchdog command on an unhealthy heartbeat', async () => {
  const out = jest.fn();
  const io: CliIo = { out, readStdin: async () => '', env: { MACHINE_RUNNER_CONFIG: config } };
  await expect(runRunnerCli(['supervise', '--platform', 'launchd', '--log-dir', dir], io))
    .resolves.toBe(true);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining(`<string>${config}</string>`));
  await expect(runRunnerCli(['supervise', '--platform', 'systemd', '--config', config], io))
    .resolves.toBe(true);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining(`"start" "--config" "${config}"`));
  await expect(runRunnerCli(['supervise', '--platform', 'unknown'], io)).rejects.toThrow(/--platform/);
  await expect(runRunnerCli(['watchdog'], io)).rejects.toThrow(/heartbeat missing/);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining('"status":"missing"'));
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, writtenAt: 1, runners }));
  await expect(runRunnerCli(['watchdog', '--config', config, '--max-age-ms', '10000'], io))
    .rejects.toThrow(/heartbeat stale/);
  writeHeartbeat(file, runners);
  await expect(runRunnerCli(['watchdog'], io)).resolves.toBe(true);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining('"status":"ok"'));
  await expect(runRunnerCli(['watchdog', '--max-age-ms', 'NaN'], io)).rejects.toThrow(/max age/);
});

it('pins the supervisor cwd without moving a relative policy root', async () => {
  const out = jest.fn();
  const io: CliIo = { out, readStdin: async () => '', env: { MACHINE_RUNNER_CONFIG: config } };
  const writeConfig = (cwd: string) => fs.writeFileSync(config, JSON.stringify({
    enrollments: [{ machineId: 'm-1', relayUrl: 'wss://relay.test', token: 'test', database: 'db-1' }],
    policy: { allowedCommands: [], cwd }
  }));

  writeConfig(dir);
  await runRunnerCli(['supervise', '--platform', 'launchd'], io);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining(`<key>WorkingDirectory</key><string>${dir}</string>`));

  writeConfig('relative-workspace');
  await runRunnerCli(['supervise', '--platform', 'systemd'], io);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining(`\nWorkingDirectory=${process.cwd()}\n`));

  await runRunnerCli(['supervise', '--platform', 'systemd', '--cwd', './base'], io);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining(`\nWorkingDirectory=${path.resolve('base')}\n`));
});

it.each([
  ['launchd', '<key>PATH</key><string>/opt/node/bin:/usr/bin</string>'],
  ['systemd', 'Environment="PATH=/opt/node/bin:/usr/bin"']
])('preserves the generator PATH in %s when present', async (platform, setting) => {
  const out = jest.fn();
  const io: CliIo = {
    out, readStdin: async () => '',
    env: { MACHINE_RUNNER_CONFIG: config, PATH: '/opt/node/bin:/usr/bin' }
  };
  await runRunnerCli(['supervise', '--platform', platform], io);
  expect(out).toHaveBeenLastCalledWith(expect.stringContaining(setting));

  io.env.PATH = '';
  await runRunnerCli(['supervise', '--platform', platform], io);
  expect(out).toHaveBeenLastCalledWith(expect.not.stringContaining(setting));
});
