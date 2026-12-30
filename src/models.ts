import { existsSync } from 'fs';
import { join } from 'path';

export type TaskType = 'search_document' | 'search_query' | 'classification' | 'clustering';

export const TASK_PREFIXES: Record<TaskType, string> = {
  search_document: 'search_document: ',
  search_query: 'search_query: ',
  classification: 'classification: ',
  clustering: 'clustering: ',
};

// Memory use climbs steeply with length: about 2.3 GB for a 4,000-token text. The
// model itself takes 8,192, which needed over 8 GB when last measured.
export const DEFAULT_MAX_TOKENS = 4000;

export class TextTooLongError extends Error {}

export const SUPPORTED_DIMENSIONS = [64, 128, 256, 512, 768] as const;
export type SupportedDimensions = typeof SUPPORTED_DIMENSIONS[number];

export interface EmbedModel {
  name: string;
  xenova_id: string;
  /** The exact version on huggingface.co. A new one can change embeddings, so changing this needs a note in CHANGELOG.md. */
  revision: string;
  size_mb: number;
  max_tokens: number;
  dimensions: number;
  matryoshka_dimensions: number[];
  isDefault?: boolean;
}

export const KNOWN_MODELS: EmbedModel[] = [
  {
    name: 'nomic-embed-text-v1.5',
    xenova_id: 'nomic-ai/nomic-embed-text-v1.5',
    revision: 'e9b6763023c676ca8431644204f50c2b100d9aab',
    size_mb: 138,
    max_tokens: 8192,
    dimensions: 768,
    matryoshka_dimensions: [64, 128, 256, 512, 768],
    isDefault: true,
  },
];

export const DEFAULT_MODEL = KNOWN_MODELS.find(m => m.isDefault) ?? KNOWN_MODELS[0];

export function modelByName(name: string): EmbedModel | undefined {
  return KNOWN_MODELS.find(m => m.name === name);
}

// @huggingface/transformers stores files at <cacheDir>/<org>/<model-name>/
export function modelDir(model: EmbedModel, cacheDir: string): string {
  return join(cacheDir, ...model.xenova_id.split('/'));
}

const MODEL_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];

// The library gives a file its final name only once it has fully arrived, so a
// model is complete when every file is present.
export function isModelDownloaded(model: EmbedModel, cacheDir: string): boolean {
  return MODEL_FILES.every(file => existsSync(join(modelDir(model, cacheDir), file)));
}

export function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return norm === 0 ? vec : vec.map(v => v / norm);
}

export function truncateAndNormalize(vec: number[], dimensions: number): number[] {
  const sliced = dimensions === vec.length ? vec : vec.slice(0, dimensions);
  return l2Normalize(sliced);
}
