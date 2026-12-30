import Fastify, { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';
import { loadConfig, Config } from './config.js';
import { getHtml } from './ui.js';
import { refusalReason } from './access.js';
import { accessOf, checkAccess, READS, noKeyWarning } from './access-level.js';
import { downloadUntilReady } from './auto-download.js';
import { withTimeout } from './timeouts.js';
import { RequestError } from './errors.js';
import { fromOpenAi, openAiModels, toOpenAi, toOpenAiError } from './openai.js';
import {
  configureCacheDir,
  configureMaxTokens,
  countTokens,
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
  TASK_PREFIXES,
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
  const body = request.body as { text?: unknown; texts?: unknown; input?: unknown } | null | undefined;
  const texts = body?.texts ?? body?.text ?? body?.input;
  const count = Array.isArray(texts) ? `, ${texts.length} texts` : '';
  const route = request.routeOptions.url ?? '(unknown path)';
  console.log(`[embed] ${request.method} ${route} ${reply.statusCode} in ${Math.round(reply.elapsedTime)}ms${count}`);
}

function isStrings(values: unknown[]): values is string[] {
  return values.every(v => typeof v === 'string');
}

function serverError(code: string, message: string): RequestError {
  console.error(`[embed] ${message}`);
  return new RequestError(500, code, message);
}

/** Errors under /v1 have the shape OpenAI's libraries expect. */
function sendError(request: FastifyRequest, reply: FastifyReply, { status, code, message }: RequestError): FastifyReply {
  if (request.url.startsWith('/v1/')) return reply.status(status).send(toOpenAiError(status, code, message));
  return reply.status(status).send({ error: message, code, ...(code === 'model_not_downloaded' && { model_not_downloaded: true }) });
}

/** For problems the service doesn't raise itself. Earlier versions gave `message` and `statusCode`, so they stay. */
function sendOther(request: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  if (request.url.startsWith('/v1/')) return sendError(request, reply, new RequestError(status, code, message));
  return reply.status(status).send({ error: message, code, message, statusCode: status });
}

export async function buildServer(configOverride?: Partial<Config>): Promise<FastifyInstance> {
  const config: Config = { ...(await loadConfig()), ...configOverride };
  configureCacheDir(config.cacheDir);
  configureMaxTokens(config.maxTokens);

  const defaultModel = modelByName(config.defaultModel) ?? DEFAULT_MODEL;
  const server = Fastify({ logger: false });

  // Some HTTP helpers say that every request is JSON, even one with nothing in it, such as a delete.
  const parseJson = server.getDefaultJsonParser('error', 'error');
  server.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body.length === 0) done(null, undefined);
    else void parseJson(request, body as string, done);
  });

  server.addHook('onRequest', async (request, reply) => {
    const reason = refusalReason(request.headers.host, request.headers.origin, config.allowedHosts);
    if (reason) return sendError(request, reply, new RequestError(403, 'forbidden', reason));
    try {
      checkAccess(config, request);
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) reply.header('www-authenticate', 'Bearer');
      throw err;
    }
  });

  server.setErrorHandler((err: FastifyError | RequestError, request, reply) => {
    if (err instanceof RequestError) return sendError(request, reply, err);
    // Fastify's own refusals, such as for a body that is not JSON.
    if (err.statusCode && err.statusCode < 500) {
      return sendOther(request, reply, err.statusCode, 'invalid_request', err.message);
    }
    console.error(`[embed] ${err.message}`);
    return sendOther(request, reply, 500, 'internal_error', err.message);
  });
  server.setNotFoundHandler((request, reply) => sendOther(request, reply, 404, 'not_found', 'There is nothing at this address'));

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
    model_ready: isModelDownloaded(defaultModel, config.cacheDir),
  }));

  // ── GET /access ──────────────────────────────────────────────────────────
  server.get('/access', READS, async request => ({ access: accessOf(config, request) }));

  // ── GET /models ──────────────────────────────────────────────────────────
  server.get('/models', READS, async () =>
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
    if (!model) return reply.status(404).send({ error: `Unknown model: ${request.params.name}`, code: 'unknown_model' });
    if (isDownloadInProgress(model.name)) {
      return reply.status(409).send({ error: `Download already in progress for ${model.name}`, code: 'download_in_progress' });
    }
    void startDownload(model);
    return reply.status(202).send({ status: 'accepted', model: model.name });
  });

  // ── DELETE /models/:name ─────────────────────────────────────────────────
  server.delete<{ Params: { name: string } }>('/models/:name', async (request, reply) => {
    const model = modelByName(request.params.name);
    if (!model) return reply.status(404).send({ error: `Unknown model: ${request.params.name}`, code: 'unknown_model' });
    if (isDownloadInProgress(model.name)) {
      return reply.status(409).send({ error: `${model.name} is still downloading`, code: 'download_in_progress' });
    }
    if (!(await deleteModel(model))) {
      return reply.status(404).send({ error: `Model ${model.name} is not downloaded`, code: 'model_not_downloaded' });
    }
    return { status: 'deleted', model: model.name };
  });

  // Everything the embed routes share once each has read its own list of texts.
  async function embedTexts(texts: string[], options: { task?: unknown; model?: unknown; dimensions?: unknown }) {
    const task = (options.task ?? 'search_document') as TaskType;
    if (!Object.hasOwn(TASK_PREFIXES, String(task))) {
      throw new RequestError(400, 'invalid_parameter',
        `Invalid task: ${String(task)}. Valid values: ${Object.keys(TASK_PREFIXES).join(', ')}`);
    }

    const modelName = options.model ?? defaultModel.name;
    const model = modelByName(String(modelName));
    if (!model) throw new RequestError(400, 'unknown_model', `Unknown model: ${String(modelName)}`);

    const dimensions = options.dimensions !== undefined ? Number(options.dimensions) : model.dimensions;
    if (!(SUPPORTED_DIMENSIONS as readonly number[]).includes(dimensions)) {
      throw new RequestError(400, 'unsupported_dimensions',
        `Invalid dimensions: ${String(options.dimensions)}. Supported: ${SUPPORTED_DIMENSIONS.join(', ')}`);
    }

    if (texts.length > config.batchLimit) {
      throw new RequestError(400, 'too_many_texts', `Batch limit exceeded: ${texts.length} texts (max ${config.batchLimit})`);
    }
    if (texts.length === 0) return { embeddings: [], model, task, dimensions };

    if (!isModelDownloaded(model, config.cacheDir)) {
      throw new RequestError(503, 'model_not_downloaded',
        `Model ${model.name} is not downloaded. Run POST /models/${model.name}/pull first.`);
    }

    try {
      await withTimeout(ensureLoaded(model), LOAD_TIMEOUT_MS, 'Model load timed out after 5 minutes');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw serverError('model_load_failed', `Model load failed. If this keeps happening, download it again with POST /models/${model.name}/pull. Details: ${message}`);
    }

    try {
      return { embeddings: await embedBatch(texts, model, task, dimensions), model, task, dimensions };
    } catch (err) {
      if (err instanceof TextTooLongError) throw new RequestError(400, 'text_too_long', err.message);
      const message = err instanceof Error ? err.message : String(err);
      throw serverError('embedding_failed', `Inference error: ${message}`);
    }
  }

  async function answer(texts: string[], options: Record<string, unknown>) {
    const { embeddings, model, dimensions } = await embedTexts(texts, options);
    return { embeddings, model: model.name, dimensions, count: embeddings.length };
  }

  // ── POST /embed ───────────────────────────────────────────────────────────
  server.post('/embed', READS, async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (body.text === undefined || body.text === null) {
      return reply.status(400).send({ error: 'Missing required field: text', code: 'missing_input' });
    }
    const texts: unknown[] = Array.isArray(body.text) ? body.text : [body.text];
    if (!isStrings(texts)) {
      return reply.status(400).send({ error: 'Field text must be a string or array of strings', code: 'invalid_parameter' });
    }
    if (texts.length === 0 || texts.includes('')) {
      return reply.status(400).send({ error: 'Field text must not be empty', code: 'invalid_parameter' });
    }
    return answer(texts, body);
  });

  // ── POST /embed/batch ────────────────────────────────────────────────────
  // Unlike /embed, this accepts empty texts and an empty list: clients send whole
  // sets of files here, and one empty file shouldn't fail the rest.
  server.post('/embed/batch', READS, async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (!Array.isArray(body.texts)) {
      return reply.status(400).send({ error: 'Missing or invalid field: texts (must be an array)', code: 'missing_input' });
    }
    if (!isStrings(body.texts)) {
      return reply.status(400).send({ error: 'All elements of texts must be strings', code: 'invalid_parameter' });
    }
    return answer(body.texts, body);
  });

  // ── POST /v1/embeddings, GET /v1/models (for apps written for OpenAI) ─────
  server.post('/v1/embeddings', READS, async request => {
    const { texts, encoding, ...options } = fromOpenAi(request.body, defaultModel.name);
    const { embeddings, model, task } = await embedTexts(texts, options);
    return toOpenAi(embeddings, model.name, encoding, await countTokens(texts, model, task));
  });

  server.get('/v1/models', READS, async () => openAiModels());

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
  const warning = noKeyWarning(process.env, config, config.host);
  const server = await buildServer(config);
  stopOnSignal(server);

  await server.listen({ port: config.port, host: config.host });
  console.log(`[embed] Listening on ${config.host}:${config.port}`);
  if (warning) console.warn(`[embed] ${warning}`);

  const defaultModel = modelByName(config.defaultModel) ?? DEFAULT_MODEL;
  if (config.prewarm && isModelDownloaded(defaultModel, config.cacheDir)) {
    ensureLoaded(defaultModel).catch((err: unknown) => {
      console.error('[embed] Prewarm failed:', err instanceof Error ? err.message : err);
    });
  }
  if (config.autoDownload) {
    void downloadUntilReady(() => isModelDownloaded(defaultModel, config.cacheDir), () => startDownload(defaultModel));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().catch((err: unknown) => {
    console.error('[embed] Fatal:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
