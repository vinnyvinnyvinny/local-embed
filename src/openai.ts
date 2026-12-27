// Lets apps written for OpenAI's embeddings API use this service, by changing only the address.
import { KNOWN_MODELS, modelByName } from './models.js';

/** A problem with the request, reported to the caller as it is. */
export class RequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export interface OpenAiRequest {
  texts: string[];
  model: string;
  task: unknown;
  dimensions: unknown;
  encoding: 'float' | 'base64';
}

/** Reads the body of an OpenAI embeddings request. */
export function fromOpenAi(body: unknown, defaultModel: string): OpenAiRequest {
  const fields = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const { input } = fields;
  if (input === undefined || input === null) throw new RequestError(400, 'missing_input', 'Missing required field: input');

  const texts: unknown[] = Array.isArray(input) ? input : [input];
  // LangChain, for one, sends OpenAI's own token numbers by default. They mean nothing to other models.
  if (texts.some(t => typeof t === 'number' || Array.isArray(t))) {
    throw new RequestError(400, 'tokens_not_supported',
      'Field input must be text, not token numbers. In LangChain, set check_embedding_ctx_length=False.');
  }
  if (!texts.every(t => typeof t === 'string')) {
    throw new RequestError(400, 'invalid_parameter', 'Field input must be a string or array of strings');
  }
  if (texts.length === 0 || texts.includes('')) {
    throw new RequestError(400, 'invalid_parameter', 'Field input must not be empty');
  }

  // Apps often have OpenAI's model names built in, such as text-embedding-3-small.
  const requested = String(fields['model'] ?? defaultModel);
  const model = requested.startsWith('text-embedding-') ? defaultModel : requested;
  if (!modelByName(model)) {
    throw new RequestError(404, 'unknown_model', `Unknown model: ${model}. Choose from: ${KNOWN_MODELS.map(m => m.name).join(', ')}`);
  }

  const encoding = fields['encoding_format'] ?? 'float';
  if (encoding !== 'float' && encoding !== 'base64') {
    throw new RequestError(400, 'invalid_parameter', 'Field encoding_format must be float or base64');
  }
  return {
    texts: texts as string[],
    model,
    task: fields['task'] ?? undefined,
    dimensions: fields['dimensions'] ?? undefined,
    encoding,
  };
}

/** 32-bit numbers, lowest byte first, as OpenAI's libraries ask for by default. */
function toBase64(vector: number[]): string {
  const bytes = Buffer.alloc(vector.length * 4);
  vector.forEach((value, i) => bytes.writeFloatLE(value, i * 4));
  return bytes.toString('base64');
}

export function toOpenAi(embeddings: number[][], model: string, encoding: OpenAiRequest['encoding'], tokens: number): object {
  return {
    object: 'list',
    data: embeddings.map((vector, index) => ({
      object: 'embedding',
      index,
      embedding: encoding === 'base64' ? toBase64(vector) : vector,
    })),
    model,
    usage: { prompt_tokens: tokens, total_tokens: tokens },
  };
}

/** The shape OpenAI's libraries expect an error to have. */
export function toOpenAiError(status: number, code: string, message: string): object {
  return { error: { message, type: status < 500 ? 'invalid_request_error' : 'server_error', param: null, code } };
}

export function openAiModels(): object {
  return { object: 'list', data: KNOWN_MODELS.map(m => ({ id: m.name, object: 'model', created: 0, owned_by: 'local-embed' })) };
}
