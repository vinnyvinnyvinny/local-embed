import { vi, it, expect } from 'vitest';

// Records the variable at the moment the library, which loads ONNX Runtime, is imported.
const { seen } = vi.hoisted(() => {
  delete process.env['ORT_DISABLE_TELEMETRY'];
  return { seen: [] as Array<string | undefined> };
});
vi.mock('@huggingface/transformers', () => {
  seen.push(process.env['ORT_DISABLE_TELEMETRY']);
  return { env: {}, pipeline: async () => ({}) };
});

import { ensureLoaded } from '../src/embedder.js';
import { DEFAULT_MODEL } from '../src/models.js';

it("turns off ONNX Runtime's telemetry before loading it", async () => {
  expect(seen).toEqual([]);
  await ensureLoaded(DEFAULT_MODEL);
  expect(seen).toEqual(['1']);
});
