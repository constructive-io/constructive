// Start on boot, with systemd's per-user manager. Nothing here needs root, except
// that some servers let only root allow a user's services to run without a login.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { replaceFile } from './private-file.js';
import { readConnection } from './running-host.js';

const UNIT = 'constructive-host.service';
const MANAGER_WAIT_MS = 5_000;
const ONLINE_WAIT_MS = 20_000;

/** Not from XDG_CONFIG_HOME: the manager starts before any shell and does not know a value set there. */
const unitFile = () => path.join(os.homedir(), '.config/systemd/user', UNIT);
const runtimeDir = () => `/run/user/${process.getuid!()}`;
const user = () => os.userInfo().username;
const lingers = () => fs.existsSync(`/var/lib/systemd/linger/${user()}`);
const managerRuns = () => fs.existsSync(path.join(runtimeDir(), 'systemd/private'));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const hasSystemd = () => fs.existsSync('/run/systemd/system');

/** A command of this program as it can be pasted into a shell. */
export function pasteable(dir: string, ...command: string[]): string {
  const elsewhere = dir === path.join(os.homedir(), '.constructive-host') ? [] : ['--dir', dir];
  return [process.argv[1], ...command, ...elsewhere].map(shellQuote).join(' ');
}

const shellQuote = (text: string) => (/^[\w./:@%+=,-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`);

const quote = (text: string) =>
  `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`;

function unitText(program: string, dir: string): string {
  // systemd fills in `$NAME` in arguments, but not in the path of the program or in Environment.
  const args = [program, 'start', '--dir', dir].map((arg) => quote(arg).replace(/\$/g, '$$$$'));
  return `[Unit]
Description=Constructive machine host
StartLimitIntervalSec=0

[Service]
ExecStart=${[quote(process.execPath), ...args].join(' ')}
Environment=${quote(`PATH=${process.env.PATH}`)}
Restart=always
RestartSec=5
TimeoutStopSec=20

[Install]
WantedBy=default.target
`;
}

function run(command: string, ...args: string[]): string {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, XDG_RUNTIME_DIR: runtimeDir() },
    });
  } catch (err) {
    const { stderr, message } = err as Error & { stderr?: string };
    throw new Error(`${command} ${args.join(' ')}: ${stderr?.trim() || message}`);
  }
}

const systemctl = (...args: string[]) => run('systemctl', '--user', ...args);

/** The folder of the host that the installed service runs. */
function serviceDir(): string | undefined {
  if (!fs.existsSync(unitFile())) return undefined;
  const [, dir] = /"--dir" "(.*)"$/m.exec(fs.readFileSync(unitFile(), 'utf8')) ?? [];
  return dir?.replace(/\$\$|%%|\\(.)/g, (found, escaped?: string) => escaped ?? found[0]);
}

function isService(pid: number): boolean {
  try {
    return Number(systemctl('show', UNIT, '-p', 'MainPID', '--value')) === pid;
  } catch {
    // No systemd, or nothing of this user runs in it.
    return false;
  }
}

/** Why nobody can start a host in `dir` now, or undefined. The service may, as it stops the old one first. */
export async function alreadyRuns(dir: string, asService = false): Promise<string | undefined> {
  const { pid } = await readConnection(dir);
  if (!pid) return undefined;
  if (!isService(pid)) return `constructive-host already runs here, as process ${pid}. Stop it and run this again.`;
  if (asService) return undefined;
  return `constructive-host already runs here, as a service. This restarts it:\n  ${pasteable(dir, 'install')}\nThis stops it:\n  ${pasteable(dir, 'uninstall')}`;
}

/** Why the service cannot be for `dir`, or undefined when it can. */
export function refuseService(dir: string, program: string, version = 'latest'): string | undefined {
  // npx keeps the program in a cache that it may empty: nothing a service can point at.
  if (program.includes(`${path.sep}_npx${path.sep}`)) {
    return `npx does not keep the program. Install it first, then run the same command as ~/.constructive-host/app/node_modules/.bin/constructive-host:
  npm i --prefix ~/.constructive-host/app @constructive-db/host-daemon@${version}`;
  }
  const taken = serviceDir();
  return taken !== undefined && taken !== dir ? otherFolder(taken) : undefined;
}

const otherFolder = (dir: string) =>
  `The service on this machine runs the host in ${dir}. This removes it:\n  ${pasteable(dir, 'uninstall')}`;

/** Writes the service and (re)starts it; also what makes it use a new version. */
export async function installService(program: string, dir: string): Promise<number> {
  const again = pasteable(dir, 'install');
  const allowBoot = `sudo loginctl enable-linger ${shellQuote(user())}`;
  if (!lingers()) {
    try {
      // The name matters: without it this fails for a user who is not logged in.
      run('loginctl', '--no-ask-password', 'enable-linger', user());
    } catch {
      // Only root may allow it here; said below.
    }
  }
  for (let waited = 0; lingers() && !managerRuns() && waited < MANAGER_WAIT_MS; waited += 100) {
    await sleep(100);
  }
  if (!managerRuns()) {
    console.error(`This machine runs no services for ${user()} yet. Run these two commands:\n  ${allowBoot}\n  ${again}`);
    return 1;
  }

  fs.mkdirSync(path.dirname(unitFile()), { recursive: true, mode: 0o755 });
  replaceFile(unitFile(), unitText(program, dir), 0o644);
  systemctl('daemon-reload');
  systemctl('enable', UNIT);
  systemctl('restart', UNIT);
  console.log(`Installed ${unitFile()}\n  Node.js: ${process.execPath} (after removing this version, run: ${again})`);
  if (!lingers()) {
    console.log(`It stops when you log out and does not start on boot until you run: ${allowBoot}`);
  }

  // The old process is gone by now, so what is read here comes from the new one.
  let connection = await readConnection(dir);
  for (let waited = 0; waited < ONLINE_WAIT_MS; waited += 250) {
    if (['online', 'revoked', 'replaced'].includes(connection.status)) break;
    await sleep(250);
    connection = await readConnection(dir);
  }
  const { status, detail } = connection;
  if (status === 'online') {
    console.log(detail ? `This machine is online, but ${detail}.` : 'This machine is online.');
  } else {
    console.log(`Not online yet: ${status}${detail ? ` (${detail})` : ''}. It keeps trying; see journalctl --user -u ${UNIT}`);
  }
  return 0;
}

export function uninstallService(dir: string): number {
  if (!fs.existsSync(unitFile())) {
    console.log('No service is installed.');
    return 0;
  }
  const taken = serviceDir();
  if (taken !== undefined && taken !== dir) {
    console.error(otherFolder(taken));
    return 1;
  }
  const manager = managerRuns();
  // The manager may not know a service that was stopped by hand once its file is gone.
  const runs = manager && systemctl('show', UNIT, '-p', 'ActiveState', '--value').trim() !== 'inactive';
  // The files go first: typed in a terminal of this machine, the stop also ends this command.
  fs.rmSync(path.join(path.dirname(unitFile()), 'default.target.wants', UNIT), { force: true });
  fs.rmSync(unitFile());
  if (runs) systemctl('stop', UNIT);
  if (manager) systemctl('daemon-reload');
  console.log(
    `The service is stopped and removed. To remove the rest, revoke this machine in the app and delete ${dir}, which holds its secret and its chats.`,
  );
  return 0;
}

export function serviceStatus(dir: string): { installed: boolean; active: boolean; startsAtBoot: boolean } {
  const installed = hasSystemd() && serviceDir() === dir;
  let state = '';
  try {
    if (installed) state = systemctl('show', UNIT, '-p', 'ActiveState', '-p', 'UnitFileState');
  } catch {
    // Nobody is logged in and nothing may run without a login: the service is not running.
  }
  return {
    installed,
    active: /^ActiveState=active$/m.test(state),
    startsAtBoot: /^UnitFileState=enabled$/m.test(state) && lingers(),
  };
}
