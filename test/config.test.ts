import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadConfig } from '../src/config.js';

afterEach(() => { vi.unstubAllEnvs(); });

describe('loadConfig', () => {
  it('reads valid settings', async () => {
    vi.stubEnv('PORT', '1234');
    vi.stubEnv('EMBED_BATCH_LIMIT', '8');
    vi.stubEnv('EMBED_PREWARM', 'true');
    vi.stubEnv('EMBED_AUTO_DOWNLOAD', 'true');
    vi.stubEnv('ALLOWED_HOSTS', 'a.lan, b.lan');
    expect(await loadConfig()).toMatchObject({ port: 1234, batchLimit: 8, prewarm: true, autoDownload: true, allowedHosts: ['a.lan', 'b.lan'] });
  });

  it.each([
    ['PORT', 'abc'], ['PORT', '70000'], ['EMBED_BATCH_LIMIT', 'abc'], ['EMBED_BATCH_LIMIT', '0'],
    ['EMBED_MAX_TOKENS', '1.5'], ['EMBED_PREWARM', 'yes'], ['EMBED_AUTO_DOWNLOAD', 'yes'], ['EMBED_MODEL', 'typo'],
  ])('refuses %s=%s', async (name, value) => {
    vi.stubEnv(name, value);
    await expect(loadConfig()).rejects.toThrow(name);
  });
});
