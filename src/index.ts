import { homedir } from 'os';
import { join } from 'path';
import { startServer } from './server.js';
import { embed as _embed, embedBatch, ensureLoaded, isLoaded, configureCacheDir } from './embedder.js';
import { loadConfig } from './config.js';
import {
  DEFAULT_MODEL,
  KNOWN_MODELS,
  modelByName,
  type EmbedModel,
  type TaskType,
} from './models.js';

export { startServer };
export { embedBatch, isLoaded, ensureLoaded };
export { loadConfig };
export { DEFAULT_MODEL, KNOWN_MODELS, modelByName };
export type { EmbedModel, TaskType };
export type { Config } from './config.js';

export interface EmbedOptions {
  task?: TaskType;
  dimensions?: number;
}

export interface EmbedResult {
  embeddings: number[][];
  model: string;
  dimensions: number;
  count: number;
}

export class EmbeddingService {
  private model: EmbedModel;
  private cacheDir: string;

  constructor(opts: { model?: string; cacheDir?: string } = {}) {
    const modelName = opts.model ?? DEFAULT_MODEL.name;
    const found = modelByName(modelName);
    if (!found) throw new Error(`Unknown model: ${modelName}`);
    this.model = found;
    this.cacheDir = opts.cacheDir ?? join(homedir(), '.local-embed', 'models');
    configureCacheDir(this.cacheDir);
  }

  async load(): Promise<void> {
    await ensureLoaded(this.model);
  }

  async embed(texts: string[], opts: EmbedOptions = {}): Promise<EmbedResult> {
    const task = opts.task ?? 'search_document';
    const dimensions = opts.dimensions ?? this.model.dimensions;
    const embeddings = await embedBatch(texts, this.model, task, dimensions);
    return { embeddings, model: this.model.name, dimensions, count: embeddings.length };
  }

  async embedOne(text: string, opts: EmbedOptions = {}): Promise<number[]> {
    const task = opts.task ?? 'search_document';
    const dimensions = opts.dimensions ?? this.model.dimensions;
    return _embed(text, this.model, task, dimensions);
  }
}
