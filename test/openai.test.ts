import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.mock('../src/embedder.js', () => ({
  configureCacheDir: vi.fn(),
  configureMaxTokens: vi.fn(),
  ensureLoaded: vi.fn(),
  embedBatch: vi.fn(async (texts: string[]) => texts.map((_, i) => [0.5, -0.25, i])),
  countTokens: vi.fn().mockResolvedValue(7),
}));
vi.mock('../src/models.js', async original => ({
  ...(await original<typeof import('../src/models.js')>()),
  isModelDownloaded: vi.fn().mockReturnValue(true),
}));

import { embedBatch } from '../src/embedder.js';
import { TextTooLongError, isModelDownloaded } from '../src/models.js';
import { buildServer } from '../src/server.js';

const MODEL = 'nomic-embed-text-v1.5';
let server: FastifyInstance;
beforeEach(async () => { vi.clearAllMocks(); server = await buildServer({ batchLimit: 3 }); });
afterEach(async () => { await server.close(); });

async function post(body: unknown, headers = {}) {
  const res = await server.inject({
    method: 'POST',
    url: '/v1/embeddings',
    headers: { 'content-type': 'application/json', ...headers },
    payload: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.statusCode, body: res.json() };
}

describe('POST /v1/embeddings', () => {
  it('answers in OpenAI\'s format', async () => {
    expect(await post({ model: 'text-embedding-3-small', input: ['a', 'b'], user: 'someone' })).toEqual({
      status: 200,
      body: {
        object: 'list',
        data: [
          { object: 'embedding', index: 0, embedding: [0.5, -0.25, 0] },
          { object: 'embedding', index: 1, embedding: [0.5, -0.25, 1] },
        ],
        model: MODEL,
        usage: { prompt_tokens: 7, total_tokens: 7 },
      },
    });
    expect(embedBatch).toHaveBeenCalledWith(['a', 'b'], expect.objectContaining({ name: MODEL }), 'search_document', 768);
  });

  it('sends base64 when asked, as OpenAI\'s libraries do by default', async () => {
    const { body } = await post({ input: 'a', encoding_format: 'base64' });
    const bytes = Buffer.from(body.data[0].embedding, 'base64');
    expect([0, 4, 8].map(at => bytes.readFloatLE(at))).toEqual([0.5, -0.25, 0]);
    expect(bytes).toHaveLength(12);
  });

  it('takes this service\'s own model name, task and dimensions', async () => {
    expect((await post({ input: 'a', model: MODEL, task: 'search_query', dimensions: 256 })).status).toBe(200);
    expect(embedBatch).toHaveBeenCalledWith(['a'], expect.anything(), 'search_query', 256);
  });

  it.each([
    [{}, 400, 'missing_input'],
    [{ input: [] }, 400, 'invalid_parameter'],
    [{ input: ['a', ''] }, 400, 'invalid_parameter'],
    [{ input: ['a', null] }, 400, 'invalid_parameter'],
    [{ input: [1, 2] }, 400, 'tokens_not_supported'],
    [{ input: [[1, 2]] }, 400, 'tokens_not_supported'],
    [{ input: 'a', model: 'other' }, 404, 'unknown_model'],
    [{ input: 'a', encoding_format: 'hex' }, 400, 'invalid_parameter'],
    [{ input: 'a', dimensions: 1536 }, 400, 'unsupported_dimensions'],
    [{ input: 'a', task: 'other' }, 400, 'invalid_parameter'],
    [{ input: ['a', 'b', 'c', 'd'] }, 400, 'too_many_texts'],
    ['not json', 400, 'invalid_request'],
  ])('refuses %j in OpenAI\'s format', async (body, status, code) => {
    expect(await post(body)).toEqual({
      status, body: { error: { message: expect.any(String), type: 'invalid_request_error', param: null, code } },
    });
  });

  it('reports other problems in OpenAI\'s format too', async () => {
    expect(await post({ input: 'a' }, { host: 'evil.example' })).toMatchObject({ status: 403, body: { error: { code: 'forbidden' } } });
    vi.mocked(embedBatch).mockRejectedValueOnce(new TextTooLongError('too long'));
    expect(await post({ input: 'a' })).toMatchObject({ status: 400, body: { error: { code: 'text_too_long', message: 'too long' } } });
    vi.mocked(isModelDownloaded).mockReturnValueOnce(false);
    expect(await post({ input: 'a' })).toMatchObject({ status: 503, body: { error: { code: 'model_not_downloaded', type: 'server_error' } } });
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    vi.mocked(embedBatch).mockRejectedValueOnce(new Error('engine broke'));
    expect(await post({ input: 'a' })).toMatchObject({ status: 500, body: { error: { code: 'embedding_failed' } } });
  });
});

it('GET /v1/models lists the models in OpenAI\'s format', async () => {
  expect((await server.inject('/v1/models')).json()).toEqual({
    object: 'list', data: [{ id: MODEL, object: 'model', created: 0, owned_by: 'local-embed' }],
  });
});

it('gives the service\'s own errors a code, and keeps the fields they had', async () => {
  const send = (payload: string) => server.inject({ method: 'POST', url: '/embed', payload, headers: { 'content-type': 'application/json' } });
  vi.mocked(isModelDownloaded).mockReturnValueOnce(false);
  expect((await send('{"text":"a"}')).json()).toEqual({ error: expect.stringContaining('not downloaded'), code: 'model_not_downloaded', model_not_downloaded: true });
  expect((await send('{"text":"a","dimensions":5}')).json()).toEqual({ error: expect.stringContaining('Invalid dimensions'), code: 'unsupported_dimensions' });
  expect((await send('nope')).json()).toEqual({ statusCode: 400, error: expect.stringContaining('JSON'), message: expect.stringContaining('JSON'), code: 'invalid_request' });
  expect((await server.inject('/nowhere')).json()).toMatchObject({ statusCode: 404, code: 'not_found' });
  expect((await server.inject('/v1/nowhere')).json()).toMatchObject({ error: { code: 'not_found' } });
});

it('accepts a delete that says it is JSON', async () => {
  const send = (method: 'DELETE' | 'POST', url: string) => server.inject({ method, url, headers: { 'content-type': 'application/json' } });
  expect((await send('DELETE', '/models/none')).json()).toEqual({ error: 'Unknown model: none', code: 'unknown_model' });
  expect((await send('POST', '/models/none/pull')).statusCode).toBe(404);
  expect((await send('POST', '/embed')).json()).toMatchObject({ code: 'missing_input' });
  expect((await send('POST', '/v1/embeddings')).json()).toMatchObject({ error: { code: 'missing_input' } });
});
