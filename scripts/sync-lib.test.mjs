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

test('open issue counts exclude PRs, deduplicate pages, and distinguish disabled trackers', async () => {
  const { countOpenIssues } = await import('./sync-lib.mjs');
  let calls = 0;
  assert.equal(
    await countOpenIssues(async (page) => {
      calls++;
      return page === 1
        ? { items: [{ id: 1 }, { id: 2, pull_request: {} }], hasNext: true }
        : { items: [{ id: 1 }, { id: 3 }], hasNext: false };
    }),
    2,
  );
  assert.equal(calls, 2);
  assert.equal(
    await countOpenIssues(async () => {
      throw new Error('Must not fetch');
    }, false),
    null,
  );
  assert.equal(await countOpenIssues(async () => ({ items: [], hasNext: false })), 0);
  await assert.rejects(
    countOpenIssues(async (page) => {
      if (page === 2) throw new Error('Rate limited');
      return { items: [{ id: 1 }], hasNext: true };
    }),
    /Rate limited/,
  );
  await assert.rejects(
    countOpenIssues(async () => ({ items: [{ id: 1 }], hasNext: true }), true, 1),
    /snapshot is retained/,
  );
});

test('metadata failures leave their snapshot intact while PR checkpoint can advance', async () => {
  const { syncRepository } = await import('./repository-sync.mjs');
  let savedMetadata = false, checkpoint = false, rows = [], errors = [];
  const ok = await syncRepository({
    project: { ...project, github_owner_id: 7 },
    settings,
    started: settings.starts_at,
    github: async (path) => {
      if (path.startsWith('/repositories/')) {
        return {
          body: {
            id: 123,
            private: false,
            owner: { id: 7, type: 'User', login: 'owner' },
            name: 'project',
            stargazers_count: 12,
            has_issues: true,
          },
        };
      }
      if (path.includes('/issues')) throw new Error('Rate limited');
      return { body: [pull], hasNext: false };
    },
    saveMetadata: async () => {
      savedMetadata = true;
    },
    saveContributions: async (value) => {
      rows.push(...value);
    },
    complete: async () => {
      checkpoint = true;
      return true;
    },
    recordError: async (value) => {
      errors.push(value);
    },
  });
  assert.equal(ok, false);
  assert.equal(savedMetadata, false);
  assert.equal(checkpoint, true);
  assert.equal(rows.length, 1);
  assert.deepEqual(errors, [{ metadata_sync_error: 'Rate limited' }]);
});

test('PR failures do not discard a good metadata snapshot or advance the checkpoint', async () => {
  const { syncRepository } = await import('./repository-sync.mjs');
  let snapshot, checkpoint = false, errors = [];
  const ok = await syncRepository({
    project: { ...project, github_owner_id: 7 },
    settings,
    started: settings.starts_at,
    github: async (path) => {
      if (path.startsWith('/repositories/')) {
        return {
          body: {
            id: 123,
            private: false,
            owner: { id: 7, type: 'User', login: 'owner' },
            name: 'project',
            stargazers_count: 0,
            has_issues: false,
          },
        };
      }
      throw new Error('PR page unavailable');
    },
    saveMetadata: async (repository, issues) => {
      snapshot = [repository.stargazers_count, issues];
    },
    saveContributions: async () => {},
    complete: async () => {
      checkpoint = true;
      return true;
    },
    recordError: async (value) => {
      errors.push(value);
    },
  });
  assert.equal(ok, false);
  assert.deepEqual(snapshot, [0, null]);
  assert.equal(checkpoint, false);
  assert.deepEqual(errors, [{ last_sync_error: 'PR page unavailable' }]);
});

test('changed repository ownership prevents both sync stages', async () => {
  const { syncRepository } = await import('./repository-sync.mjs');
  let requests = 0, errors;
  const unexpected = async () => {
    throw new Error('Must not save');
  };
  assert.equal(
    await syncRepository({
      project: { ...project, github_owner_id: 7 },
      settings,
      started: settings.starts_at,
      github: async () => {
        requests++;
        return { body: { id: 123, private: false, owner: { id: 8, type: 'User' } } };
      },
      saveMetadata: unexpected,
      saveContributions: unexpected,
      complete: unexpected,
      recordError: async (value) => {
        errors = value;
      },
    }),
    false,
  );
  assert.equal(requests, 1);
  assert.match(errors.last_sync_error, /ownership/);
  assert.equal(errors.last_sync_error, errors.metadata_sync_error);
});

test('an empty intermediate page cannot silently advance a PR checkpoint', async () => {
  await assert.rejects(
    fetchUpdatedPulls(async () => ({ items: [], hasNext: true }), settings.starts_at),
    /pagination was incomplete/,
  );
});

test('org_slot repositories sync when owned by the configured GitHub organization', async () => {
  const { syncRepository } = await import('./repository-sync.mjs');
  let metadataSaved = false;
  let completed = false;
  const ok = await syncRepository({
    project: {
      ...project,
      slot_id: 'slot-uuid',
      repo_owner: 'open-source-code-camp',
      repo_name: 'web-dev-slot-1',
      github_owner_id: 999,
    },
    settings,
    started: settings.starts_at,
    github: async (path) => {
      if (path.startsWith('/repositories/')) {
        return {
          body: {
            id: 123,
            private: false,
            owner: { id: 4242, type: 'Organization', login: 'open-source-code-camp' },
            name: 'web-dev-slot-1',
            html_url: 'https://github.com/open-source-code-camp/web-dev-slot-1',
            stargazers_count: 1,
            has_issues: false,
          },
        };
      }
      return { body: [], hasNext: false };
    },
    saveMetadata: async () => {
      metadataSaved = true;
    },
    saveContributions: async () => {},
    complete: async () => {
      completed = true;
      return true;
    },
    recordError: async () => {
      throw new Error('Unexpected sync error');
    },
  });
  assert.equal(ok, true);
  assert.equal(metadataSaved, true);
  assert.equal(completed, true);
});
