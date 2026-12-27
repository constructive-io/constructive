import { canonical } from '../app-spec/seed-refs';
import type { SeedRow } from '../app-spec/types';
import { runSeedStep, type RunSeedStepInput, type SeedStepResult } from './seed-step';

export function mergeSeedRows(
  current: Record<string, SeedRow[]> | undefined,
  incoming: Record<string, SeedRow[]>
): Record<string, SeedRow[]> {
  const merged = new Map(Object.entries(current ?? {}));
  for (const [table, rows] of Object.entries(incoming)) {
    if (!rows.length) continue;
    const old = merged.get(table) ?? [];
    const includesPrefix = old.length <= rows.length && old.every((row, i) => canonical(row) === canonical(rows[i]));
    merged.set(table, includesPrefix ? rows : [...old, ...rows]);
  }
  return Object.fromEntries(merged);
}

export type AppSeedPipelineOptions<Context, Preview, Verification, Commit> = {
  signal?: AbortSignal;
  /** Resolve the owner session, live metadata, approved seed plan, and any host state. */
  prepare: (signal?: AbortSignal) => Promise<{ context: Context; seed: Omit<RunSeedStepInput, 'signal'> | null }>;
  /** Checkpoint the seed result or record a sign-in-only run before preview. */
  afterSeed?: (context: Context, result: SeedStepResult | null, signal?: AbortSignal) => Promise<void>;
  startPreview: (context: Context, signal?: AbortSignal) => Promise<Preview>;
  verify: (context: Context, preview: Preview, signal?: AbortSignal) => Promise<Verification>;
  commit: (context: Context, result: SeedStepResult | null, signal?: AbortSignal) => Promise<Commit>;
};

export async function runAppSeedPipeline<Context, Preview, Verification, Commit>({
  signal, prepare, afterSeed, startPreview, verify, commit
}: AppSeedPipelineOptions<Context, Preview, Verification, Commit>): Promise<{
  seed: SeedStepResult | null;
  preview: Preview;
  verification: Verification;
  commit: Commit;
}> {
  signal?.throwIfAborted();
  const { context, seed: input } = await prepare(signal);
  signal?.throwIfAborted();
  const seed = input ? await runSeedStep({ ...input, signal }) : null;
  await afterSeed?.(context, seed, signal);
  signal?.throwIfAborted();
  const preview = await startPreview(context, signal);
  signal?.throwIfAborted();
  const verification = await verify(context, preview, signal);
  signal?.throwIfAborted();
  return { seed, preview, verification, commit: await commit(context, seed, signal) };
}
