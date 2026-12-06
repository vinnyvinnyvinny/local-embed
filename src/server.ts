import Fastify from 'fastify';
import { fileURLToPath } from 'url';
import { loadConfig } from './config.js';
import { configureCacheDir, embed, embedBatch, ensureLoaded, isLoaded } from './embedder.js';
import { DEFAULT_MODEL } from './models.js';

const startTime = Date.now();

export async function startServer(): Promise<void> {
  const config = await loadConfig();
  configureCacheDir(config.cache_dir);

  const server = Fastify({ logger: false });

  server.get('/health', async () => {
    return {
      status: 'ok',
      model: DEFAULT_MODEL.name,
      model_loaded: isLoaded(),
      uptime_seconds: Math.floor((Date.now() - startTime) / 1000),
    };
  });

  server.post('/embed', async (request, reply) => {
    const body = request.body as { text?: unknown };
    if (!body || typeof body.text !== 'string') {
      return reply.status(400).send({ error: 'Missing or invalid field: text (must be a string)' });
    }
    if (!isLoaded()) {
      return reply.status(503).send({ error: 'Model not ready — still loading' });
    }
    const embedding = await embed(body.text);
    return { embedding, model: DEFAULT_MODEL.name, dimensions: DEFAULT_MODEL.dimensions };
  });

  server.post('/embed/batch', async (request, reply) => {
    const body = request.body as { texts?: unknown };
    if (!body || !Array.isArray(body.texts)) {
      return reply.status(400).send({ error: 'Missing or invalid field: texts (must be an array)' });
    }
    if (body.texts.some((t: unknown) => typeof t !== 'string')) {
      return reply.status(400).send({ error: 'All elements of texts must be strings' });
    }
    if (body.texts.length > 512) {
      return reply.status(400).send({ error: `Batch limit exceeded: ${body.texts.length} texts (max 512)` });
    }
    if (body.texts.length === 0) {
      return { embeddings: [], model: DEFAULT_MODEL.name, dimensions: DEFAULT_MODEL.dimensions, count: 0 };
    }
    if (!isLoaded()) {
      return reply.status(503).send({ error: 'Model not ready — still loading' });
    }
    const embeddings = await embedBatch(body.texts as string[]);
    return {
      embeddings,
      model: DEFAULT_MODEL.name,
      dimensions: DEFAULT_MODEL.dimensions,
      count: embeddings.length,
    };
  });

  await server.listen({ port: config.port, host: config.host });
  console.log(`[embed] Listening on ${config.host}:${config.port}`);

  // Prewarm: load model at startup — do not wait, let it run in background.
  ensureLoaded().catch((err: unknown) => {
    console.error('[embed] Model load failed:', err instanceof Error ? err.message : err);
  });
}

// Run when executed directly (node dist/server.js)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().catch((err: unknown) => {
    console.error('[embed] Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
