import { doctorReport, type DoctorVerdict, type Endpoint, type ProbeResult } from './doctor-report';
import { ensureAppOrigins, type OriginFinding, type OriginsBackend } from './ensure-origins';
import { apiOrigins, type AppOrigins } from './origins';
import { probeOrigins } from './origins-backend';

export type AppDoctorOptions = {
  backend: OriginsBackend;
  endpoints: Partial<Record<Endpoint, string>>;
  origins: AppOrigins;
  /** When false, probes and reports without modifying CORS rows. Defaults to true. */
  fix?: boolean;
  nextHints?: Partial<Record<DoctorVerdict, string>>;
  settleTries?: number;
  settleGapMs?: number;
};

export type AppDoctorResult = {
  verdict: DoctorVerdict;
  text: string;
  origins: AppOrigins;
  before: ProbeResult[];
  findings: OriginFinding[];
  after: ProbeResult[];
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function probeSettled(
  probe: () => Promise<ProbeResult[]>,
  tries: number,
  gapMs: number
): Promise<ProbeResult[]> {
  let results = await probe();
  for (let i = 1; i < tries && results.some((p) => p.allowed === false); i += 1) {
    await sleep(gapMs);
    results = await probe();
  }
  return results;
}

/**
 * Host-neutral CORS & origins doctor: probes preflight from each app origin,
 * optionally repairs `cors_settings` + storage `allowed_origins` + refreshes server cache,
 * and re-probes until settled.
 */
export async function runAppDoctor(options: AppDoctorOptions): Promise<AppDoctorResult> {
  const callers = apiOrigins(options.origins);
  const before = await probeOrigins(options.endpoints, callers);
  const fix = options.fix !== false;
  const findings = fix
    ? await ensureAppOrigins(options.backend, options.origins, {
      staleServer: before.some((p) => p.allowed === false)
    })
    : [];
  const acted = findings.some((f) => f.status === 'added' || f.refresh?.status === 'refreshed');
  const after = acted
    ? await probeSettled(
      () => probeOrigins(options.endpoints, callers),
      options.settleTries ?? 4,
      options.settleGapMs ?? 1_500
    )
    : [];
  const report = doctorReport({
    origins: options.origins,
    before,
    findings,
    after,
    checkOnly: !fix,
    nextHints: options.nextHints
  });
  return {
    verdict: report.verdict,
    text: report.text,
    origins: options.origins,
    before,
    findings,
    after
  };
}
