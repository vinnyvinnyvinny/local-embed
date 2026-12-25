import { vi, describe, it, expect, beforeEach } from 'vitest';

// Fake model: records each call and returns a fixed 768-value vector.
const { pipe } = vi.hoisted(() => ({ pipe: vi.fn() }));
vi.mock('@huggingface/transformers', () => ({ env: {}, pipeline: async () => pipe }));

import { embedBatch } from '../src/embedder.js';
import { DEFAULT_MODEL } from '../src/models.js';

describe('embedBatch', () => {
  beforeEach(() => {
    pipe.mockReset();
    pipe.mockImplementation(async (text: string) => {
      const data = new Float32Array(768);
      data[text.length] = 2;
      return { data };
    });
  });

  it('sends each text to the model separately, prefixed and in order', async () => {
    const result = await embedBatch(['a', 'bbb'], DEFAULT_MODEL, 'clustering');
    expect(pipe.mock.calls.map(c => c[0])).toEqual(['clustering: a', 'clustering: bbb']);
    expect(result.map(v => v.indexOf(1))).toEqual(['clustering: a'.length, 'clustering: bbb'.length]);
  });

  it('lets other work run between texts', async () => {
    let callsWhenOtherWorkRan = -1;
    setImmediate(() => { callsWhenOtherWorkRan = pipe.mock.calls.length; });
    await embedBatch(['a', 'b', 'c', 'd'], DEFAULT_MODEL);
    expect(callsWhenOtherWorkRan).toBeGreaterThanOrEqual(0);
    expect(callsWhenOtherWorkRan).toBeLessThan(4);
  });
});
