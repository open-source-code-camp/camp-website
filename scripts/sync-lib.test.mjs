import test from 'node:test';
import assert from 'node:assert/strict';
import { checkpointFor, contributionFromPull, fetchUpdatedPulls } from './sync-lib.mjs';
const project = {
  id: 'p1',
  github_repo_id: 123,
  approved_at: '2026-12-02T00:00:00Z',
  last_synced_at: null,
};
const settings = { starts_at: '2026-12-01T00:00:00Z', ends_at: '2026-12-10T00:00:00Z' };
const pull = {
  number: 1,
  title: 'Fix the guide',
  merged_at: '2026-12-03T00:00:00Z',
  updated_at: '2026-12-03T00:00:00Z',
  user: { id: 456, login: 'builder', type: 'User' },
  base: { repo: { id: 123 } },
  html_url: 'https://github.com/owner/project/pull/1',
};
test('only actual human merges after approval and inside camp dates count', () => {
  assert.equal(contributionFromPull(pull, project, settings).github_user_id, 456);
  for (
    const override of [{ merged_at: null }, { merged_at: '2026-12-01T12:00:00Z' }, {
      merged_at: '2026-12-11T00:00:00Z',
    }, { user: { id: 2, login: 'automation[bot]', type: 'Bot' } }]
  ) assert.equal(contributionFromPull({ ...pull, ...override }, project, settings), null);
  assert.throws(
    () => contributionFromPull({ ...pull, base: { repo: { id: 999 } } }, project, settings),
    /identity/,
  );
});
test('pagination reaches the checkpoint and deduplicates overlapping pages', async () => {
  let calls = 0;
  const rows = await fetchUpdatedPulls(async (page) => {
    calls++;
    return page === 1 ? { items: [pull], hasNext: true } : {
      items: [pull, { ...pull, number: 2 }, {
        ...pull,
        number: 3,
        updated_at: '2026-11-01T00:00:00Z',
      }],
      hasNext: true,
    };
  }, '2026-12-02T00:00:00Z');
  assert.equal(calls, 2);
  assert.deepEqual(rows.map((p) => p.number), [1, 2]);
});
test('a failed later page rejects the run instead of silently advancing a checkpoint', async () => {
  await assert.rejects(
    fetchUpdatedPulls(async (page) => {
      if (page === 2) throw new Error('Rate limited');
      return { items: [pull], hasNext: true };
    }, settings.starts_at),
    /Rate limited/,
  );
});
test('page-limit exhaustion is a visible recoverable error', async () => {
  await assert.rejects(
    fetchUpdatedPulls(async () => ({ items: [pull], hasNext: true }), settings.starts_at, 2),
    /backfill/,
  );
});
test('a successful checkpoint overlaps six hours without preceding approval', () => {
  assert.equal(checkpointFor(project, settings), '2026-12-02T00:00:00.000Z');
  assert.equal(
    checkpointFor({ ...project, last_synced_at: '2026-12-04T12:00:00Z' }, settings),
    '2026-12-04T06:00:00.000Z',
  );
});
