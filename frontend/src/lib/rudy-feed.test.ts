import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeRudyApiRoot, runMissionAction, rudyApiRoot, RUDY_DEFAULT_API_ROOT } from './rudy-feed';

function stubSettings(value: string | null) {
  vi.stubGlobal('localStorage', { getItem: () => value });
}

afterEach(() => vi.unstubAllGlobals());

describe('rudyApiRoot', () => {
  it('defaults to the merged Jarvis server', () => {
    stubSettings(null);
    expect(rudyApiRoot()).toBe('http://127.0.0.1:8000/v1/rudy');
    expect(RUDY_DEFAULT_API_ROOT).toBe('http://127.0.0.1:8000/v1/rudy');
  });

  it('uses the merged /v1/rudy root from settings and trims trailing slashes', () => {
    stubSettings(JSON.stringify({ apiUrl: 'http://127.0.0.1:8000', rudyApiRoot: 'http://127.0.0.1:8000/v1/rudy/' }));
    expect(rudyApiRoot()).toBe('http://127.0.0.1:8000/v1/rudy');
  });

  it('ignores remote, non-http and malformed overrides', () => {
    for (const bad of ['https://evil.example.com/v1/rudy', 'http://127.0.0.1.evil.com/api', 'file:///x', 'javascript:1', 5, '']) {
      stubSettings(JSON.stringify({ rudyApiRoot: bad }));
      expect(rudyApiRoot()).toBe(RUDY_DEFAULT_API_ROOT);
    }
    stubSettings('{not json');
    expect(rudyApiRoot()).toBe(RUDY_DEFAULT_API_ROOT);
    expect(normalizeRudyApiRoot('http://localhost:8011/v1/rudy')).toBe('http://localhost:8011/v1/rudy');
  });

  it('sends mutations to the configured root', async () => {
    stubSettings(JSON.stringify({ rudyApiRoot: 'http://127.0.0.1:8011/v1/rudy' }));
    const urls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => ({ token: 't' }) } as Response;
    });
    await runMissionAction('abc', 'retry', undefined, () => true, fetcher as unknown as typeof fetch);
    expect(urls[0]).toBe('http://127.0.0.1:8011/v1/rudy/command/operator-token');
    expect(urls[1]).toBe('http://127.0.0.1:8011/v1/rudy/missions/abc/retry');
  });
});

describe('rudyHeaders (Jarvis api key)', () => {
  const merged = 'http://127.0.0.1:8000/v1/rudy';
  it('adds the Bearer key only for the merged server', async () => {
    const { rudyHeaders } = await import('./rudy-feed');
    stubSettings(JSON.stringify({ apiKey: 'k-test' }));
    expect(rudyHeaders({ A: '1' }, merged)).toEqual({ A: '1', Authorization: 'Bearer k-test' });
    expect(rudyHeaders({ A: '1' }, 'http://127.0.0.1:8765/api')).toEqual({ A: '1' });
  });
  it('adds nothing without a key', async () => {
    const { rudyHeaders } = await import('./rudy-feed');
    stubSettings(null);
    expect(rudyHeaders({}, merged)).toEqual({});
  });
  it('sends Bearer plus operator token on merged mutations', async () => {
    stubSettings(JSON.stringify({ apiKey: 'k-test', rudyApiRoot: merged }));
    const seen: Record<string, string>[] = [];
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      seen.push(init?.headers as Record<string, string>);
      return { ok: true, status: 200, json: async () => ({ token: 't' }) } as Response;
    });
    await runMissionAction('abc', 'retry', undefined, () => true, fetcher as unknown as typeof fetch);
    expect(seen[0].Authorization).toBe('Bearer k-test');
    expect(seen[1]).toMatchObject({ Authorization: 'Bearer k-test', 'X-RUDY-Token': 't' });
  });
});
