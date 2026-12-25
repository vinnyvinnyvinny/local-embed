import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.mock('../src/embedder.js', () => ({
  configureCacheDir: vi.fn(),
  configureMaxTokens: vi.fn(),
  ensureLoaded: vi.fn(),
  embedBatch: vi.fn().mockResolvedValue([[1]]),
  getLoadedModelName: vi.fn(),
  isLoaded: vi.fn(),
}));
vi.mock('../src/models.js', async original => ({
  ...(await original<typeof import('../src/models.js')>()),
  isModelDownloaded: () => true,
}));

import { embedBatch } from '../src/embedder.js';
import { buildServer } from '../src/server.js';

const SECRET = 'my-private-text';
let server: FastifyInstance;
let logged: string[];

beforeEach(async () => {
  logged = [];
  for (const method of ['log', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => { logged.push(args.join(' ')); });
  }
  server = await buildServer();
});
afterEach(async () => { await server.close(); vi.restoreAllMocks(); });

const post = (url: string, payload: string) =>
  server.inject({ method: 'POST', url, payload, headers: { 'content-type': 'application/json' } });

describe('request logging', () => {
  it('says nothing about quick, successful requests', async () => {
    expect((await post('/embed', JSON.stringify({ text: SECRET }))).statusCode).toBe(200);
    expect(logged).toEqual([]);
  });

  it('logs the reason for a server error', async () => {
    vi.mocked(embedBatch).mockRejectedValueOnce(new Error('engine broke'));
    expect((await post('/embed/batch', JSON.stringify({ texts: [SECRET, 'b'] }))).statusCode).toBe(500);
    expect(logged[0]).toBe('[embed] Inference error: engine broke');
    expect(logged[1]).toMatch(/^\[embed\] POST \/embed\/batch 500 in \d+ms, 2 texts$/);
  });

  it('never logs request text, even for bad requests', async () => {
    await post('/embed', JSON.stringify({ text: SECRET, task: SECRET }));
    await post('/embed', JSON.stringify({ text: SECRET, model: SECRET }));
    await post('/embed', `{"text": ${SECRET}`);
    await post(`/${SECRET}?q=${SECRET}`, '{}');
    expect(logged).toHaveLength(4);
    expect(logged.join('\n')).not.toContain(SECRET);
  });
});
