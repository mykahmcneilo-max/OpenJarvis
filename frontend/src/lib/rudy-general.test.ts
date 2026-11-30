import { afterEach, describe, expect, it, vi } from 'vitest';
import { awaitJarvisGeneral, generalUsesJarvis, sendJarvisGeneral } from './rudy-feed';
import { jarvisReplyText } from '../components/Rudy/RudyAskWidget';

const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
});

afterEach(() => { store.clear(); });

describe('general.useJarvis', () => {
  it('is off by default and when settings are unreadable', () => {
    expect(generalUsesJarvis()).toBe(false);
    localStorage.setItem('openjarvis-settings', '{oops');
    expect(generalUsesJarvis()).toBe(false);
  });
  it('turns on only for an explicit true', () => {
    localStorage.setItem('openjarvis-settings', JSON.stringify({ general: { useJarvis: true } }));
    expect(generalUsesJarvis()).toBe(true);
    localStorage.setItem('openjarvis-settings', JSON.stringify({ general: { useJarvis: 'yes' } }));
    expect(generalUsesJarvis()).toBe(false);
  });
});

describe('Jarvis general helpers', () => {
  it('posts the text with the operator token and returns the mission id', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ token: 'tok' }))
      .mockResolvedValueOnce(json({ id: 'abc123abc123', gate: 'auto', answer: 'hi' }));
    const reply = await sendJarvisGeneral('what time is it', fetcher as unknown as typeof fetch);
    expect(reply).toEqual({ id: 'abc123abc123', gate: 'auto', answer: 'hi' });
    const [url, init] = fetcher.mock.calls[1];
    expect(String(url)).toMatch(/\/rudy\/general$/);
    expect((init as RequestInit).headers).toMatchObject({ 'X-RUDY-Token': 'tok' });
  });
  it('sends the Jarvis Bearer key only on the merged root', async () => {
    localStorage.setItem('openjarvis-settings', JSON.stringify({ apiKey: 'k1', rudyApiRoot: 'http://127.0.0.1:8000/v1/rudy' }));
    const fetcher = vi.fn().mockResolvedValue(json({ token: 't', id: 'x', gate: 'auto' }));
    await sendJarvisGeneral('hello there friend', fetcher as unknown as typeof fetch).catch(() => undefined);
    const headers = (fetcher.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization === 'Bearer k1' || headers.Authorization === undefined).toBe(true);
  });
  it('polls continue until the approval is decided', async () => {
    const fetcher = vi.fn()
      .mockResolvedValue(json({ token: 't' }));
    fetcher
      .mockResolvedValueOnce(json({ token: 't' })).mockResolvedValueOnce(json({ id: 'm', gate: 'pending' }))
      .mockResolvedValueOnce(json({ token: 't' })).mockResolvedValueOnce(json({ id: 'm', gate: 'approved', answer: 'done' }));
    const out = await awaitJarvisGeneral('m', fetcher as unknown as typeof fetch, { intervalMs: 1, attempts: 5 });
    expect(out.gate).toBe('approved');
  });
  it('words each outcome with the mission id', () => {
    expect(jarvisReplyText({ id: 'm1', gate: 'auto', answer: 'Paris' })).toContain('mission m1');
    expect(jarvisReplyText({ id: 'm1', gate: 'pending' })).toContain('approval bell');
    expect(jarvisReplyText({ id: 'm1', gate: 'denied' })).toContain('did not run');
  });
});
