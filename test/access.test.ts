import { describe, it, expect } from 'vitest';
import { refusalReason } from '../src/access.js';
import { buildServer } from '../src/server.js';

describe('refusalReason', () => {
  it.each([
    'localhost:9877', '127.0.0.1:9877', '[::1]:9877', 'host.docker.internal:9877',
    'host.containers.internal:9877', 'local-embed:9877', '172.17.0.1:9877', 'LOCALHOST',
  ])('allows Host %s without an Origin', host => {
    expect(refusalReason(host, undefined)).toBeNull();
  });

  it.each([undefined, '', 'evil.example', 'evil.example:9877', 'localhost.evil.example', '127.0.0.1.evil.example', 'a b'])(
    'refuses Host %s', host => {
      expect(refusalReason(host, undefined)).toContain('Host not allowed');
    });

  it.each([
    ['localhost:9877', 'http://localhost:9877'],
    ['192.168.1.20:9877', 'http://192.168.1.20:9877'], // own page, opened by address
    ['localhost:9877', 'http://127.0.0.1:3000'],
  ])('allows Host %s from Origin %s', (host, origin) => {
    expect(refusalReason(host, origin)).toBeNull();
  });

  it.each(['https://evil.example', 'http://203.0.113.5', 'http://203.0.113.5:9877', 'null', '', 'http://localhost.evil.example'])(
    'refuses Origin %s', origin => {
      expect(refusalReason('localhost:9877', origin)).toContain('not allowed');
    });

  it('allows extra hosts, ignoring case', () => {
    expect(refusalReason('embed.lan:9877', 'http://app.lan', ['Embed.lan', 'app.lan'])).toBeNull();
  });
});

describe('server', () => {
  it('refuses another site before the route runs, and allows a plain client', async () => {
    const server = await buildServer({ allowedHosts: [] });
    const pull = '/models/no-such-model/pull';
    const fromSite = await server.inject({ method: 'POST', url: pull, headers: { origin: 'https://evil.example' } });
    const plain = await server.inject({ method: 'POST', url: pull });
    expect(fromSite.statusCode).toBe(403);
    expect(plain.statusCode).toBe(404); // reached the route: unknown model
    await server.close();
  });
});
