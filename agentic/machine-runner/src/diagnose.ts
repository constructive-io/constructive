// Which layer of the path to the relay is broken, checked from the bottom up:
// local interface, raw IP, DNS, TLS, then the endpoint itself.

import dns from 'dns';
import net from 'net';
import os from 'os';
import tls from 'tls';

export type NetworkLayer = 'interface' | 'ip' | 'dns' | 'tls' | 'endpoint';

export interface Diagnosis {
  layer: NetworkLayer;
  message: string;
}

export interface NetworkProbes {
  hasInterface(): boolean;
  /** TCP to a public address by IP, so no name lookup is involved. */
  reachIp(ip: string): Promise<boolean>;
  /** The system resolver (getaddrinfo), which every ordinary connection uses. */
  lookup(host: string): Promise<string>;
  /** A query sent straight to DNS servers, bypassing the system resolver. */
  resolveDirect(host: string): Promise<string[]>;
  /** A TCP connection, or a verified TLS handshake when `secure`. */
  connect(host: string, port: number, secure: boolean): Promise<void>;
}

const PUBLIC_IPS = ['1.1.1.1', '8.8.8.8'];
const PROBE_TIMEOUT_MS = 5_000;
const PRIVATE_SUFFIXES = ['.local', '.internal', '.lan', '.corp', '.home', '.arpa', '.localhost'];

/** A name public DNS cannot know, and that should not be sent to it. */
const isPrivateName = (host: string): boolean => {
  const name = host.toLowerCase().replace(/\.$/, '');
  return !name.includes('.') || PRIVATE_SUFFIXES.some(suffix => name.endsWith(suffix));
};

function open(host: string, port: number, secure: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: net.isIP(host) ? undefined : host })
      : net.connect({ host, port });
    const fail = (err: Error) => {
      socket.destroy();
      reject(err);
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => fail(new Error('timed out')));
    socket.on('error', fail);
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      socket.destroy();
      resolve();
    });
  });
}

export const defaultProbes: NetworkProbes = {
  hasInterface: () =>
    Object.values(os.networkInterfaces()).some(addresses =>
      addresses?.some(address => !address.internal)
    ),
  reachIp: ip => open(ip, 443, false).then(() => true, () => false),
  lookup: async host => (await dns.promises.lookup(host)).address,
  resolveDirect: async host => {
    const resolver = new dns.promises.Resolver({ timeout: PROBE_TIMEOUT_MS, tries: 1 });
    resolver.setServers(PUBLIC_IPS);
    return resolver.resolve4(host);
  },
  connect: open
};

const reason = (err: unknown): string => {
  const { code, message } = err as { code?: string; message?: string };
  return code ?? message ?? String(err);
};

/**
 * Name the lowest layer that fails on the way to `target`. `cause` is what the
 * failed connection reported, used when every layer below the endpoint works.
 */
export async function diagnoseNetwork(
  target: string,
  cause: string,
  probes: NetworkProbes = defaultProbes
): Promise<Diagnosis> {
  const url = new URL(target);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const secure = url.protocol === 'wss:' || url.protocol === 'https:';
  const port = Number(url.port) || (secure ? 443 : 80);
  const local = host === 'localhost' || host === '::1' || host.startsWith('127.');

  if (!local) {
    if (!probes.hasInterface()) {
      return { layer: 'interface', message: 'no network interface is up' };
    }
    // A target that answers proves the path, even where public IPs are blocked.
    const reachable = await Promise.all(PUBLIC_IPS.map(ip => probes.reachIp(ip)));
    const rawOk = reachable.includes(true);

    if (!net.isIP(host)) {
      try {
        await probes.lookup(host);
      } catch (err) {
        let direct: string;
        if (isPrivateName(host)) {
          direct = 'a private name, so public DNS was not asked';
        } else {
          try {
            direct = `a direct DNS query answers ${(await probes.resolveDirect(host))[0]}`;
          } catch (directError) {
            direct = `a direct DNS query also fails (${reason(directError)})`;
          }
        }
        return {
          layer: 'dns',
          message:
            `DNS lookup for ${host} failing through the system resolver (${reason(err)}); ` +
            `${direct}; raw network ${rawOk ? 'OK' : 'unreachable'}`
        };
      }
    }

    if (!rawOk) {
      try {
        await probes.connect(host, port, false);
      } catch {
        return { layer: 'ip', message: `raw IP unreachable (${PUBLIC_IPS.join(', ')} and ${host})` };
      }
    }
  }

  if (secure) {
    try {
      await probes.connect(host, port, true);
    } catch (err) {
      return { layer: 'tls', message: `TLS connection to ${host}:${port} failing (${reason(err)})` };
    }
  }

  return { layer: 'endpoint', message: `relay endpoint ${host}:${port} failing (${cause})` };
}
