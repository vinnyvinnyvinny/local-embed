import { Mutex } from 'async-mutex';
import { rm } from 'fs/promises';
import { join } from 'path';
import { EmbedModel, TaskType, TASK_PREFIXES, isModelDownloaded, truncateAndNormalize } from './models.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pipeline = any;

let loadedPipe: Pipeline | null = null;
let loadedModelName: string | null = null;
let loadError: Error | null = null;
const loadMutex = new Mutex();
const downloadInProgress = new Set<string>();

let _cacheDir: string | undefined;

export function configureCacheDir(dir: string): void {
  _cacheDir = dir;
}

export function getCacheDir(): string | undefined {
  return _cacheDir;
}

export function isLoaded(): boolean {
  return loadedPipe !== null;
}

export function getLoadedModelName(): string | null {
  return loadedModelName;
}

export function isDownloadInProgress(modelName: string): boolean {
  return downloadInProgress.has(modelName);
}

export function isDownloaded(model: EmbedModel): boolean {
  if (!_cacheDir) return false;
  return isModelDownloaded(model, _cacheDir);
}

// Trigger a background download; does not block the caller.
export function startDownload(model: EmbedModel): void {
  if (downloadInProgress.has(model.name)) return;
  downloadInProgress.add(model.name);
  // Reset load error so a subsequent embed can retry after pull completes.
  loadError = null;

  const dir = _cacheDir;

  import('@xenova/transformers').then(async ({ pipeline, env }) => {
    if (dir) env.cacheDir = dir;
    env.allowLocalModels = true;
    env.allowRemoteModels = true;
    const hfToken = process.env.HUGGING_FACE_HUB_TOKEN ?? process.env.HF_TOKEN;
    if (hfToken) (env as Record<string, unknown>).auth_token = hfToken;
    console.log(`[embedder] Downloading ${model.xenova_id} …`);
    const p = await pipeline('feature-extraction', model.xenova_id, { cache_dir: dir });
    // Hold it in memory so the first embed after pull doesn't re-load.
    if (!loadedPipe) {
      loadedPipe = p;
      loadedModelName = model.name;
      console.log(`[embedder] ${model.xenova_id} downloaded and loaded`);
    } else {
      // Another load beat us — dispose the abandoned pipeline to free WASM memory.
      (p as { dispose?: () => void }).dispose?.();
    }
  }).catch((err: unknown) => {
    console.error(`[embedder] Download failed for ${model.name}:`, err instanceof Error ? err.message : err);
  }).finally(() => {
    downloadInProgress.delete(model.name);
  });
}

export async function deleteModel(model: EmbedModel): Promise<boolean> {
  if (!_cacheDir) return false;
  const [org, modelName] = model.xenova_id.split('/');
  const modelDir = join(_cacheDir, org, modelName);
  if (!isModelDownloaded(model, _cacheDir)) return false;
  await rm(modelDir, { recursive: true });
  if (loadedModelName === model.name) {
    loadedPipe = null;
    loadedModelName = null;
    loadError = null;
  }
  return true;
}

export async function ensureLoaded(model: EmbedModel): Promise<Pipeline> {
  if (loadedPipe && loadedModelName === model.name) return loadedPipe;

  return loadMutex.runExclusive(async () => {
    if (loadedPipe && loadedModelName === model.name) return loadedPipe;

    // Unload a different model if one is currently in memory.
    if (loadedPipe && loadedModelName !== model.name) {
      loadedPipe = null;
      loadedModelName = null;
      loadError = null;
    }

    if (loadError) throw loadError;

    try {
      const { pipeline, env } = await import('@xenova/transformers');
      if (_cacheDir) env.cacheDir = _cacheDir;
      env.allowLocalModels = true;
      env.allowRemoteModels = false; // Load from cache only — pull must be done first.
      const hfToken = process.env.HUGGING_FACE_HUB_TOKEN ?? process.env.HF_TOKEN;
      if (hfToken) (env as Record<string, unknown>).auth_token = hfToken;

      console.log(`[embedder] Loading ${model.xenova_id} …`);
      loadedPipe = await pipeline('feature-extraction', model.xenova_id, { cache_dir: _cacheDir });
      loadedModelName = model.name;
      console.log('[embedder] Model ready');
      return loadedPipe;
    } catch (err) {
      loadError = err instanceof Error ? err : new Error(String(err));
      throw loadError;
    }
  });
}

export async function embed(
  text: string,
  model: EmbedModel,
  task: TaskType = 'search_document',
  dimensions: number = model.dimensions,
): Promise<number[]> {
  const p = await ensureLoaded(model);
  const prefixed = TASK_PREFIXES[task] + text;
  const output = await p(prefixed, { pooling: 'mean', normalize: false });
  const fullVec = Array.from(output.data as Float32Array) as number[];
  output.dispose();
  return truncateAndNormalize(fullVec, dimensions);
}

export async function embedBatch(
  texts: string[],
  model: EmbedModel,
  task: TaskType = 'search_document',
  dimensions: number = model.dimensions,
): Promise<number[][]> {
  const p = await ensureLoaded(model);
  const prefixed = texts.map(t => TASK_PREFIXES[task] + t);
  const output = await p(prefixed, { pooling: 'mean', normalize: false });

  // Always read full model dimensions from the output, then truncate.
  const fullDims = model.dimensions;
  const data = Array.from(output.data as Float32Array) as number[];
  output.dispose();

  const results: number[][] = [];
  for (let i = 0; i < texts.length; i++) {
    const fullVec = data.slice(i * fullDims, (i + 1) * fullDims);
    results.push(truncateAndNormalize(fullVec, dimensions));
  }

  return results;
}
