import { afterEach, expect, it, vi } from 'vitest';
import { invokeCampWrite, waitForBackendHealth } from './camp-api';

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

it('wakes sleeping Render backend automatically before retrying failed write requests', async () => {
  let writeAttempts = 0;
  let healthCalls = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url === '/api/camp/write') {
      writeAttempts += 1;
      if (writeAttempts === 1) {
        return new Response('<html>502 Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ success: true, submission: { id: 'sub-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === '/api/health') {
      healthCalls += 1;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  const result = await invokeCampWrite(
    'submit_cp_solution',
    { problem_id: 'p1', language: 'cpp', source_code: 'int main(){return 0;}' },
    'jwt-token',
  );
  expect(result.success).toBe(true);
  expect(writeAttempts).toBe(2);
  expect(healthCalls).toBe(1);
});

it('does not retry structured JSON errors returned by the backend', async () => {
  let attempts = 0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    attempts += 1;
    return new Response(
      JSON.stringify({ error: 'Automated code runner is not configured yet.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  });

  await expect(
    invokeCampWrite('submit_cp_solution', { problem_id: 'p1' }, 'jwt-token'),
  ).rejects.toThrow('Automated code runner is not configured yet.');
  expect(attempts).toBe(1);
});
