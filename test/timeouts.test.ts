import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { fetchWithStallLimit, withTimeout } from '../src/timeouts.js';

describe('withTimeout', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('leaves no timer running once the promise settles', async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.resolve('ok'), 1000, 'late')).resolves.toBe('ok');
    await expect(withTimeout(Promise.reject(new Error('bad')), 1000, 'late')).rejects.toThrow('bad');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects when the promise takes too long', async () => {
    await expect(withTimeout(new Promise(() => {}), 10, 'late')).rejects.toThrow('late');
  });
});

describe('fetchWithStallLimit', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/silent') return;
      res.writeHead(200, { 'content-length': '5', 'x-test': 'yes' });
      if (req.url === '/stalls') { res.write('ab'); return; }
      // Slow but steady: longer in total than the limit, never silent for that long.
      [...'hello'].forEach((c, i) => setTimeout(() => (i === 4 ? res.end(c) : res.write(c)), i * 100));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.closeAllConnections(); server.close(); });

  it('allows a slow download that keeps moving', async () => {
    const res = await fetchWithStallLimit(300)(`${base}/steady`);
    expect(res.headers.get('x-test')).toBe('yes');
    expect(await res.text()).toBe('hello');
  });

  it.each(['/silent', '/stalls'])('gives up on %s', async path => {
    await expect(fetchWithStallLimit(200)(base + path).then(r => r.text())).rejects.toThrow('No data received for 0.2 seconds');
  });
});
