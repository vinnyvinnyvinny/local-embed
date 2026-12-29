import { cosmiconfig } from 'cosmiconfig';
import { homedir } from 'os';
import { join } from 'path';
import { readKeys } from './access-level.js';
import { DEFAULT_MAX_TOKENS, DEFAULT_MODEL, KNOWN_MODELS, modelByName } from './models.js';

export interface Config {
  port: number;
  host: string;
  defaultModel: string;
  cacheDir: string;
  prewarm: boolean;
  /** Whether to download the default model at startup, if it isn't there. */
  autoDownload: boolean;
  batchLimit: number;
  maxTokens: number;
  allowedHosts: string[];
  /** If set, every request except for the page and /health needs it. Only read from the environment. */
  apiKey: string | null;
  /** If set, this key can use only the requests that change nothing. Only read from the environment. */
  readApiKey: string | null;
  /** Keys that local-ai-kit shares between its services. They work beside the two above. */
  sharedApiKey?: string | null;
  sharedReadApiKey?: string | null;
}

const DEFAULT_CACHE_DIR = join(homedir(), '.local-embed', 'models');

function wholeNumber(name: string, value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? 'above 0' : `from 1 to ${max}`;
    throw new Error(`${name} must be a whole number ${range}, not "${String(value)}"`);
  }
  return n;
}

function trueOrFalse(name: string, value: unknown): boolean {
  const text = String(value);
  if (text !== 'true' && text !== 'false') throw new Error(`${name} must be true or false, not "${text}"`);
  return text === 'true';
}

function knownModel(name: string): string {
  if (!modelByName(name)) {
    throw new Error(`EMBED_MODEL "${name}" is not available. Choose from: ${KNOWN_MODELS.map(m => m.name).join(', ')}`);
  }
  return name;
}

/** Throws if a setting is invalid, so a mistake stops the service instead of being ignored. */
export async function loadConfig(): Promise<Config> {
  const result = await cosmiconfig('embed').search();
  const file = (result?.config as Partial<Config> | undefined) ?? {};
  const env = process.env;

  const keys = readKeys(env);
  return {
    port: wholeNumber('PORT', env['PORT'] ?? file.port ?? 9877, 65535),
    host: env['HOST'] ?? file.host ?? '127.0.0.1',
    defaultModel: knownModel(env['EMBED_MODEL'] ?? file.defaultModel ?? DEFAULT_MODEL.name),
    cacheDir: env['EMBED_CACHE_DIR'] ?? file.cacheDir ?? DEFAULT_CACHE_DIR,
    prewarm: trueOrFalse('EMBED_PREWARM', env['EMBED_PREWARM'] ?? file.prewarm ?? false),
    autoDownload: trueOrFalse('EMBED_AUTO_DOWNLOAD', env['EMBED_AUTO_DOWNLOAD'] ?? file.autoDownload ?? false),
    batchLimit: wholeNumber('EMBED_BATCH_LIMIT', env['EMBED_BATCH_LIMIT'] ?? file.batchLimit ?? 512),
    maxTokens: wholeNumber('EMBED_MAX_TOKENS', env['EMBED_MAX_TOKENS'] ?? file.maxTokens ?? DEFAULT_MAX_TOKENS),
    allowedHosts: env['ALLOWED_HOSTS']?.split(',').map(h => h.trim()).filter(Boolean) ?? file.allowedHosts ?? [],
    ...keys,
  };
}
