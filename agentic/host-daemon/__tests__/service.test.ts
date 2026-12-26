import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runCli, saveHeadlessConfig } from '../src/cli';
import { becomeHost } from '../src/running-host';
import { pairCommand } from './stand-in-platform';
import { until } from './test-helpers';

const me = os.userInfo().username;
const program = '/opt/host-daemon/run.js';
/** What the user typed to get here. */
const typed = "/opt/it's here/constructive-host";

let tmp: string;
let home: string;
let bin: string;
let dir: string;
let unit: string;
let printed: string[];
/** What this machine is, as far as the code can see. */
let machine: { systemd: boolean; manager: boolean };
const PATH = process.env.PATH;

const calls = () => fs.readFileSync(path.join(tmp, 'calls'), 'utf8').trim().split('\n');
const lingers = () => fs.existsSync(path.join(tmp, 'linger'));

/** A command that writes down how it was called and then runs `body`, a line of JavaScript. */
const fake = (name: string, body: string) =>
  fs.writeFileSync(
    path.join(bin, name),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(path.join(tmp, 'calls'))}, ${JSON.stringify(name)} + ' ' + args + '\\n');
${body}
`,
    { mode: 0o755 },
  );

/** A process that is the host of a folder, as far as others can tell. */
const host = `const fs = require('node:fs');
const [state, connection] = process.argv.slice(1);
fs.rmSync(state + '/host.sock', { force: true });
require('node:net').createServer().listen(state + '/host.sock', () => {
  fs.writeFileSync(state + '/connection.json', JSON.stringify({ pid: process.pid, at: 'now', ...JSON.parse(connection) }));
  console.log('up');
});
setTimeout(process.exit, 60_000);`;

/** The service manager; the host it starts gets as far as `connection`. */
const serviceGets = (connection: object) =>
  fake(
    'systemctl',
    `const pidFile = ${JSON.stringify(path.join(tmp, 'pid'))};
const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0;
if (pid && / (restart|stop) /.test(args)) {
  process.kill(pid);
  fs.rmSync(pidFile);
}
if (args.includes(' restart ')) {
  const child = require('node:child_process').spawn(
    process.execPath,
    ['-e', ${JSON.stringify(host)}, ${JSON.stringify(path.join(dir, 'state'))}, ${JSON.stringify(JSON.stringify(connection))}],
    { detached: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  fs.writeFileSync(pidFile, String(child.pid));
  child.stdout.once('data', () => process.exit());
}
if (args.includes(' stop ') && fs.existsSync(${JSON.stringify(unit)})) throw new Error('the unit is still there');
if (args.includes(' stop ') && !pid) throw new Error('Unit constructive-host.service not loaded.');
const active = pid ? 'active' : 'inactive';
if (args.includes('MainPID')) console.log(pid);
else if (args.includes('--value')) console.log(active);
else if (args.includes(' show ')) console.log('ActiveState=' + active + '\\nUnitFileState=enabled');`,
  );

const killService = () => {
  const pidFile = path.join(tmp, 'pid');
  if (!fs.existsSync(pidFile)) return;
  process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGKILL');
  fs.rmSync(pidFile);
};

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'service-')));
  home = path.join(tmp, 'home');
  bin = path.join(tmp, 'bin 100% "$HOME"');
  dir = path.join(tmp, 'host $USER 50%');
  unit = path.join(home, '.config/systemd/user/constructive-host.service');
  for (const folder of [home, bin, path.join(dir, 'state')]) fs.mkdirSync(folder, { recursive: true });
  // Nothing but the fakes can be found, so no test reaches the services of the machine it runs on.
  process.env.PATH = bin;
  jest.replaceProperty(process, 'argv', [process.execPath, typed]);
  machine = { systemd: true, manager: true };
  jest.spyOn(os, 'homedir').mockReturnValue(home);
  const existsSync = fs.existsSync;
  jest.spyOn(fs, 'existsSync').mockImplementation((file) => {
    if (file === '/run/systemd/system') return machine.systemd;
    if (file === `/run/user/${process.getuid!()}/systemd/private`) return machine.manager;
    if (file === `/var/lib/systemd/linger/${me}`) return lingers();
    return existsSync(file);
  });
  fake('loginctl', `if (process.env.REFUSE) { console.error('Access denied'); process.exit(1); }
fs.writeFileSync(${JSON.stringify(path.join(tmp, 'linger'))}, '');`);
  serviceGets({ status: 'online' });
  saveHeadlessConfig(
    {
      apiUrl: 'https://remote.example.com/graphql',
      relayUrl: 'wss://machines.example.com',
      databaseId: 'db',
      machineId: 'm',
      ownerId: 'owner',
      enrollmentToken: 'secret-token',
      roots: [path.join(tmp, 'projects')],
    },
    dir,
  );
  printed = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args) => void printed.push(args.join(' ')));
  }
});
afterEach(() => {
  killService();
  process.env.PATH = PATH;
  delete process.env.REFUSE;
  jest.useRealTimers();
  jest.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const cli = (...args: string[]) => runCli([...args, '--dir', dir], { version: '1.2.3', program });
const status = async (of = dir) => {
  await runCli(['status', '--dir', of], { version: '1.2.3' });
  return JSON.parse(printed.at(-1)!);
};
/** How a shell takes a command that was printed. */
const asTyped = (command: string) =>
  execFileSync('/bin/sh', ['-c', `printf '%s\\n' ${command}`], { encoding: 'utf8' }).trimEnd().split('\n');

test('install: starts now and on every boot', async () => {
  expect(await cli('install')).toBe(0);
  expect(calls().slice(0, 4)).toEqual([
    `loginctl --no-ask-password enable-linger ${me}`,
    'systemctl --user daemon-reload',
    'systemctl --user enable constructive-host.service',
    'systemctl --user restart constructive-host.service',
  ]);
  expect(printed.at(-1)).toBe('This machine is online.');
  expect(asTyped(/run: (.*)\)/.exec(printed.join('\n'))![1])).toEqual([typed, 'install', '--dir', dir]);
  expect(fs.readFileSync(unit, 'utf8')).toBe(`[Unit]
Description=Constructive machine host
StartLimitIntervalSec=0

[Service]
ExecStart="${process.execPath}" "${program}" "start" "--dir" "${tmp}/host $$USER 50%%"
Environment="PATH=${tmp}/bin 100%% \\"$HOME\\""
Restart=always
RestartSec=5
TimeoutStopSec=20

[Install]
WantedBy=default.target
`);
});

test('install again: restarts, and does not ask for what is already allowed', async () => {
  await cli('install');
  fs.rmSync(path.join(tmp, 'calls'));
  expect(await cli('install')).toBe(0);
  expect(calls().filter((call) => !call.includes('show'))).toEqual([
    'systemctl --user daemon-reload',
    'systemctl --user enable constructive-host.service',
    'systemctl --user restart constructive-host.service',
  ]);
});

test('install where only root may allow services without a login', async () => {
  process.env.REFUSE = '1';
  expect(await cli('install')).toBe(0);
  expect(printed.join('\n')).toContain(`does not start on boot until you run: sudo loginctl enable-linger ${me}`);
  expect((await status()).service).toEqual({ installed: true, active: true, startsAtBoot: false });

  await cli('uninstall');
  machine.manager = false;
  expect(await cli('install')).toBe(1);
  const [allow, again] = printed.at(-1)!.split('\n').slice(-2);
  expect(allow).toBe(`  sudo loginctl enable-linger ${me}`);
  expect(asTyped(again)).toEqual([typed, 'install', '--dir', dir]);
  expect(fs.existsSync(unit)).toBe(false);
});

test('install says why the machine is not online', async () => {
  serviceGets({ status: 'revoked', detail: 'relay refused credentials (HTTP 401)' });
  expect(await cli('install')).toBe(0);
  expect(printed.at(-1)).toMatch(/^Not online yet: revoked \(relay refused credentials \(HTTP 401\)\).*journalctl/);

  serviceGets({ status: 'online', detail: 'the relay names another owner' });
  expect(await cli('install')).toBe(0);
  expect(printed.at(-1)).toBe('This machine is online, but the relay names another owner.');

  serviceGets({ status: 'unreachable' });
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  let result: number | undefined;
  void cli('install').then((code) => (result = code));
  while (result === undefined) {
    await jest.advanceTimersByTimeAsync(250);
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect(result).toBe(0);
  expect(printed.at(-1)).toMatch(/^Not online yet: unreachable\. It keeps trying/);
});

test('install passes on what systemd says', async () => {
  fake('systemctl', "console.error('Failed to connect to bus'); process.exit(1);");
  await expect(cli('install')).rejects.toThrow('systemctl --user daemon-reload: Failed to connect to bus');
});

test('install needs a paired machine, systemd and a program that stays', async () => {
  const npx = '/home/me/.npm/_npx/1a2b/node_modules/@constructive-db/host-daemon/run.js';
  expect(await runCli(['install', '--dir', dir], { version: '1.2.3', program: npx })).toBe(1);
  expect(printed.at(-1)).toContain('npx does not keep the program');
  machine.systemd = false;
  expect(await cli('install')).toBe(1);
  expect(printed.at(-1)).toContain('needs systemd');
  expect(asTyped(printed.at(-1)!.split('instead: ')[1])).toEqual([typed, 'start', '--dir', dir]);
  fs.rmSync(path.join(dir, 'config.json'));
  expect(await cli('install')).toBe(1);
  expect(printed.at(-1)).toContain('not paired');
  expect(fs.existsSync(path.join(tmp, 'calls'))).toBe(false);
});

test('uninstall removes the service and keeps the rest', async () => {
  await cli('install');
  const link = path.join(path.dirname(unit), 'default.target.wants/constructive-host.service');
  fs.mkdirSync(path.dirname(link));
  fs.symlinkSync(unit, link);
  fs.rmSync(path.join(tmp, 'calls'));
  expect(await cli('uninstall')).toBe(0);
  expect(calls().filter((call) => !call.includes('show'))).toEqual([
    'systemctl --user stop constructive-host.service',
    'systemctl --user daemon-reload',
  ]);
  expect(fs.existsSync(unit)).toBe(false);
  expect(fs.readdirSync(path.dirname(link))).toEqual([]);
  expect(await status()).toMatchObject({ machineId: 'm', connection: { status: 'off' } });
  expect(await cli('uninstall')).toBe(0);
  expect(printed.at(-1)).toBe('No service is installed.');
});

test('uninstall after the service was stopped by hand', async () => {
  await cli('install');
  killService();
  expect(await cli('uninstall')).toBe(0);
  expect(fs.existsSync(unit)).toBe(false);
});

test('uninstall where no service can run now', async () => {
  await cli('install');
  fs.rmSync(path.join(tmp, 'calls'));
  machine.manager = false;
  expect(await cli('uninstall')).toBe(0);
  expect(fs.existsSync(unit)).toBe(false);
  expect(fs.existsSync(path.join(tmp, 'calls'))).toBe(false);
});

test('only this user can change what the service runs', async () => {
  const modes = () =>
    [unit, path.dirname(unit), path.join(home, '.config')].map((file) => fs.statSync(file).mode & 0o777);
  const umask = process.umask(0);
  try {
    await cli('install');
    expect(modes()).toEqual([0o644, 0o755, 0o755]);
    fs.chmodSync(unit, 0o666);
    await cli('install');
    expect(modes()).toEqual([0o644, 0o755, 0o755]);
  } finally {
    process.umask(umask);
  }
});

test('the service of another folder is left alone', async () => {
  await cli('install');
  const before = fs.readFileSync(unit, 'utf8');
  const other = path.join(tmp, 'other');
  fs.cpSync(path.join(dir, 'config.json'), path.join(other, 'config.json'));
  const free = [typed, 'uninstall', '--dir', dir];

  for (const command of [['install'], ['uninstall'], pairCommand('http://127.0.0.1:1', other)]) {
    expect(await runCli([...command, '--dir', other], { program })).toBe(1);
    expect(printed.at(-1)).toContain(`runs the host in ${dir}.`);
    expect(asTyped(printed.at(-1)!.split('\n')[1])).toEqual(free);
  }
  expect(fs.readFileSync(unit, 'utf8')).toBe(before);
  expect((await status(other)).service).toEqual({ installed: false, active: false, startsAtBoot: false });
  expect((await status()).service.active).toBe(true);
});

test('nothing runs next to the service', async () => {
  await cli('install');
  for (const command of [['start', '--dir', dir], pairCommand('http://127.0.0.1:1', dir, '--foreground')]) {
    expect(await runCli(command, { program })).toBe(1);
    const [why, restart, , stop] = printed.at(-1)!.split('\n');
    expect(why).toContain('already runs here, as a service');
    expect([asTyped(restart), asTyped(stop)]).toEqual([
      [typed, 'install', '--dir', dir],
      [typed, 'uninstall', '--dir', dir],
    ]);
  }
  expect((await status()).connection.status).toBe('online');
});

test('the service does not start next to a host in a terminal', async () => {
  const stop = await becomeHost(dir);
  for (const command of [['install', '--dir', dir], pairCommand('http://127.0.0.1:1', dir)]) {
    expect(await runCli(command, { program })).toBe(1);
    expect(printed.at(-1)).toContain(`already runs here, as process ${process.pid}. Stop it`);
  }
  expect(fs.existsSync(unit)).toBe(false);
  stop!();
  expect(await cli('install')).toBe(0);
});

test('what changes the setup names the command that applies it', async () => {
  const folder = path.join(tmp, 'more');
  fs.mkdirSync(folder);
  const applyWith = () => asTyped(printed.at(-1)!.split('again: ')[1]);
  await cli('add-root', folder);
  expect(applyWith()).toEqual([typed, 'start', '--dir', dir]);
  await cli('install');
  await cli('add-root', folder);
  expect(applyWith()).toEqual([typed, 'install', '--dir', dir]);
  await cli('terminal', 'off');
  expect(applyWith()).toEqual([typed, 'install', '--dir', dir]);
});

test('commands for the usual folder do not name it', async () => {
  machine.systemd = false;
  const usual = path.join(home, '.constructive-host');
  fs.cpSync(path.join(dir, 'config.json'), path.join(usual, 'config.json'));
  await runCli(['install'], { program });
  expect(asTyped(printed.at(-1)!.split('instead: ')[1])).toEqual([typed, 'start']);
});

test('status: the service and the connection', async () => {
  expect(await status()).toMatchObject({
    version: '1.2.3',
    connection: { status: 'off' },
    service: { installed: false, active: false, startsAtBoot: false },
  });
  await cli('install');
  expect(await status()).toMatchObject({
    connection: { status: 'online', at: 'now' },
    service: { installed: true, active: true, startsAtBoot: true },
  });
  expect(printed.join('\n')).not.toContain('secret-token');

  killService();
  await until(async () => (await status()).connection.status === 'off');
});
