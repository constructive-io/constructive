// Finds which layer of the path to a backend host is broken, and remembers each
// host's last address that worked.

import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';

import { errorMessageOf } from './resilience.js';

export type NetworkLayer = 'interface' | 'raw-ip' | 'dns' | 'tls' | 'app';

export interface Diagnosis {
  /** First failing layer, or null when every layer answered. */
  layer: NetworkLayer | null;
  detail: string;
}

export interface NetworkProbes {
  hasInterface(): boolean;
  reachIp(): Promise<void>;
  systemResolve(host: string): Promise<string>;
  directResolve(host: string): Promise<string>;
  handshake(host: string, address: string, port: number, secure: boolean): Promise<void>;
}

const PROBE_TIMEOUT_MS = 5_000;
const PUBLIC_RESOLVERS = ['1.1.1.1', '8.8.8.8'];
const PRIVATE_SUFFIXES = ['.local', '.internal', '.lan', '.corp', '.home', '.arpa', '.localhost'];

/** A name public DNS cannot know, and that should not be sent to it. */
const isPrivateName = (host: string): boolean => {
  const name = host.toLowerCase().replace(/\.$/, '');
  return !name.includes('.') || PRIVATE_SUFFIXES.some((suffix) => name.endsWith(suffix));
};

function connectProbe(socket: net.Socket, event: 'connect' | 'secureConnect'): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.setTimeout(PROBE_TIMEOUT_MS, () => socket.destroy(new Error('ETIMEDOUT')));
    socket.once('error', reject);
    socket.once(event, () => {
      socket.destroy();
      resolve();
    });
  });
}

export const systemProbes: NetworkProbes = {
  hasInterface: () =>
    Object.values(os.networkInterfaces()).some((list) => list?.some((i) => !i.internal)),
  reachIp: () => connectProbe(net.connect({ host: '1.1.1.1', port: 443 }), 'connect'),
  systemResolve: async (host) => (await dns.promises.lookup(host, { family: 4 })).address,
  directResolve: async (host) => {
    const resolver = new dns.promises.Resolver({ timeout: PROBE_TIMEOUT_MS, tries: 1 });
    resolver.setServers(PUBLIC_RESOLVERS);
    return (await resolver.resolve4(host))[0];
  },
  handshake: (host, address, port, secure) =>
    secure
      ? connectProbe(tls.connect({ host: address, port, servername: host }), 'secureConnect')
      : connectProbe(net.connect({ host: address, port }), 'connect'),
};

export async function diagnoseNetwork(
  url: string,
  probes: NetworkProbes = systemProbes,
): Promise<Diagnosis> {
  const target = new URL(url);
  const host = target.hostname.replace(/^\[|\]$/g, '');
  const secure = target.protocol === 'https:' || target.protocol === 'wss:';
  const port = Number(target.port) || (secure ? 443 : 80);
  const local = host === 'localhost' || host.endsWith('.localhost') || net.isIP(host) !== 0;
  const fail = (layer: NetworkLayer, detail: string): Diagnosis => ({ layer, detail });

  let address = host;
  if (!local) {
    if (!probes.hasInterface()) return fail('interface', 'no local network interface is up');
    // Some networks block public addresses, so this only counts if the host also fails to resolve.
    const rawError = await probes.reachIp().then(
      (): string | null => null,
      (err: unknown) => errorMessageOf(err),
    );
    try {
      address = await probes.systemResolve(host);
    } catch (err) {
      if (rawError) return fail('raw-ip', `cannot reach a public IP address (${rawError})`);
      const direct = isPrivateName(host)
        ? 'a private name, so public DNS was not asked'
        : await probes.directResolve(host).then(
          (ip) => `a direct DNS query answers ${ip}, so the system resolver is broken`,
          () => 'a direct DNS query fails too',
        );
      return fail(
        'dns',
        `DNS lookup for ${host} failing (${errorMessageOf(err)}); raw network OK; ${direct}`,
      );
    }
  }
  try {
    await probes.handshake(host, address, port, secure);
  } catch (err) {
    return fail(
      'tls',
      `${secure ? 'TLS' : 'TCP'} connection to ${host}:${port} failing (${errorMessageOf(err)})`,
    );
  }
  return { layer: null, detail: `network path to ${host}:${port} is OK` };
}

/**
 * A `lookup` for sockets that falls back to the addresses that last resolved.
 * Only the address changes: TLS still verifies the certificate against the host name.
 */
export function createFallbackLookup(
  cacheFile: string,
  lookup: typeof dns.lookup = dns.lookup,
): net.LookupFunction {
  let cache: Record<string, dns.LookupAddress[]> = {};
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as typeof cache;
  } catch {
    // No cache yet.
  }
  return (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (err, addresses) => {
      const known = cache[hostname];
      const found = err ? known : addresses;
      if (!found?.length) return callback(err, '', 0);
      if (!err && JSON.stringify(known) !== JSON.stringify(addresses)) {
        cache[hostname] = addresses;
        try {
          fs.mkdirSync(path.dirname(cacheFile), { recursive: true, mode: 0o700 });
          fs.writeFileSync(cacheFile, JSON.stringify(cache), { mode: 0o600 });
        } catch {
          // The cache is only a fallback.
        }
      }
      if (options.all) callback(null, found);
      else callback(null, found[0].address, found[0].family);
    });
  };
}
