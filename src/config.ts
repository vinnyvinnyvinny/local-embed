import { cosmiconfig } from 'cosmiconfig';
import { homedir } from 'os';
import { join } from 'path';
import { DEFAULT_MAX_TOKENS, DEFAULT_MODEL } from './models.js';

export interface Config {
  port: number;
  host: string;
  defaultModel: string;
  cacheDir: string;
  prewarm: boolean;
  batchLimit: number;
  maxTokens: number;
  allowedHosts: string[];
}

const DEFAULT_CACHE_DIR = join(homedir(), '.local-embed', 'models');

export async function loadConfig(): Promise<Config> {
  let file: Partial<Config> = {};
  try {
    const explorer = cosmiconfig('embed');
    const result = await explorer.search();
    file = (result?.config as Partial<Config>) ?? {};
  } catch {
    // No config file found — use defaults.
  }

  const maxTokens = Number(process.env['EMBED_MAX_TOKENS'] ?? file.maxTokens ?? DEFAULT_MAX_TOKENS);
  if (!Number.isInteger(maxTokens) || maxTokens < 1) {
    throw new Error('EMBED_MAX_TOKENS must be a whole number above 0');
  }

  return {
    port: Number(process.env['PORT'] ?? file.port ?? 9877),
    host: process.env['HOST'] ?? file.host ?? '127.0.0.1',
    defaultModel: process.env['EMBED_MODEL'] ?? file.defaultModel ?? DEFAULT_MODEL.name,
    cacheDir: process.env['EMBED_CACHE_DIR'] ?? file.cacheDir ?? DEFAULT_CACHE_DIR,
    prewarm: (process.env['EMBED_PREWARM'] ?? String(file.prewarm ?? 'false')) === 'true',
    batchLimit: Number(process.env['EMBED_BATCH_LIMIT'] ?? file.batchLimit ?? 512),
    maxTokens,
    allowedHosts: process.env['ALLOWED_HOSTS']?.split(',').map(h => h.trim()).filter(Boolean) ?? file.allowedHosts ?? [],
  };
}
