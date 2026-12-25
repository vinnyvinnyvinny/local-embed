/**
 * Runs the real model. Skipped when it isn't downloaded; never downloads it.
 * Looks in EMBED_CACHE_DIR, else ~/.local-embed/models.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { configureCacheDir, embed, embedBatch } from '../src/embedder.js';
import { DEFAULT_MODEL } from '../src/models.js';

const cacheDir = process.env['EMBED_CACHE_DIR'] ?? join(homedir(), '.local-embed', 'models');
const downloaded = existsSync(join(cacheDir, DEFAULT_MODEL.xenova_id, 'onnx', 'model_quantized.onnx'));

const TEXTS = [
  'Reset your password from the account settings page.',
  'Our office is closed on public holidays.',
  'Databases store rows of information in tables and indexes make lookups fast. '.repeat(6),
];

describe.skipIf(!downloaded)('real model', () => {
  beforeAll(() => configureCacheDir(cacheDir));

  it('gives a text the same vector alone or in a mixed-length batch', async () => {
    const batched = await embedBatch(TEXTS, DEFAULT_MODEL);
    for (const [i, text] of TEXTS.entries()) {
      expect(batched[i]).toEqual(await embed(text, DEFAULT_MODEL));
    }
  }, 60_000);

  it('refuses a text over the token limit', async () => {
    await expect(embed('database '.repeat(4000), DEFAULT_MODEL)).rejects.toThrow(/400\d tokens \(max 4000\)/);
  }, 60_000);

  it('scores a matching document above an unrelated one', async () => {
    const [match, other] = await embedBatch(TEXTS, DEFAULT_MODEL);
    const query = await embed('how do I change my login password', DEFAULT_MODEL, 'search_query');
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
    expect(dot(query, match)).toBeGreaterThan(dot(query, other));
  }, 60_000);
});
