import { Mutex } from 'async-mutex';
import { DEFAULT_MODEL } from './models.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pipeline = any;

let pipe: Pipeline | null = null;
let loadError: Error | null = null;
const loadMutex = new Mutex();

let cacheDir: string | undefined;

export function configureCacheDir(dir: string): void {
  cacheDir = dir;
}

export function isLoaded(): boolean {
  return pipe !== null;
}

export async function ensureLoaded(): Promise<Pipeline> {
  if (pipe) return pipe;

  return loadMutex.runExclusive(async () => {
    if (pipe) return pipe;
    if (loadError) throw loadError;

    try {
      // Dynamic import — @xenova/transformers is ESM-only and large; import once.
      const { pipeline, env } = await import('@xenova/transformers');

      if (cacheDir) {
        env.cacheDir = cacheDir;
      }

      // Suppress verbose model-load progress logs.
      env.allowLocalModels = true;
      env.allowRemoteModels = true;

      console.log(`[embedder] Loading ${DEFAULT_MODEL.xenova_id} …`);
      pipe = await pipeline('feature-extraction', DEFAULT_MODEL.xenova_id, {
        cache_dir: cacheDir,
      });
      console.log('[embedder] Model ready');
      return pipe;
    } catch (err) {
      loadError = err instanceof Error ? err : new Error(String(err));
      throw loadError;
    }
  });
}

function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return norm === 0 ? vec : vec.map(v => v / norm);
}

export async function embed(text: string): Promise<number[]> {
  const p = await ensureLoaded();
  const prefixed = DEFAULT_MODEL.task_prefix + text;
  const output = await p(prefixed, { pooling: 'mean', normalize: false });
  const vec = Array.from(output.data as Float32Array) as number[];
  return l2Normalize(vec);
}

export async function embedBatch(texts: string[]): Promise<number[][]> {
  const p = await ensureLoaded();
  const prefixed = texts.map(t => DEFAULT_MODEL.task_prefix + t);
  const output = await p(prefixed, { pooling: 'mean', normalize: false });

  const dims = DEFAULT_MODEL.dimensions;
  const data = Array.from(output.data as Float32Array) as number[];
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i++) {
    const slice = data.slice(i * dims, (i + 1) * dims);
    results.push(l2Normalize(slice));
  }

  return results;
}
