import { afterEach, expect, it, vi } from 'vitest';
import { waitForBackendHealth } from './camp-api';

afterEach(() => {
  vi.restoreAllMocks();
});

it('retries transient cold-start responses before succeeding when /api/health wakes up', async () => {
  let calls = 0;
  const retries: number[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    expect(String(input)).toBe('/api/health');
    calls += 1;
    if (calls === 1) return new Response('Bad Gateway', { status: 502 });
    if (calls === 2) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ ok: true, stage: 'testing' }), { status: 200 });
  });

  const result = await waitForBackendHealth({
    delayMs: 5,
    maxWaitMs: 2_000,
    timeoutMs: 500,
    onRetry: (attempt) => retries.push(attempt),
  });

  expect(result).toEqual({ ok: true, stage: 'testing' });
  expect(calls).toBe(3);
  expect(retries).toEqual([1, 2]);
});
