import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { hashMachineToken } from '@constructive-db/machine-protocol/token.js';

import { callPlatform, PlatformError } from './platform-call.js';
import { writePrivateJson } from './private-file.js';

const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 16_000];

const REASONS: Record<string, string> = {
  PAIRING_REFUSED:
    'This pairing code was already used, has expired (15 minutes), or the machine was revoked. Create a new one in the app.',
  DATABASE_TOO_OLD: 'This database is too old for this version of constructive-host.',
};

const isThisComputer = (host: string) =>
  host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d+){3}$/.test(host);

/** Why `value` may not carry a secret, or undefined when it may. */
export function refuseUrl(flag: string, value: string, secure: 'https' | 'wss'): string | undefined {
  const { protocol, hostname } = URL.canParse(value) ? new URL(value) : { protocol: '', hostname: '' };
  if (protocol === `${secure}:`) return undefined;
  if (`${protocol.replace(':', '')}s` === secure && isThisComputer(hostname)) return undefined;
  return `--${flag} must start with ${secure}://, but it is "${value}".`;
}

export interface PairingRequest {
  /** The host's own folder. */
  dir: string;
  apiUrl: string;
  /** How the platform's functions for machines are called: `appMachines` when their table is `app_machines`. */
  machines?: string;
  machineId: string;
  /** Works once. */
  code: string;
  /** What this machine already proves itself with, when it was paired before. */
  secret?: string;
  retryDelaysMs?: readonly number[];
}

export const pairingFile = (dir: string) => path.join(dir, 'pairing.json');

/**
 * Trades the one-time code for a secret made here; the platform learns only its hash.
 * The secret is on disk before the call: when the answer gets lost, the same command
 * run again shows the same secret, and that is the only one the platform still takes.
 */
export async function pairMachine({
  dir,
  apiUrl,
  machines = 'machines',
  machineId,
  code,
  secret: known,
  retryDelaysMs = RETRY_DELAYS_MS,
}: PairingRequest): Promise<{ ownerId: string; secret: string }> {
  const file = pairingFile(dir);
  const begun = fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { machineId: string; secret: string })
    : undefined;
  const secret =
    begun?.machineId === machineId
      ? begun.secret
      : (known ?? `host-${randomBytes(32).toString('hex')}`);
  writePrivateJson(file, { machineId, secret });

  const input = { machineId, code, nextTokenHash: hashMachineToken(secret) };
  for (let attempt = 0; ; attempt++) {
    try {
      const ownerId = await callPlatform<unknown>(apiUrl, `${machines}HostPair`, input);
      if (typeof ownerId !== 'string' || !ownerId) throw new Error('The platform did not say whose machine this is.');
      return { ownerId, secret };
    } catch (err) {
      if (!(err instanceof PlatformError)) throw err;
      if (!err.temporary) throw new Error(REASONS[err.code] ?? `The platform refused: ${err.message}`);
      const delay = retryDelaysMs[attempt];
      if (delay === undefined) throw new Error(`${err.message}. Run the same command again later.`);
      console.log(`${err.message}. Trying again in ${delay / 1000} s.`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
