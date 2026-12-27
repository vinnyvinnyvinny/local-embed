/**
 * Integration tests for the HTTP API.
 * @huggingface/transformers and the embedder are mocked — no model download required.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';

// ── Module mocks (hoisted before all imports) ────────────────────────────────

// Mock the entire embedder — returns deterministic fake vectors.
vi.mock('../src/embedder.js', () => {
  const mockEmbedBatch = vi.fn(
    async (texts: string[], _model: unknown, _task: string, dims: number) =>
      texts.map(() => {
        const vec = new Array(dims).fill(0);
        vec[0] = 1; // unit vector at dim 0
        return vec;
      }),
  );

  return {
    configureCacheDir: vi.fn(),
    configureMaxTokens: vi.fn(),
    isLoaded: vi.fn().mockReturnValue(false),
    getLoadedModelName: vi.fn().mockReturnValue(null),
    getDownloadError: vi.fn().mockReturnValue(null),
    isDownloadInProgress: vi.fn().mockReturnValue(false),
    isDownloaded: vi.fn().mockReturnValue(true),
    startDownload: vi.fn(),
    deleteModel: vi.fn().mockResolvedValue(true),
    ensureLoaded: vi.fn().mockResolvedValue({}),
    embedBatch: mockEmbedBatch,
    embed: vi.fn(),
  };
});

// Mock isModelDownloaded from models — default to downloaded=true.
vi.mock('../src/models.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/models.js')>();
  return {
    ...actual,
    isModelDownloaded: vi.fn().mockReturnValue(true),
  };
});

// ── Imports (after mocks are hoisted) ────────────────────────────────────────

import { buildServer } from '../src/server.js';
import * as modelsModule from '../src/models.js';
import * as embedderModule from '../src/embedder.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

const TEST_CONFIG = {
  port: 9877,
  host: '127.0.0.1',
  defaultModel: 'nomic-embed-text-v1.5',
  cacheDir: '/tmp/test-embed-cache',
  prewarm: false,
  autoDownload: false,
  batchLimit: 512,
  maxTokens: 4000,
  allowedHosts: [],
};

async function createServer(): Promise<FastifyInstance> {
  return buildServer(TEST_CONFIG);
}

type JsonBody = Record<string, unknown>;

async function inject(
  server: FastifyInstance,
  method: string,
  url: string,
  body?: JsonBody,
): Promise<{ statusCode: number; json: () => JsonBody }> {
  const res = await server.inject({
    method: method as 'GET' | 'POST' | 'DELETE',
    url,
    headers: body ? { 'content-type': 'application/json' } : {},
    payload: body ? JSON.stringify(body) : undefined,
  });
  return {
    statusCode: res.statusCode,
    json: () => res.json() as JsonBody,
  };
}

// ── GET /health ───────────────────────────────────────────────────────────────

describe('GET /health', () => {
  let server: FastifyInstance;
  beforeEach(async () => { server = await createServer(); });
  afterEach(async () => { await server.close(); });

  it('returns 200 with status ok', async () => {
    const res = await inject(server, 'GET', '/health');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
  });

  it('includes version field', async () => {
    const res = await inject(server, 'GET', '/health');
    expect(res.json().version).toBeDefined();
  });

  it('includes model and model_loaded fields', async () => {
    const body = (await inject(server, 'GET', '/health')).json();
    expect('model' in body).toBe(true);
    expect('model_loaded' in body).toBe(true);
  });

  it('says whether the default model is downloaded', async () => {
    expect((await inject(server, 'GET', '/health')).json().model_ready).toBe(true);
    vi.mocked(modelsModule.isModelDownloaded).mockReturnValueOnce(false);
    expect((await inject(server, 'GET', '/health')).json()).toMatchObject({ status: 'ok', model_ready: false });
  });
});

// ── GET /models ───────────────────────────────────────────────────────────────

describe('GET /models', () => {
  let server: FastifyInstance;
  beforeEach(async () => { server = await createServer(); });
  afterEach(async () => { await server.close(); });

  it('returns 200 with an array', async () => {
    const res = await inject(server, 'GET', '/models');
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json())).toBe(true);
  });

  it('lists nomic-embed-text-v1.5 with correct fields', async () => {
    const models = (await inject(server, 'GET', '/models')).json() as unknown as Array<{
      name: string;
      xenova_id: string;
      size_mb: number;
      max_tokens: number;
      dimensions: number;
      matryoshka_dimensions: number[];
      downloaded: boolean;
      is_default: boolean;
    }>;
    const nomic = models.find(m => m.name === 'nomic-embed-text-v1.5');
    expect(nomic).toBeDefined();
    expect(nomic!.xenova_id).toBe('nomic-ai/nomic-embed-text-v1.5');
    expect(nomic!.dimensions).toBe(768);
    expect(nomic!.matryoshka_dimensions).toEqual([64, 128, 256, 512, 768]);
    expect(nomic!.is_default).toBe(true);
    expect(typeof nomic!.downloaded).toBe('boolean');
  });
});

// ── POST /models/:name/pull ───────────────────────────────────────────────────

describe('POST /models/:name/pull', () => {
  let server: FastifyInstance;
  beforeEach(async () => { server = await createServer(); });
  afterEach(async () => { await server.close(); });

  it('returns 202 for a known model', async () => {
    const res = await inject(server, 'POST', '/models/nomic-embed-text-v1.5/pull');
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(body.status).toBe('accepted');
    expect(body.model).toBe('nomic-embed-text-v1.5');
  });

  it('returns 404 for an unknown model', async () => {
    const res = await inject(server, 'POST', '/models/no-such-model/pull');
    expect(res.statusCode).toBe(404);
  });

  it('returns 409 when download is already in progress', async () => {
    vi.mocked(embedderModule.isDownloadInProgress).mockReturnValueOnce(true);
    const res = await inject(server, 'POST', '/models/nomic-embed-text-v1.5/pull');
    expect(res.statusCode).toBe(409);
  });
});

// ── DELETE /models/:name ──────────────────────────────────────────────────────

describe('DELETE /models/:name', () => {
  let server: FastifyInstance;
  beforeEach(async () => { server = await createServer(); });
  afterEach(async () => { await server.close(); });

  it('returns 200 when model is downloaded', async () => {
    const res = await inject(server, 'DELETE', '/models/nomic-embed-text-v1.5');
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('deleted');
  });

  it('returns 404 when model is not downloaded', async () => {
    vi.mocked(embedderModule.deleteModel).mockResolvedValueOnce(false);
    const res = await inject(server, 'DELETE', '/models/nomic-embed-text-v1.5');
    expect(res.statusCode).toBe(404);
  });

  it('returns 409 while the model is downloading', async () => {
    vi.mocked(embedderModule.deleteModel).mockClear();
    vi.mocked(embedderModule.isDownloadInProgress).mockReturnValueOnce(true);
    const res = await inject(server, 'DELETE', '/models/nomic-embed-text-v1.5');
    expect(res.statusCode).toBe(409);
    expect(embedderModule.deleteModel).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown model', async () => {
    const res = await inject(server, 'DELETE', '/models/no-such-model');
    expect(res.statusCode).toBe(404);
  });
});

// ── POST /embed ───────────────────────────────────────────────────────────────

describe('POST /embed', () => {
  let server: FastifyInstance;
  beforeEach(async () => { server = await createServer(); });
  afterEach(async () => { await server.close(); });

  it('returns 200 with correct response shape for a string input', async () => {
    const res = await inject(server, 'POST', '/embed', { text: 'Hello world' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.embeddings)).toBe(true);
    expect(body.model).toBe('nomic-embed-text-v1.5');
    expect(body.dimensions).toBe(768);
    expect(body.count).toBe(1);
  });

  it('embeddings is always an array even for a single string', async () => {
    const body = (await inject(server, 'POST', '/embed', { text: 'Hello' })).json();
    expect(Array.isArray(body.embeddings)).toBe(true);
    expect((body.embeddings as number[][]).length).toBe(1);
    expect((body.embeddings as number[][])[0].length).toBe(768);
  });

  it('supports batch input (array of strings)', async () => {
    const texts = ['one', 'two', 'three', 'four', 'five'];
    const body = (await inject(server, 'POST', '/embed', { text: texts })).json();
    expect((body.embeddings as number[][]).length).toBe(5);
    expect(body.count).toBe(5);
  });

  it('respects the dimensions parameter (Matryoshka)', async () => {
    const body = (await inject(server, 'POST', '/embed', { text: 'Hello', dimensions: 128 })).json();
    expect(body.dimensions).toBe(128);
    expect((body.embeddings as number[][])[0].length).toBe(128);
  });

  it('calls embedBatch with the specified task', async () => {
    vi.mocked(embedderModule.embedBatch).mockClear();
    await inject(server, 'POST', '/embed', { text: 'test', task: 'search_query' });
    expect(embedderModule.embedBatch).toHaveBeenCalledWith(
      expect.any(Array),
      expect.any(Object),
      'search_query',
      expect.any(Number),
    );
  });

  it('defaults task to search_document', async () => {
    vi.mocked(embedderModule.embedBatch).mockClear();
    await inject(server, 'POST', '/embed', { text: 'test' });
    expect(embedderModule.embedBatch).toHaveBeenCalledWith(
      expect.any(Array),
      expect.any(Object),
      'search_document',
      expect.any(Number),
    );
  });

  it('returns 400 when text is missing', async () => {
    const res = await inject(server, 'POST', '/embed', {});
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when text is an empty string', async () => {
    const res = await inject(server, 'POST', '/embed', { text: '' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for an invalid task', async () => {
    const res = await inject(server, 'POST', '/embed', { text: 'hi', task: 'invalid' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for unsupported dimensions', async () => {
    const res = await inject(server, 'POST', '/embed', { text: 'hi', dimensions: 999 });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for unknown model', async () => {
    const res = await inject(server, 'POST', '/embed', { text: 'hi', model: 'no-such-model' });
    expect(res.statusCode).toBe(400);
  });

  it('returns 503 with model_not_downloaded when model is not cached', async () => {
    vi.mocked(modelsModule.isModelDownloaded).mockReturnValueOnce(false);
    const res = await inject(server, 'POST', '/embed', { text: 'hi' });
    expect(res.statusCode).toBe(503);
    const body = res.json();
    expect(body.model_not_downloaded).toBe(true);
  });

  it.each([['/embed', { text: 'hi' }], ['/embed/batch', { texts: ['hi'] }]])('%s returns 400 when a text is too long', async (url, body) => {
    vi.mocked(embedderModule.embedBatch).mockRejectedValueOnce(new modelsModule.TextTooLongError('too long'));
    const res = await inject(server, 'POST', url, body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('too long');
  });

  it.each([['model', 123], ['dimensions', 999], ['task', 'toString']])('both routes refuse a bad %s', async (field, value) => {
    for (const [url, input] of [['/embed', { text: 'hi' }], ['/embed/batch', { texts: ['hi'] }], ['/embed/batch', { texts: [] }]] as const) {
      expect((await inject(server, 'POST', url, { ...input, [field]: value })).statusCode).toBe(400);
    }
  });

  it('only the batch route accepts empty texts and an empty list', async () => {
    expect((await inject(server, 'POST', '/embed/batch', { texts: ['', 'hi'] })).json().count).toBe(2);
    const none = (await inject(server, 'POST', '/embed/batch', { texts: [], dimensions: 128 })).json();
    expect(none).toMatchObject({ embeddings: [], count: 0, dimensions: 128 });
    expect((await inject(server, 'POST', '/embed', { text: ['', 'hi'] })).statusCode).toBe(400);
    expect((await inject(server, 'POST', '/embed', { text: [] })).statusCode).toBe(400);
  });

  it('returns 400 when batch exceeds the limit', async () => {
    const bigBatch = Array(513).fill('text');
    const res = await inject(server, 'POST', '/embed', { text: bigBatch });
    expect(res.statusCode).toBe(400);
  });
});
