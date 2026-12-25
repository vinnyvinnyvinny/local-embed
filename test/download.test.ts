import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

const { pipeline } = vi.hoisted(() => ({ pipeline: vi.fn() }));
vi.mock('@huggingface/transformers', () => ({ env: {}, pipeline }));

import * as embedder from '../src/embedder.js';
import { DEFAULT_MODEL as MODEL, isModelDownloaded, modelDir } from '../src/models.js';

const FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];
const fakePipe = () => ({});
let cache: string;

function writeFiles(files: string[], content = 'good'): void {
  for (const file of files) {
    const path = join(modelDir(MODEL, cache), file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}
const readModel = () => readFileSync(join(modelDir(MODEL, cache), FILES[3]), 'utf8');

async function pull(): Promise<void> {
  embedder.startDownload(MODEL);
  await vi.waitFor(() => expect(embedder.isDownloadInProgress(MODEL.name)).toBe(false));
}

beforeEach(() => {
  cache = mkdtempSync(join(tmpdir(), 'embed-test-'));
  embedder.configureCacheDir(cache);
  pipeline.mockReset();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await embedder.deleteModel(MODEL); // also unloads it
  rmSync(cache, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('isModelDownloaded', () => {
  it('needs every file, not just the folder', () => {
    mkdirSync(modelDir(MODEL, cache), { recursive: true });
    expect(isModelDownloaded(MODEL, cache)).toBe(false);
    writeFiles(FILES.slice(0, 3));
    expect(isModelDownloaded(MODEL, cache)).toBe(false);
    writeFiles(FILES);
    expect(isModelDownloaded(MODEL, cache)).toBe(true);
  });
});

describe('download', () => {
  it('reports a failure, then clears it when a retry works', async () => {
    pipeline.mockImplementationOnce(async () => { writeFiles(FILES.slice(0, 2)); throw new Error('terminated', { cause: new Error('other side closed') }); });
    await pull();
    expect(embedder.getDownloadError(MODEL.name)).toBe('terminated (other side closed)');
    expect(embedder.isDownloaded(MODEL)).toBe(false);

    pipeline.mockImplementationOnce(async () => { writeFiles(FILES); return fakePipe(); });
    await pull();
    expect(embedder.getDownloadError(MODEL.name)).toBeNull();
    expect(embedder.isDownloaded(MODEL)).toBe(true);
    expect(embedder.isLoaded()).toBe(true);
  });

  it('replaces a complete but damaged copy', async () => {
    writeFiles(FILES, 'damaged');
    pipeline.mockRejectedValueOnce(new Error('bad file'));
    pipeline.mockImplementationOnce(async () => { writeFiles(FILES); return fakePipe(); });
    await pull();
    expect(readModel()).toBe('good');
    expect(embedder.getDownloadError(MODEL.name)).toBeNull();
    expect(existsSync(`${modelDir(MODEL, cache)}.damaged`)).toBe(false);
  });

  it('keeps the old copy if the replacement fails', async () => {
    writeFiles(FILES, 'original');
    pipeline.mockRejectedValueOnce(new Error('bad file'));
    pipeline.mockImplementationOnce(async () => { writeFiles(FILES.slice(0, 1)); throw new Error('network down'); });
    await pull();
    expect(readModel()).toBe('original');
    expect(embedder.getDownloadError(MODEL.name)).toBe('network down');
  });

  it('can delete a partial download', async () => {
    writeFiles(FILES.slice(0, 1));
    expect(await embedder.deleteModel(MODEL)).toBe(true);
    expect(await embedder.deleteModel(MODEL)).toBe(false);
  });
});

describe('ensureLoaded', () => {
  it('tries again after a failed load', async () => {
    pipeline.mockRejectedValueOnce(new Error('not there yet'));
    await expect(embedder.ensureLoaded(MODEL)).rejects.toThrow('not there yet');
    writeFiles(FILES);
    pipeline.mockResolvedValueOnce(fakePipe());
    await expect(embedder.ensureLoaded(MODEL)).resolves.toBeDefined();
  });
});
