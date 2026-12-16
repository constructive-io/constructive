import type { OriginFinding } from './ensure-origins';
import type { AppOrigins } from './origins';
import { refreshNote } from './server-refresh';

export type Endpoint = 'api' | 'auth' | 'admin';

/** A browser preflight from `origin` to the app's `endpoint`; null when nothing answered. */
export type ProbeResult = { origin: string; endpoint: Endpoint; allowed: boolean | null };

export type DoctorVerdict =
  | 'healthy'
  | 'fixed'
  | 'needs-fix'
  | 'waiting-for-server'
  | 'needs-owner'
  | 'needs-sign-in'
  | 'signed-out'
  | 'blocked'
  | 'unreachable';

export type DoctorInput = {
  origins: AppOrigins;
  before: ProbeResult[];
  findings: OriginFinding[];
  after: ProbeResult[];
  /** True when doctor only probed without attempting CORS repairs (`--check-only`). */
  checkOnly?: boolean;
  /** Optional host-specific next-step overrides (e.g., Desktop Settings vs CLI commands). */
  nextHints?: Partial<Record<DoctorVerdict, string>>;
};

const DEFAULT_NEXT: Record<DoctorVerdict, string> = {
  healthy: 'Browser access is fine. If pages still fail, read the failures reported by app verify.',
  fixed: 'Run app verify to check the pages.',
  'needs-fix':
    'One or more app origins were refused by CORS preflight and no changes were made. Run app doctor without --check-only to add missing origins and refresh the server.',
  'waiting-for-server':
    'The backend lists every origin, but its server is still answering from a cached copy. Wait up to 5 minutes and run app doctor again; do not work around CORS in app code or a proxy.',
  'needs-owner':
    'The backend lists every origin, but refreshing the server copy requires an app owner session. Sign in to the app as its owner (e.g., `constructive app login`) and run app doctor again.',
  'needs-sign-in':
    'The backend asks for a fresh sign-in to change a CORS list older than 6 hours. Sign in again and re-run app doctor.',
  'signed-out':
    'The backend refused the Constructive session. Sign in again and re-run app doctor.',
  blocked: 'A CORS list could not change for the reason above. Do not work around it in app code.',
  unreachable:
    'One or more app API endpoints did not answer at all, so this is not CORS: check the backend or network and try again.'
};

function verdictOf({ before, findings, after, checkOnly }: DoctorInput): DoctorVerdict {
  const statuses = new Set(findings.map((f) => f.status));
  if (statuses.has('signed-out')) return 'signed-out';
  if (statuses.has('needs-sign-in')) return 'needs-sign-in';
  if (statuses.has('failed')) return 'blocked';
  const probes = after.length > 0 ? after : before;
  if (probes.length > 0 && probes.every((p) => p.allowed === null)) return 'unreachable';
  if (probes.some((p) => p.allowed === false)) {
    if (checkOnly || findings.length === 0) return 'needs-fix';
    const ownerless = findings.some((f) => f.refresh?.status === 'no-owner-session');
    return ownerless ? 'needs-owner' : 'waiting-for-server';
  }
  if (probes.some((p) => p.allowed === null)) return 'unreachable';
  const refreshed = findings.some((f) => f.refresh?.status === 'refreshed');
  return statuses.has('added') || refreshed ? 'fixed' : 'healthy';
}

function probeLines(probes: ProbeResult[]): string[] {
  const byOrigin = new Map<string, ProbeResult[]>();
  for (const probe of probes) {
    byOrigin.set(probe.origin, [...(byOrigin.get(probe.origin) ?? []), probe]);
  }
  return [...byOrigin].map(([origin, list]) => {
    const refused = list.filter((p) => p.allowed === false).map((p) => p.endpoint);
    const silent = list.filter((p) => p.allowed === null).map((p) => p.endpoint);
    const state =
      refused.length === 0 && silent.length === 0
        ? 'allowed'
        : [
          refused.length ? `refused by ${refused.join(', ')}` : '',
          silent.length ? `no answer from ${silent.join(', ')}` : ''
        ]
          .filter(Boolean)
          .join('; ');
    return `- from ${origin}: ${state}`;
  });
}

function findingLine(f: OriginFinding): string {
  const refresh = f.refresh ? `; ${refreshNote(f.refresh)}` : '';
  if (f.status === 'ok') {
    return `- ${f.surface}: already lists ${f.origins.join(', ') || 'nothing'}${refresh}`;
  }
  if (f.status === 'added') return `- ${f.surface}: added ${f.added.join(', ')}${refresh}`;
  return `- ${f.surface}: ${f.status}: ${f.message ?? ''}`.trimEnd();
}

export function doctorReport(input: DoctorInput): { verdict: DoctorVerdict; text: string } {
  const verdict = verdictOf(input);
  const { origins } = input;
  const next = input.nextHints?.[verdict] ?? DEFAULT_NEXT[verdict];
  const lines = [
    'Where the app runs:',
    `- Preview: ${origins.preview ?? 'unknown (no dev server origin given)'}`,
    `- Site: ${origins.site ?? 'none yet (Deploy creates it and adds its origin)'}`,
    `- Dashboard: ${origins.dashboard ?? 'unknown'}`
  ];
  if (input.before.length > 0) {
    lines.push('', 'Browser calls to the app API before:', ...probeLines(input.before));
  }
  if (input.findings.length > 0) {
    lines.push('', 'CORS lists:', ...input.findings.map(findingLine));
  }
  if (input.after.length > 0) {
    lines.push('', 'Browser calls to the app API after:', ...probeLines(input.after));
  }
  lines.push(
    '',
    "File uploads follow the storage lists: the backend rewrites each bucket's CORS rule from them in a background job.",
    `Next: ${next}`
  );
  return { verdict, text: lines.join('\n') };
}
