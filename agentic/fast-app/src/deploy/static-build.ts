import { promises as fs } from 'node:fs';
import path from 'node:path';

import { collectStaticFiles, type StaticFile } from './route-upload';

const outputDirs = ['out', 'dist', 'build'];

export function isReservedStaticPath(logicalPath: string): boolean {
  return logicalPath === '.well-known' || logicalPath.startsWith('.well-known/');
}

async function isDirectory(dir: string): Promise<boolean> {
  try {
    return (await fs.stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

export async function findStaticBuildOutput(appDir: string): Promise<string | null> {
  for (const candidate of outputDirs) {
    const dir = path.join(appDir, candidate);
    if (await isDirectory(dir)) return dir;
  }
  return null;
}

export type PrepareStaticDeployOptions = {
  appDir: string;
  build: (appDir: string, signal?: AbortSignal) => Promise<void>;
  onHashing?: (outputDir: string) => Promise<void> | void;
  signal?: AbortSignal;
};

export async function prepareStaticDeploy({
  appDir, build, onHashing, signal
}: PrepareStaticDeployOptions): Promise<{ outputDir: string; files: StaticFile[]; omittedWellKnown: boolean }> {
  signal?.throwIfAborted();
  await build(appDir, signal);
  signal?.throwIfAborted();
  const outputDir = await findStaticBuildOutput(appDir);
  if (!outputDir) {
    throw new Error(`No static output directory found — expected ${outputDirs.join('/, ')}/ under ${appDir}.`);
  }
  signal?.throwIfAborted();
  await onHashing?.(outputDir);
  signal?.throwIfAborted();
  const [files, omittedWellKnown] = await Promise.all([
    collectStaticFiles(outputDir, isReservedStaticPath),
    isDirectory(path.join(outputDir, '.well-known'))
  ]);
  signal?.throwIfAborted();
  if (!files.length) throw new Error(`The build produced an empty output directory (${outputDir}).`);
  return { outputDir, files, omittedWellKnown };
}
