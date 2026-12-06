export interface ModelInfo {
  name: string;
  xenova_id: string;
  dimensions: number;
  max_tokens: number;
  task_prefix: string;
}

export const KNOWN_MODELS: ModelInfo[] = [
  {
    name: 'nomic-embed-text-v1.5',
    xenova_id: 'Xenova/nomic-embed-text-v1.5',
    dimensions: 768,
    max_tokens: 8192,
    task_prefix: 'search_document: ',
  },
];

export const DEFAULT_MODEL = KNOWN_MODELS[0];
