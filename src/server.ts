import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';
import { loadConfig, Config } from './config.js';
import { getHtml } from './ui.js';
import { refusalReason } from './access.js';
import { withTimeout } from './timeouts.js';
import {
  configureCacheDir,
  configureMaxTokens,
  embedBatch,
  ensureLoaded,
  getDownloadError,
  isDownloadInProgress,
  isLoaded,
  startDownload,
  deleteModel,
  getLoadedModelName,
} from './embedder.js';
import {
  DEFAULT_MODEL,
  KNOWN_MODELS,
  SUPPORTED_DIMENSIONS,
  TextTooLongError,
  isModelDownloaded,
  modelByName,
} from './models.js';
import type { TaskType } from './models.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8')) as { version: string };
const VERSION = pkg.version;

const LOAD_TIMEOUT_MS = 5 * 60 * 1000;
const SLOW_REQUEST_MS = 2000;
// Keep below stop_grace_period in docker-compose.yml.
const SHUTDOWN_LIMIT_MS = 25_000;

// Logs must never include the text being embedded, so failed and slow requests
// are described only by route, status, time and number of texts.
function logRequest(request: FastifyRequest, reply: FastifyReply): void {
  if (reply.statusCode < 400 && reply.elapsedTime < SLOW_REQUEST_MS) return;
  const body = request.body as { text?: unknown; texts?: unknown } | null | undefined;
  const texts = body?.texts ?? body?.text;
  const count = Array.isArray(texts) ? `, ${texts.length} texts` : '';
  const route = request.routeOptions.url ?? '(unknown path)';
  console.log(`[embed] ${request.method} ${route} ${reply.statusCode} in ${Math.round(reply.elapsedTime)}ms${count}`);
}

function sendServerError(reply: FastifyReply, message: string): FastifyReply {
  console.error(`[embed] ${message}`);
  return reply.status(500).send({ error: message });
}

export async function buildServer(configOverride?: Partial<Config>): Promise<FastifyInstance> {
  const config: Config = { ...(await loadConfig()), ...configOverride };
  configureCacheDir(config.cacheDir);
  configureMaxTokens(config.maxTokens);

  const defaultModel = modelByName(config.defaultModel) ?? DEFAULT_MODEL;
  const server = Fastify({ logger: false });

  server.addHook('onRequest', async (request, reply) => {
    const reason = refusalReason(request.headers.host, request.headers.origin, config.allowedHosts);
    if (reason) return reply.status(403).send({ error: reason });
  });

  server.addHook('onResponse', async (request, reply) => logRequest(request, reply));

  // ── GET / (browser test UI) ──────────────────────────────────────────────
  server.get('/', async (_request, reply) => {
    reply.type('text/html');
    return getHtml();
  });

  // ── GET /health ──────────────────────────────────────────────────────────
  server.get('/health', async () => ({
    status: 'ok',
    version: VERSION,
    model: getLoadedModelName(),
    model_loaded: isLoaded(),
  }));

  // ── GET /models ──────────────────────────────────────────────────────────
  server.get('/models', async () =>
    KNOWN_MODELS.map(m => ({
      name: m.name,
      xenova_id: m.xenova_id,
      size_mb: m.size_mb,
      max_tokens: Math.min(m.max_tokens, config.maxTokens),
      dimensions: m.dimensions,
      matryoshka_dimensions: m.matryoshka_dimensions,
      downloaded: isModelDownloaded(m, config.cacheDir),
      downloading: isDownloadInProgress(m.name),
      download_error: getDownloadError(m.name),
      is_default: m.name === defaultModel.name,
    }))
  );

  // ── POST /models/:name/pull ───────────────────────────────────────────────
  server.post<{ Params: { name: string } }>('/models/:name/pull', async (request, reply) => {
    const model = modelByName(request.params.name);
    if (!model) return reply.status(404).send({ error: `Unknown model: ${request.params.name}` });
    if (isDownloadInProgress(model.name)) {
      return reply.status(409).send({ error: `Download already in progress for ${model.name}` });
    }
    startDownload(model);
    return reply.status(202).send({ status: 'accepted', model: model.name });
  });

  // ── DELETE /models/:name ─────────────────────────────────────────────────
  server.delete<{ Params: { name: string } }>('/models/:name', async (request, reply) => {
    const model = modelByName(request.params.name);
    if (!model) return reply.status(404).send({ error: `Unknown model: ${request.params.name}` });
    if (isDownloadInProgress(model.name)) {
      return reply.status(409).send({ error: `${model.name} is still downloading` });
    }
    if (!(await deleteModel(model))) {
      return reply.status(404).send({ error: `Model ${model.name} is not downloaded` });
    }
    return { status: 'deleted', model: model.name };
  });

  // ── POST /embed ───────────────────────────────────────────────────────────
  server.post('/embed', async (request, reply) => {
    const body = request.body as {
      text?: unknown;
      task?: unknown;
      model?: unknown;
      dimensions?: unknown;
    };

    if (body == null || body.text === undefined || body.text === null) {
      return reply.status(400).send({ error: 'Missing required field: text' });
    }
    const textInput = body.text;
    if (typeof textInput !== 'string' && !Array.isArray(textInput)) {
      return reply.status(400).send({ error: 'Field text must be a string or array of strings' });
    }
    const texts: string[] = Array.isArray(textInput) ? textInput : [textInput];
    if (texts.length === 0) {
      return reply.status(400).send({ error: 'Field text must not be empty' });
    }
    if (texts.some(t => typeof t !== 'string')) {
      return reply.status(400).send({ error: 'All elements of text must be strings' });
    }
    if (texts.some(t => (t as string).length === 0)) {
      return reply.status(400).send({ error: 'Field text must not be empty' });
    }

    const validTasks: TaskType[] = ['search_document', 'search_query', 'classification', 'clustering'];
    const task: TaskType = (body.task as TaskType) ?? 'search_document';
    if (!validTasks.includes(task)) {
      return reply.status(400).send({
        error: `Invalid task: ${String(body.task)}. Valid values: ${validTasks.join(', ')}`,
      });
    }

    const modelName = typeof body.model === 'string' ? body.model : defaultModel.name;
    const model = modelByName(modelName);
    if (!model) return reply.status(400).send({ error: `Unknown model: ${modelName}` });

    const reqDims = body.dimensions !== undefined ? Number(body.dimensions) : model.dimensions;
    if (!(SUPPORTED_DIMENSIONS as readonly number[]).includes(reqDims)) {
      return reply.status(400).send({
        error: `Invalid dimensions: ${String(body.dimensions)}. Supported: ${SUPPORTED_DIMENSIONS.join(', ')}`,
      });
    }

    if (texts.length > config.batchLimit) {
      return reply.status(400).send({
        error: `Batch limit exceeded: ${texts.length} texts (max ${config.batchLimit})`,
      });
    }

    if (!isModelDownloaded(model, config.cacheDir)) {
      return reply.status(503).send({
        error: `Model ${model.name} is not downloaded. Run POST /models/${model.name}/pull first.`,
        model_not_downloaded: true,
      });
    }

    try {
      await withTimeout(ensureLoaded(model), LOAD_TIMEOUT_MS, 'Model load timed out after 5 minutes');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return sendServerError(reply, `Model load failed. If this keeps happening, download it again with POST /models/${model.name}/pull. Details: ${message}`);
    }

    try {
      const embeddings = await embedBatch(texts, model, task, reqDims);
      return { embeddings, model: model.name, dimensions: reqDims, count: embeddings.length };
    } catch (err) {
      if (err instanceof TextTooLongError) return reply.status(400).send({ error: err.message });
      const message = err instanceof Error ? err.message : String(err);
      return sendServerError(reply, `Inference error: ${message}`);
    }
  });

  // ── POST /embed/batch ────────────────────────────────────────────────────
  server.post('/embed/batch', async (request, reply) => {
    const body = request.body as {
      texts?: unknown;
      task?: unknown;
      model?: unknown;
      dimensions?: unknown;
    };

    if (!body || !Array.isArray(body.texts)) {
      return reply.status(400).send({ error: 'Missing or invalid field: texts (must be an array)' });
    }
    if (body.texts.some((t: unknown) => typeof t !== 'string')) {
      return reply.status(400).send({ error: 'All elements of texts must be strings' });
    }

    const modelName = typeof body.model === 'string' ? body.model : defaultModel.name;
    const model = modelByName(modelName);
    if (!model) return reply.status(400).send({ error: `Unknown model: ${modelName}` });

    if (body.texts.length === 0) {
      return { embeddings: [], model: model.name, dimensions: model.dimensions, count: 0 };
    }
    if (body.texts.length > config.batchLimit) {
      return reply.status(400).send({
        error: `Batch limit exceeded: ${body.texts.length} texts (max ${config.batchLimit})`,
      });
    }

    const validTasks: TaskType[] = ['search_document', 'search_query', 'classification', 'clustering'];
    const task: TaskType = (body.task as TaskType) ?? 'search_document';
    if (!validTasks.includes(task)) {
      return reply.status(400).send({ error: `Invalid task: ${String(body.task)}` });
    }

    const reqDims = body.dimensions !== undefined ? Number(body.dimensions) : model.dimensions;
    if (!(SUPPORTED_DIMENSIONS as readonly number[]).includes(reqDims)) {
      return reply.status(400).send({
        error: `Invalid dimensions: ${String(body.dimensions)}. Supported: ${SUPPORTED_DIMENSIONS.join(', ')}`,
      });
    }

    if (!isModelDownloaded(model, config.cacheDir)) {
      return reply.status(503).send({
        error: `Model ${model.name} is not downloaded. Run POST /models/${model.name}/pull first.`,
        model_not_downloaded: true,
      });
    }

    try {
      await withTimeout(ensureLoaded(model), LOAD_TIMEOUT_MS, 'Model load timed out after 5 minutes');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return sendServerError(reply, `Model load failed. If this keeps happening, download it again with POST /models/${model.name}/pull. Details: ${message}`);
    }

    try {
      const embeddings = await embedBatch(body.texts as string[], model, task, reqDims);
      return { embeddings, model: model.name, dimensions: reqDims, count: embeddings.length };
    } catch (err) {
      if (err instanceof TextTooLongError) return reply.status(400).send({ error: err.message });
      const message = err instanceof Error ? err.message : String(err);
      return sendServerError(reply, `Inference error: ${message}`);
    }
  });

  return server;
}

// Finishes requests already being handled, then exits. A second signal, or taking
// too long, exits straight away.
function stopOnSignal(server: FastifyInstance): void {
  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log(`[embed] ${signal} received, finishing active requests`);
    setTimeout(() => {
      console.error('[embed] Requests still running, stopping anyway');
      process.exit(1);
    }, SHUTDOWN_LIMIT_MS);
    server.close().then(
      () => {
        console.log('[embed] Stopped');
        process.exit(0);
      },
      (err: unknown) => {
        console.error('[embed] Stopping failed:', err instanceof Error ? err.message : err);
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

export async function startServer(): Promise<void> {
  const config = await loadConfig();
  const server = await buildServer(config);
  stopOnSignal(server);

  await server.listen({ port: config.port, host: config.host });
  console.log(`[embed] Listening on ${config.host}:${config.port}`);

  const defaultModel = modelByName(config.defaultModel) ?? DEFAULT_MODEL;
  if (config.prewarm && isModelDownloaded(defaultModel, config.cacheDir)) {
    ensureLoaded(defaultModel).catch((err: unknown) => {
      console.error('[embed] Prewarm failed:', err instanceof Error ? err.message : err);
    });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().catch((err: unknown) => {
    console.error('[embed] Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
