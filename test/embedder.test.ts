import { vi, describe, it, expect, beforeEach } from 'vitest';

// Fake model: records each call and returns a fixed 768-value vector.
// Its tokenizer counts one token per character.
const { pipe } = vi.hoisted(() => ({
  pipe: Object.assign(vi.fn(), { tokenizer: { encode: (text: string) => [...text] } }),
}));
vi.mock('@huggingface/transformers', () => ({ env: {}, pipeline: async () => pipe }));

import { configureMaxTokens, embed, embedBatch } from '../src/embedder.js';
import { DEFAULT_MAX_TOKENS, DEFAULT_MODEL, TextTooLongError } from '../src/models.js';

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

  it('refuses the whole request if any text is over the limit, prefix included', async () => {
    configureMaxTokens('clustering: abc'.length);
    try {
      await expect(embedBatch(['abc', 'abcd'], DEFAULT_MODEL, 'clustering')).rejects.toThrow(/index 1 .*16 tokens \(max 15\)/);
      await expect(embed('abcd', DEFAULT_MODEL, 'clustering')).rejects.toBeInstanceOf(TextTooLongError);
      expect(pipe).not.toHaveBeenCalled();
      await expect(embedBatch(['abc'], DEFAULT_MODEL, 'clustering')).resolves.toHaveLength(1);
    } finally {
      configureMaxTokens(DEFAULT_MAX_TOKENS);
    }
  });

  it('lets other work run between texts', async () => {
    let callsWhenOtherWorkRan = -1;
    setImmediate(() => { callsWhenOtherWorkRan = pipe.mock.calls.length; });
    await embedBatch(['a', 'b', 'c', 'd'], DEFAULT_MODEL);
    expect(callsWhenOtherWorkRan).toBeGreaterThanOrEqual(0);
    expect(callsWhenOtherWorkRan).toBeLessThan(4);
  });
});
