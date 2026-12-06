import { cosmiconfig } from 'cosmiconfig';
import { homedir } from 'os';
import { join } from 'path';

export interface Config {
  port: number;
  host: string;
  cache_dir: string;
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

  return {
    port: Number(process.env['PORT'] ?? file.port ?? 9877),
    host: process.env['HOST'] ?? file.host ?? '0.0.0.0',
    cache_dir: process.env['EMBED_CACHE_DIR'] ?? file.cache_dir ?? DEFAULT_CACHE_DIR,
  };
}
