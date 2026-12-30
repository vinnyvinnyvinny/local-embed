import { Mutex } from 'async-mutex';
import { existsSync } from 'fs';
import { rename, rm } from 'fs/promises';
import {
  DEFAULT_MAX_TOKENS,
  EmbedModel,
  TaskType,
  TASK_PREFIXES,
  TextTooLongError,
  isModelDownloaded,
  modelDir,
  truncateAndNormalize,
} from './models.js';
import { fetchWithStallLimit } from './timeouts.js';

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

const DOWNLOAD_STALL_MS = 60_000;

let loadedPipe: Pipeline | null = null;
let loadedModelName: string | null = null;
const loadMutex = new Mutex();
const downloadInProgress = new Set<string>();
const downloadErrors = new Map<string, string>();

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

// Why the last download failed, or null if it didn't.
export function getDownloadError(modelName: string): string | null {
  return downloadErrors.get(modelName) ?? null;
}

export function isDownloaded(model: EmbedModel): boolean {
  if (!_cacheDir) return false;
  return isModelDownloaded(model, _cacheDir);
}

async function createPipeline(model: EmbedModel, allowDownload: boolean): Promise<Pipeline> {
  // ONNX Runtime otherwise sends usage events to Microsoft. It must be told before it loads.
  process.env['ORT_DISABLE_TELEMETRY'] = '1';
  const { pipeline, env } = await import('@huggingface/transformers');
  if (_cacheDir) env.cacheDir = _cacheDir;
  env.allowLocalModels = true;
  env.allowRemoteModels = allowDownload;
  // The library's own "revision" option would look for the files in another folder, and download them again.
  env.remotePathTemplate = `{model}/resolve/${model.revision}/`;
  env.fetch = fetchWithStallLimit(DOWNLOAD_STALL_MS);
  return pipeline('feature-extraction', model.xenova_id, { cache_dir: _cacheDir, ...MODEL_OPTIONS });
}

// Fetches any missing files and loads the model. If all the files were already
// there but won't load, one is damaged, so fetch a fresh set. The old set is put
// back if that fails.
async function downloadAndLoad(model: EmbedModel): Promise<Pipeline> {
  const hadAllFiles = isDownloaded(model);
  try {
    return await createPipeline(model, true);
  } catch (err) {
    if (!hadAllFiles || !_cacheDir) throw err;
    console.error(`[embedder] ${model.name} won't load, downloading a fresh copy:`, errorMessage(err));
    const dir = modelDir(model, _cacheDir);
    const damaged = `${dir}.damaged`;
    await rm(damaged, { recursive: true, force: true });
    await rename(dir, damaged);
    try {
      const pipe = await createPipeline(model, true);
      await rm(damaged, { recursive: true, force: true });
      return pipe;
    } catch (retryErr) {
      await rm(dir, { recursive: true, force: true });
      await rename(damaged, dir);
      throw retryErr;
    }
  }
}

function errorMessage(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // Network errors often say only "terminated" or "fetch failed", with the reason in the cause.
  return err.cause instanceof Error ? `${err.message} (${err.cause.message})` : err.message;
}

// Trigger a background download. The result settles once it has finished or failed,
// and never rejects: getDownloadError() says what went wrong.
export async function startDownload(model: EmbedModel): Promise<void> {
  if (downloadInProgress.has(model.name)) return;
  downloadInProgress.add(model.name);
  downloadErrors.delete(model.name);
  console.log(`[embedder] Downloading ${model.xenova_id} …`);

  await downloadAndLoad(model).then(pipe => {
    console.log(`[embedder] ${model.xenova_id} downloaded`);
    // Hold it in memory so the first embed after pull doesn't re-load.
    if (!loadedPipe) {
      loadedPipe = pipe;
      loadedModelName = model.name;
    }
  }).catch((err: unknown) => {
    downloadErrors.set(model.name, errorMessage(err));
    console.error(`[embedder] Download failed for ${model.name}:`, errorMessage(err));
  }).finally(() => {
    downloadInProgress.delete(model.name);
  });
}

// Also clears up after a partial download. Returns false if there was nothing to delete.
export async function deleteModel(model: EmbedModel): Promise<boolean> {
  if (!_cacheDir) return false;
  const dir = modelDir(model, _cacheDir);
  if (!existsSync(dir)) return false;
  await rm(dir, { recursive: true });
  downloadErrors.delete(model.name);
  if (loadedModelName === model.name) {
    loadedPipe = null;
    loadedModelName = null;
  }
  return true;
}

export async function ensureLoaded(model: EmbedModel): Promise<Pipeline> {
  if (loadedPipe && loadedModelName === model.name) return loadedPipe;

  return loadMutex.runExclusive(async () => {
    if (loadedPipe && loadedModelName === model.name) return loadedPipe;

    // Unload a different model if one is currently in memory.
    loadedPipe = null;
    loadedModelName = null;

    // Load from disk only — pull must be done first. A failure isn't remembered,
    // so the next request tries again.
    console.log(`[embedder] Loading ${model.xenova_id} …`);
    loadedPipe = await createPipeline(model, false);
    loadedModelName = model.name;
    console.log('[embedder] Model ready');
    return loadedPipe;
  });
}

const tokensIn = (p: Pipeline, text: string, task: TaskType): number => p.tokenizer.encode(TASK_PREFIXES[task] + text).length;

/** How many tokens the model reads for these texts, including the task's prefix. */
export async function countTokens(texts: string[], model: EmbedModel, task: TaskType): Promise<number> {
  const p = await ensureLoaded(model);
  return texts.reduce((sum, text) => sum + tokensIn(p, text, task), 0);
}

// Checks every text before any is embedded, so a refused request costs little.
function assertWithinLimit(p: Pipeline, texts: string[], model: EmbedModel, task: TaskType): void {
  const limit = Math.min(_maxTokens, model.max_tokens);
  texts.forEach((text, i) => {
    const tokens = tokensIn(p, text, task);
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
