import { Mutex } from 'async-mutex';
import { rm } from 'fs/promises';
import { join } from 'path';
import {
  DEFAULT_MAX_TOKENS,
  EmbedModel,
  TaskType,
  TASK_PREFIXES,
  TextTooLongError,
  isModelDownloaded,
  truncateAndNormalize,
} from './models.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pipeline = any;

// The 8-bit model (onnx/model_quantized.onnx). The library's default is the much
// larger full-precision one, whose vectors differ from those already stored.
const MODEL_OPTIONS = {
  dtype: 'q8',
  // Give memory back after each text. The engine otherwise keeps it for reuse, and
  // a few long texts of different lengths can build up past the container's limit.
  session_options: { enableCpuMemArena: false },
} as const;

let loadedPipe: Pipeline | null = null;
let loadedModelName: string | null = null;
let loadError: Error | null = null;
const loadMutex = new Mutex();
const downloadInProgress = new Set<string>();

let _cacheDir: string | undefined;

export function configureCacheDir(dir: string): void {
  _cacheDir = dir;
}

let _maxTokens = DEFAULT_MAX_TOKENS;

export function configureMaxTokens(maxTokens: number): void {
  _maxTokens = maxTokens;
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

  import('@huggingface/transformers').then(async ({ pipeline, env }) => {
    if (dir) env.cacheDir = dir;
    env.allowLocalModels = true;
    env.allowRemoteModels = true;
    const hfToken = process.env.HUGGING_FACE_HUB_TOKEN ?? process.env.HF_TOKEN;
    if (hfToken) (env as Record<string, unknown>).auth_token = hfToken;
    console.log(`[embedder] Downloading ${model.xenova_id} …`);
    const p = await pipeline('feature-extraction', model.xenova_id, { cache_dir: dir, ...MODEL_OPTIONS });
    // Hold it in memory so the first embed after pull doesn't re-load.
    if (!loadedPipe) {
      loadedPipe = p;
      loadedModelName = model.name;
      console.log(`[embedder] ${model.xenova_id} downloaded and loaded`);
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
      const { pipeline, env } = await import('@huggingface/transformers');
      if (_cacheDir) env.cacheDir = _cacheDir;
      env.allowLocalModels = true;
      env.allowRemoteModels = false; // Load from cache only — pull must be done first.
      const hfToken = process.env.HUGGING_FACE_HUB_TOKEN ?? process.env.HF_TOKEN;
      if (hfToken) (env as Record<string, unknown>).auth_token = hfToken;

      console.log(`[embedder] Loading ${model.xenova_id} …`);
      loadedPipe = await pipeline('feature-extraction', model.xenova_id, { cache_dir: _cacheDir, ...MODEL_OPTIONS });
      loadedModelName = model.name;
      console.log('[embedder] Model ready');
      return loadedPipe;
    } catch (err) {
      loadError = err instanceof Error ? err : new Error(String(err));
      throw loadError;
    }
  });
}

// Checks every text before any is embedded, so a refused request costs little.
function assertWithinLimit(p: Pipeline, texts: string[], model: EmbedModel, task: TaskType): void {
  const limit = Math.min(_maxTokens, model.max_tokens);
  texts.forEach((text, i) => {
    const tokens: number = p.tokenizer.encode(TASK_PREFIXES[task] + text).length;
    if (tokens > limit) {
      throw new TextTooLongError(`Text at index ${i} is too long: ${tokens} tokens (max ${limit})`);
    }
  });
}

async function embedWith(p: Pipeline, text: string, task: TaskType, dimensions: number): Promise<number[]> {
  const output = await p(TASK_PREFIXES[task] + text, { pooling: 'mean', normalize: false });
  const fullVec = Array.from(output.data as Float32Array) as number[];
  return truncateAndNormalize(fullVec, dimensions);
}

export async function embed(
  text: string,
  model: EmbedModel,
  task: TaskType = 'search_document',
  dimensions: number = model.dimensions,
): Promise<number[]> {
  const p = await ensureLoaded(model);
  assertWithinLimit(p, [text], model, task);
  return embedWith(p, text, task, dimensions);
}

// Texts go through the model one at a time on purpose. The quantized model picks
// its rounding from everything in the batch, so batching changes a text's vector
// depending on its neighbours. On CPU, batching isn't faster either.
export async function embedBatch(
  texts: string[],
  model: EmbedModel,
  task: TaskType = 'search_document',
  dimensions: number = model.dimensions,
): Promise<number[][]> {
  const p = await ensureLoaded(model);
  assertWithinLimit(p, texts, model, task);
  const results: number[][] = [];
  for (const text of texts) {
    results.push(await embedWith(p, text, task, dimensions));
    // Inference blocks the event loop; let other requests in between texts.
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  return results;
}
