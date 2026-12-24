import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createCache } from './cache.mjs';
import { filterLeaderboardCatalog, filterProjectCatalog } from './filter.mjs';
import { createCampHandler } from './handler.mjs';
import { runCampSync } from './sync-runner.mjs';
import {
  AUTO_LABEL_WORKFLOW_CONTENT,
  ensureDomainMentorTeam,
  ensureSlotRepoFiles,
  hasSlotAllocationLabel,
  parseProposalFromPull,
  SLOT_PR_TEMPLATE_CONTENT,
  teamSlugForDomain,
} from './github-org.mjs';
import {
  analyzeDomainSlotPrConflicts,
  buildGitHubNewFileUrl,
  MENTOR_AUTO_LABEL_WORKFLOW_CONTENT,
  MENTOR_PR_TEMPLATE_CONTENT,
} from './auto-label.mjs';
import {
  createJudgeKeyPool,
  executeCodeAgainstTests,
  onlineCompilerIdForLanguage,
  parseApiKeyList,
  parseCpJudgeConfig,
} from './cp-judge.mjs';

test('cache supports TTL, stale-while-revalidate, singleflight, and generation-safe invalidation', async () => {
  let time = 1000;
  const cache = createCache({ maxEntries: 2, now: () => time });
  let loads = 0;

  // Concurrent misses coalesce into a single upstream load
  const [a, b] = await Promise.all([
    cache.getOrLoad('k1', async () => {
      loads++;
      return { v: loads };
    }, { ttlMs: 100, staleTtlMs: 200, tags: ['public'] }),
    cache.getOrLoad('k1', async () => {
      loads++;
      return { v: loads };
    }, { ttlMs: 100, staleTtlMs: 200, tags: ['public'] }),
  ]);
  assert.equal(loads, 1);
  assert.equal(a.cache, 'MISS');
  assert.deepEqual(b.value, { v: 1 });

  // Fresh hit
  time = 1050;
  const hit = await cache.getOrLoad('k1', async () => {
    loads++;
    return { v: loads };
  }, { ttlMs: 100, staleTtlMs: 200 });
  assert.equal(hit.cache, 'HIT');
  assert.equal(loads, 1);

  // Stale hit serves old value immediately and refreshes in background
  time = 1150;
  const pending = [];
  const stale = await cache.getOrLoad('k1', async () => {
    loads++;
    return { v: loads };
  }, { ttlMs: 100, staleTtlMs: 200, waitUntil: (p) => pending.push(p) });
  assert.equal(stale.cache, 'STALE');
  assert.deepEqual(stale.value, { v: 1 });
  await Promise.all(pending);
  assert.equal(loads, 2);

  // Refreshed entry is now fresh
  const refreshed = await cache.getOrLoad('k1', async () => {
    loads++;
    return { v: loads };
  }, { ttlMs: 100, staleTtlMs: 200 });
  assert.equal(refreshed.cache, 'HIT');
  assert.deepEqual(refreshed.value, { v: 2 });

  // LRU eviction keeps maxEntries bounded
  cache.set('k2', 2, { ttlMs: 100 });
  cache.set('k3', 3, { ttlMs: 100 });
  assert.equal(cache.info().entries, 2);
});

test('in-memory catalog filtering matches search, domain, tech, and pagination', () => {
  const catalog = {
    all_projects: 3,
    technologies: ['Python', 'React', 'Rust'],
    items: [
      {
        id: 'p1',
        domain_id: 'web-dev',
        title: 'Camp Portal',
        description: 'Frontend dashboard for builders',
        tech_stack: ['React'],
        help_needed: 'UI polish',
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'p2',
        domain_id: 'ai-ml',
        title: 'Leaf Lens',
        description: 'Plant classifier model',
        tech_stack: ['Python'],
        help_needed: 'Dataset tests',
        created_at: '2026-12-02T10:00:00Z',
      },
      {
        id: 'p3',
        domain_id: 'cp-dsa',
        title: 'Voxel Forge',
        description: 'Fast Rust voxel engine',
        tech_stack: ['Rust'],
        help_needed: 'Shaders and docs',
        created_at: '2026-12-03T10:00:00Z',
      },
    ],
  };

  const searched = filterProjectCatalog(catalog, { p_search: 'voxel' });
  assert.equal(searched.total, 1);
  assert.equal(searched.items[0].id, 'p3');
  assert.equal(searched.all_projects, 3);

  const paged = filterProjectCatalog(catalog, { p_page: 2, p_page_size: 2 });
  assert.equal(paged.total, 3);
  assert.deepEqual(paged.items.map((p) => p.id), ['p1']);

  const board = {
    items: [
      { rank: 1, username: 'alice', merged_prs: 5 },
      { rank: 1, username: 'bob', merged_prs: 5 },
      { rank: 3, username: 'charlie', merged_prs: 2 },
    ],
    stats: { merged_prs: 12, contributors: 3, projects: 3 },
  };
  const boardSearch = filterLeaderboardCatalog(board, { p_search: 'CHAR' });
  assert.equal(boardSearch.total, 1);
  assert.equal(boardSearch.items[0].rank, 3);
  assert.equal(boardSearch.stats.contributors, 3);
});

test('backend handler serves searches from cache without hitting Supabase and invalidates on write', async () => {
  const upstreamCalls = [];
  const sampleProjects = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      domain_id: 'web-dev',
      title: 'Camp Map',
      description: 'Interactive map for open source projects',
      tech_stack: ['React', 'TypeScript'],
      help_needed: 'Markers and search',
      created_at: '2026-12-02T00:00:00Z',
      status: 'approved',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      domain_id: 'ai-ml',
      title: 'Tensor Trail',
      description: 'Notebook helper for machine learning models',
      tech_stack: ['Python'],
      help_needed: 'Evaluation metrics',
      created_at: '2026-12-01T00:00:00Z',
      status: 'approved',
    },
  ];
  const sampleLeaderboard = [
    { rank: 1, github_id: 101, username: 'ada', merged_prs: 4, projects_count: 2 },
    { rank: 2, github_id: 102, username: 'linus', merged_prs: 2, projects_count: 1 },
  ];

  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    upstreamCalls.push({ url, method: init.method || 'GET', body: init.body });

    if (url.endsWith('/rest/v1/rpc/list_projects')) {
      return new Response(
        JSON.stringify({
          items: sampleProjects,
          total: sampleProjects.length,
          page: 1,
          page_size: 50,
          all_projects: sampleProjects.length,
          technologies: ['Python', 'React', 'TypeScript'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/rest/v1/rpc/get_leaderboard')) {
      return new Response(
        JSON.stringify({
          items: sampleLeaderboard,
          total: sampleLeaderboard.length,
          page: 1,
          page_size: 50,
          stats: { merged_prs: 6, contributors: 2, projects: 2 },
          sync: { last_complete_sync_at: null, last_run_at: null },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/rest/v1/domains')) {
      return new Response(
        JSON.stringify([
          { id: 'web-dev', name: 'Web & Game Development', biome: 'Builder', description: 'Web & Game', capacity: 12 },
          { id: 'cp-dsa', name: 'CP & DSA', biome: 'Algorithm', description: 'CP & DSA', capacity: 12 },
          { id: 'ai-ml', name: 'AI & Machine Learning', biome: 'Circuit', description: 'AI', capacity: 12 },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/rest/v1/camp_settings')) {
      return new Response(
        JSON.stringify([{ id: true, name: 'OSCC', starts_at: '2026-12-01T00:00:00Z', ends_at: null, registration_open: true }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/auth/v1/user')) {
      const auth = init.headers?.Authorization || init.headers?.authorization || '';
      if (!auth.includes('user-jwt')) {
        return new Response(JSON.stringify({ message: 'Invalid token' }), { status: 401 });
      }
      return new Response(
        JSON.stringify({
          id: 'actor-1',
          identities: [{ provider: 'github', identity_data: { sub: '900100' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id')) {
      return new Response(JSON.stringify([{ github_id: 900100 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/rest/v1/rpc/check_api_rate_limit') || url.endsWith('/rest/v1/rpc/change_camp_settings')) {
      return new Response(JSON.stringify(null), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/rest/v1/rpc/get_my_dashboard')) {
      const auth = init.headers?.Authorization || init.headers?.authorization || '';
      if (!auth.includes('user-jwt')) {
        return new Response(JSON.stringify({ code: '42501', message: 'Denied' }), { status: 403 });
      }
      return new Response(JSON.stringify({ projects: [], reviews: [], contributions: [], total: 0 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ message: 'Not mocked' }), { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    fetchImpl,
  });

  // Multiple searches hit Supabase only ONCE for the catalog
  const s1 = await handler(
    new Request(
      'https://camp.example/api/camp/read/list_projects?args=' +
        encodeURIComponent(JSON.stringify({ p_search: 'map' })),
    ),
  );
  assert.equal(s1.status, 200);
  assert.equal(s1.headers.get('X-Camp-Cache'), 'MISS-FILTER');
  const d1 = await s1.json();
  assert.equal(d1.total, 1);
  assert.equal(d1.items[0].title, 'Camp Map');

  const s2 = await handler(
    new Request(
      'https://camp.example/api/camp/read/list_projects?args=' +
        encodeURIComponent(JSON.stringify({ p_search: 'python', p_domain: 'ai-ml' })),
    ),
  );
  assert.equal(s2.status, 200);
  assert.equal(s2.headers.get('X-Camp-Cache'), 'HIT-FILTER');
  const d2 = await s2.json();
  assert.equal(d2.total, 1);
  assert.equal(d2.items[0].title, 'Tensor Trail');

  // Search with no results also hits 0 Supabase queries
  const s3 = await handler(
    new Request(
      'https://camp.example/api/camp/read/list_projects?args=' +
        encodeURIComponent(JSON.stringify({ p_search: 'nonexistent' })),
    ),
  );
  const d3 = await s3.json();
  assert.equal(d3.total, 0);
  assert.equal(upstreamCalls.filter((c) => c.url.includes('list_projects')).length, 1);

  // Leaderboard searches also reuse cached ranked list
  await handler(
    new Request(
      'https://camp.example/api/camp/read/get_leaderboard?args=' +
        encodeURIComponent(JSON.stringify({ p_search: 'ada' })),
    ),
  );
  const lb2 = await handler(
    new Request(
      'https://camp.example/api/camp/read/get_leaderboard?args=' +
        encodeURIComponent(JSON.stringify({ p_search: 'lin' })),
    ),
  );
  const lb2Body = await lb2.json();
  assert.equal(lb2Body.total, 1);
  assert.equal(lb2Body.items[0].rank, 2);
  assert.equal(upstreamCalls.filter((c) => c.url.includes('get_leaderboard')).length, 1);

  // Bootstrap caches public config
  const boot1 = await handler(new Request('https://camp.example/api/camp/bootstrap'));
  const boot2 = await handler(new Request('https://camp.example/api/camp/bootstrap'));
  assert.equal(boot1.status, 200);
  assert.equal(boot2.headers.get('X-Camp-Cache'), 'HIT');
  assert.equal(upstreamCalls.filter((c) => c.url.includes('/rest/v1/domains')).length, 1);

  // Private reads require bearer token and never cache publicly
  const privDenied = await handler(
    new Request('https://camp.example/api/camp/read/get_my_dashboard', { method: 'POST', body: '{}' }),
  );
  assert.equal(privDenied.status, 401);

  const privOk = await handler(
    new Request('https://camp.example/api/camp/read/get_my_dashboard', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-jwt' },
      body: '{}',
    }),
  );
  assert.equal(privOk.status, 200);
  assert.equal(privOk.headers.get('Cache-Control'), 'private, no-store');

  // Write invalidates public caches so next read fetches fresh data
  const writeRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_settings',
        settings: {
          registration_open: true,
          starts_at: '2026-12-01T00:00:00Z',
          ends_at: null,
        },
      }),
    }),
  );
  assert.equal(writeRes.status, 200);

  const s4 = await handler(
    new Request('https://camp.example/api/camp/read/list_projects'),
  );
  assert.equal(s4.headers.get('X-Camp-Cache'), 'MISS-FILTER');
  assert.equal(upstreamCalls.filter((c) => c.url.includes('list_projects')).length, 2);
});

test('Node write handler verifies GitHub ownership and rejects unowned repos', async () => {
  const rpcCalls = [];
  const fetchImpl = async (input) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: 'actor-1',
          identities: [{ provider: 'github', identity_data: { sub: '42' } }],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id')) {
      return new Response(JSON.stringify([{ github_id: 42 }]), { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
      return new Response('null', { status: 200 });
    }
    if (url === 'https://api.github.com/repos/builder/camp-app') {
      return new Response(
        JSON.stringify({
          id: 555,
          name: 'camp-app',
          html_url: 'https://github.com/builder/camp-app',
          private: false,
          archived: false,
          disabled: false,
          owner: { id: 42, type: 'User', login: 'builder' },
          stargazers_count: 3,
          has_issues: true,
        }),
        { status: 200 },
      );
    }
    if (url === 'https://api.github.com/repos/someone/not-theirs') {
      return new Response(
        JSON.stringify({
          id: 556,
          private: false,
          archived: false,
          disabled: false,
          owner: { id: 999, type: 'User', login: 'someone' },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/rest/v1/rpc/submit_proposal')) {
      rpcCalls.push(url);
      return new Response(JSON.stringify('11111111-1111-4111-8111-111111111111'), { status: 200 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    fetchImpl,
  });

  const payload = (repoUrl) =>
    JSON.stringify({
      action: 'submit_project',
      input: {
        repo_url: repoUrl,
        title: 'Camp App',
        description: 'A helpful open source camp toolkit with plenty of detail.',
        domain_id: 'web-dev',
        tech_stack: ['React', 'Node.js'],
        help_needed: 'Tests and documentation',
        deployment_url: '',
      },
    });

  const denied = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: payload('https://github.com/someone/not-theirs'),
    }),
  );
  assert.equal(denied.status, 400);
  assert.equal(rpcCalls.length, 0);

  const ok = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: payload('https://github.com/builder/camp-app'),
    }),
  );
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { project_id: '11111111-1111-4111-8111-111111111111' });
  assert.equal(rpcCalls.length, 1);
});

test('diagnostics route reports Supabase REST, RPC, auth, and service-role status without leaking secrets', async () => {
  const fetchImpl = async (input) => {
    const url = String(input);
    if (url.includes('/rest/v1/domains')) {
      return new Response(JSON.stringify([{ id: 'web-dev' }, { id: 'cp-dsa' }, { id: 'ai-ml' }]), {
        status: 200,
      });
    }
    if (url.endsWith('/rest/v1/rpc/get_home_summary')) {
      return new Response(JSON.stringify({ stats: { approved_projects: 0 } }), { status: 200 });
    }
    if (url.endsWith('/auth/v1/settings')) {
      return new Response(JSON.stringify({ external: { github: true } }), { status: 200 });
    }
    if (url.includes('/rest/v1/camp_settings')) {
      return new Response(JSON.stringify([{ id: true }]), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'super-secret-anon-string',
      SUPABASE_SERVICE_ROLE_KEY: 'super-secret-service-string',
    },
    fetchImpl,
  });

  const res = await handler(new Request('https://camp.example/api/camp/diagnostics'));
  assert.equal(res.status, 200);
  const raw = await res.text();
  assert.equal(raw.includes('super-secret'), false);
  const body = JSON.parse(raw);
  assert.equal(body.ok, true);
  assert.equal(body.checks.supabaseRest.domainsCount, 3);
  assert.equal(body.checks.supabaseRpc.hasStats, true);
  assert.equal(body.checks.supabaseAuth.githubEnabled, true);
  assert.equal(body.checks.supabaseServiceRole.ok, true);
});

test('slot booking and webhook close only slot-allocation PRs and keep normal PRs open', async () => {
  const closedPrNumbers = [];
  const grantedUsers = [];
  const bookedCalls = [];
  const secret = 'webhook-secret';

  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.includes('/rest/v1/domain_slots?select=*&github_repo_id=eq.7001')) {
      return new Response(
        JSON.stringify([
          {
            id: '33333333-3333-4333-8333-333333333333',
            domain_id: 'web-dev',
            slot_number: 1,
            repo_owner: 'open-source-code-camp',
            repo_name: 'web-dev-slot-1',
            repo_url: 'https://github.com/open-source-code-camp/web-dev-slot-1',
            github_repo_id: 7001,
            status: 'open',
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=id&github_id=eq.77')) {
      return new Response(JSON.stringify([{ id: '44444444-4444-4444-8444-444444444444' }]), {
        status: 200,
      });
    }
    if (url.endsWith('/rest/v1/rpc/book_domain_slot')) {
      bookedCalls.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify('55555555-5555-4555-8555-555555555555'), { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/mark_slot_maintainer_granted')) {
      return new Response('null', { status: 200 });
    }
    if (
      url.startsWith(
        'https://api.github.com/repos/open-source-code-camp/web-dev-slot-1/collaborators/',
      )
    ) {
      grantedUsers.push(url.split('/').pop());
      return new Response(null, { status: 204 });
    }
    if (
      url.startsWith(
        'https://api.github.com/repos/open-source-code-camp/web-dev-slot-1/pulls?state=open',
      )
    ) {
      return new Response(
        JSON.stringify([
          { number: 2, labels: [{ name: 'slot-allocation' }], user: { login: 'other-applicant' } },
          { number: 3, labels: [{ name: 'bug' }], user: { login: 'regular-contributor' } },
          { number: 4, labels: [], user: { login: 'docs-contributor' } },
        ]),
        { status: 200 },
      );
    }
    if (
      url.includes('/repos/open-source-code-camp/web-dev-slot-1/issues/') &&
      url.endsWith('/comments')
    ) {
      return new Response('{}', { status: 201 });
    }
    if (url.includes('/repos/open-source-code-camp/web-dev-slot-1/pulls/') && init.method === 'PATCH') {
      closedPrNumbers.push(Number(url.split('/').pop()));
      return new Response('{}', { status: 200 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG_TOKEN: 'gh-org-token',
      GITHUB_WEBHOOK_SECRET: secret,
    },
    fetchImpl,
  });

  const webhookPayload = JSON.stringify({
    action: 'closed',
    repository: { id: 7001, name: 'web-dev-slot-1', owner: { login: 'open-source-code-camp' } },
    pull_request: {
      number: 1,
      merged: true,
      merged_at: '2026-12-12T10:00:00Z',
      title: 'Camp Portal Slot Proposal',
      body: 'Thumbnail: https://example.com/cover.png\nTech: React, TypeScript\n\nA community portal built cleanly for contributors.',
      labels: [{ name: 'slot-allocation' }],
      user: { id: 901, login: 'winner-dev' },
      merged_by: { id: 77, login: 'mentor-alice' },
    },
  });
  const sig = 'sha256=' + createHmac('sha256', secret).update(webhookPayload).digest('hex');

  const badSig = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: { 'x-github-event': 'pull_request', 'x-hub-signature-256': 'sha256=bad' },
      body: webhookPayload,
    }),
  );
  assert.equal(badSig.status, 401);

  const ok = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: { 'x-github-event': 'pull_request', 'x-hub-signature-256': sig },
      body: webhookPayload,
    }),
  );
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.booked.maintainer_granted, true);
  assert.deepEqual(grantedUsers, ['winner-dev']);
  assert.deepEqual(closedPrNumbers, [2]);
  assert.equal(bookedCalls[0].p_thumbnail_url, 'https://example.com/cover.png');
  assert.equal(bookedCalls[0].p_mentor_id, '44444444-4444-4444-8444-444444444444');
});

test('dashboard syncs pre-login merged PRs and open PRs on GitHub immediately', async () => {
  const upserted = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/rest/v1/rpc/get_my_dashboard')) {
      return new Response(
        JSON.stringify({
          projects: [],
          reviews: [],
          contributions: upserted.length
            ? [{ id: 'c1', pr_number: 9, title: 'Fix search', project_id: 'proj-1', project_title: 'Open Campus', domain_id: 'web-dev', merged_at: '2026-12-10T00:00:00Z', author_login: 'gh-dev' }]
            : [],
          summary: { github_id: 505, username: 'gh-dev', merged_prs: upserted.length, projects_count: upserted.length ? 1 : 0 },
          total: upserted.length,
          page: 1,
          page_size: 25,
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/projects?select=')) {
      return new Response(
        JSON.stringify([
          {
            id: 'proj-1',
            title: 'Open Campus',
            domain_id: 'web-dev',
            github_repo_id: 8001,
            repo_owner: 'mentor-1',
            repo_name: 'open-campus',
            approved_at: '2026-12-01T00:00:00Z',
            slot_id: null,
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/domain_slots?select=')) {
      return new Response(
        JSON.stringify([
          {
            id: 'slot-1',
            domain_id: 'web-dev',
            slot_number: 1,
            repo_owner: 'open-source-code-camp',
            repo_name: 'web-dev-slot-1',
            repo_url: 'https://github.com/open-source-code-camp/web-dev-slot-1',
            github_repo_id: 7001,
            status: 'open',
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/camp_settings?select=starts_at')) {
      return new Response(JSON.stringify([{ starts_at: '2026-12-01T00:00:00Z', ends_at: null }]), {
        status: 200,
      });
    }
    if (url.includes('https://api.github.com/search/issues?q=') && url.includes('is%3Aopen')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              number: 4,
              title: 'My slot proposal',
              html_url: 'https://github.com/open-source-code-camp/web-dev-slot-1/pull/4',
              repository_url: 'https://api.github.com/repos/open-source-code-camp/web-dev-slot-1',
              labels: [{ name: 'slot-allocation' }],
              created_at: '2026-12-11T00:00:00Z',
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url.includes('https://api.github.com/search/issues?q=') && url.includes('is%3Amerged')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              number: 9,
              title: 'Fix search',
              html_url: 'https://github.com/mentor-1/open-campus/pull/9',
              repository_url: 'https://api.github.com/repos/mentor-1/open-campus',
              labels: [],
            },
          ],
        }),
        { status: 200 },
      );
    }
    if (url === 'https://api.github.com/repos/mentor-1/open-campus/pulls/9') {
      return new Response(
        JSON.stringify({
          number: 9,
          title: 'Fix search',
          html_url: 'https://github.com/mentor-1/open-campus/pull/9',
          merged_at: '2026-12-10T00:00:00Z',
          user: { id: 505, login: 'gh-dev', type: 'User', avatar_url: '' },
          base: { repo: { id: 8001 } },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/pull_requests?on_conflict=')) {
      upserted.push(...JSON.parse(String(init.body)));
      return new Response(null, { status: 201 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    fetchImpl,
  });

  const res = await handler(
    new Request('https://camp.example/api/camp/read/get_my_dashboard', {
      method: 'POST',
      headers: { Authorization: 'Bearer user-jwt', 'Content-Type': 'application/json' },
      body: '{}',
    }),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(upserted.length, 1);
  assert.equal(body.summary.merged_prs, 1);
  assert.equal(body.open_slot_prs.length, 1);
  assert.equal(body.open_slot_prs[0].is_slot_allocation, true);
});

test('assign_mentor adds mentor to GitHub org team, grants write access to slot repos, and falls back to direct collaborator if needed', async () => {
  const teamCalls = [];
  const collabCalls = [];
  const accessUpdates = [];
  let teamForbidden = false;

  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(
        JSON.stringify({ id: 'admin-1', identities: [{ provider: 'github', identity_data: { sub: '1' } }] }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id')) {
      return new Response(JSON.stringify([{ github_id: 1, username: 'admin' }]), { status: 200 });
    }
    if (url.includes('/rest/v1/profiles?select=username')) {
      return new Response(JSON.stringify([{ username: 'mentor-new' }]), { status: 200 });
    }
    if (url.includes('/rest/v1/domain_slots?select=repo_owner,repo_name')) {
      return new Response(
        JSON.stringify([
          { repo_owner: 'open-source-code-camp', repo_name: 'web-dev-slot-1' },
          { repo_owner: 'open-source-code-camp', repo_name: 'web-dev-slot-2' },
        ]),
        { status: 200 },
      );
    }
    if (
      url.endsWith('/rest/v1/rpc/check_api_rate_limit') ||
      url.endsWith('/rest/v1/rpc/assign_domain_mentor')
    ) {
      return new Response('null', { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/update_mentor_github_access')) {
      accessUpdates.push(JSON.parse(String(init.body)));
      return new Response('null', { status: 200 });
    }
    if (url === 'https://api.github.com/orgs/open-source-code-camp/teams/web-game-dev-mentors') {
      if (teamForbidden) return new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), { status: 403 });
      return new Response(JSON.stringify({ slug: 'web-game-dev-mentors', name: 'Web-Game-Dev-Mentors' }), { status: 200 });
    }
    if (url === 'https://api.github.com/orgs/open-source-code-camp/teams/web-game-dev-mentors/memberships/mentor-new') {
      teamCalls.push(url);
      return new Response(JSON.stringify({ state: 'pending', role: 'member' }), { status: 200 });
    }
    if (url.startsWith('https://api.github.com/orgs/open-source-code-camp/teams/web-game-dev-mentors/repos/')) {
      teamCalls.push(`${url}:${init.body}`);
      return new Response(null, { status: 204 });
    }
    if (url.includes('/collaborators/mentor-new')) {
      collabCalls.push(`${url}:${init.body}`);
      return new Response('{}', { status: 201 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG_TOKEN: 'gh-org-token',
    },
    fetchImpl,
  });

  const targetUser = '22222222-2222-4222-8222-222222222222';
  const res1 = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'assign_mentor', user_id: targetUser, domain_id: 'web-dev', remove: false }),
    }),
  );
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.github_access.state, 'pending');
  assert.equal(body1.github_access.team_slug, 'web-game-dev-mentors');
  assert.equal(body1.github_access.repos_synced, 2);
  assert.equal(teamCalls.filter((c) => c.includes('"permission":"push"')).length, 2);
  assert.equal(accessUpdates[0].p_state, 'pending');

  // Fallback when token lacks Org Members: Write
  teamForbidden = true;
  const res2 = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'assign_mentor', user_id: targetUser, domain_id: 'web-dev', remove: false }),
    }),
  );
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.github_access.state, 'pending');
  assert.equal(body2.github_access.repos_synced, 2);
  assert.equal(collabCalls.filter((c) => c.includes('"permission":"push"')).length, 2);
});

test('get_my_dashboard auto-updates pending mentor invite to active and collects open PRs across mentor repos', async () => {
  const { createHmac } = await import('node:crypto');
  const accessUpdates = [];
  let inviteAccepted = true;
  let dashboardReads = 0;

  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/rest/v1/rpc/get_my_dashboard')) {
      dashboardReads += 1;
      const state = accessUpdates.length > 0 ? 'active' : 'pending';
      return new Response(
        JSON.stringify({
          projects: [],
          mentored_projects: [
            {
              id: 'proj-personal-1',
              domain_id: 'web-dev',
              title: 'Mentor Kit',
              repo_owner: 'camp-mentor',
              repo_name: 'mentor-kit',
              repo_url: 'https://github.com/camp-mentor/mentor-kit',
              source_type: 'mentor_personal',
              status: 'approved',
            },
          ],
          reviews: [],
          mentor_assignments: [
            {
              user_id: 'mentor-1',
              domain_id: 'web-dev',
              domain_name: 'Web & Game Development',
              github_team_slug: 'web-game-dev-mentors',
              github_access_state: state,
              github_access_repos: 1,
              slots: [
                {
                  id: 'slot-1',
                  status: 'open',
                  repo_owner: 'open-source-code-camp',
                  repo_name: 'web-dev-slot-1',
                  repo_url: 'https://github.com/open-source-code-camp/web-dev-slot-1',
                  slot_number: 1,
                },
              ],
            },
          ],
          contributions: [],
          daily_contributions: [],
          mentor_daily_contributions: [],
          camp_daily_contributions: [],
          summary: { github_id: 2001, username: 'camp-mentor', merged_prs: 0, projects_count: 0 },
          total: 0,
          page: 1,
          page_size: 25,
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/projects?select=')) return new Response('[]', { status: 200 });
    if (url.includes('/rest/v1/domain_slots?select=')) return new Response('[]', { status: 200 });
    if (url.includes('/rest/v1/camp_settings?select=')) return new Response('[]', { status: 200 });
    if (url.startsWith('https://api.github.com/search/issues?')) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (url === 'https://api.github.com/orgs/open-source-code-camp/teams/web-game-dev-mentors/memberships/camp-mentor') {
      return new Response(
        JSON.stringify({ state: inviteAccepted ? 'active' : 'pending', role: 'member' }),
        { status: 200 },
      );
    }
    if (url.endsWith('/rest/v1/rpc/update_mentor_github_access')) {
      accessUpdates.push(JSON.parse(String(init.body)));
      return new Response('null', { status: 200 });
    }
    if (url.startsWith('https://api.github.com/repos/open-source-code-camp/web-dev-slot-1/pulls')) {
      return new Response(
        JSON.stringify([
          {
            number: 4,
            title: 'Slot proposal PR',
            html_url: 'https://github.com/open-source-code-camp/web-dev-slot-1/pull/4',
            created_at: '2026-12-12T10:00:00Z',
            updated_at: '2026-12-12T10:00:00Z',
            user: { login: 'student-1', avatar_url: '' },
            labels: [{ name: 'slot-allocation' }],
          },
        ]),
        { status: 200 },
      );
    }
    if (url.startsWith('https://api.github.com/repos/camp-mentor/mentor-kit/pulls')) {
      return new Response(
        JSON.stringify([
          {
            number: 9,
            title: 'Add docs to mentor personal repo',
            html_url: 'https://github.com/camp-mentor/mentor-kit/pull/9',
            created_at: '2026-12-12T12:00:00Z',
            updated_at: '2026-12-12T12:00:00Z',
            user: { login: 'student-2', avatar_url: '' },
            labels: [],
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=id,username&github_id=eq.2001')) {
      return new Response(JSON.stringify([{ id: 'mentor-1', username: 'camp-mentor' }]), { status: 200 });
    }
    if (url.includes('/rest/v1/domain_mentors?select=*&user_id=eq.mentor-1')) {
      return new Response(
        JSON.stringify([
          {
            user_id: 'mentor-1',
            domain_id: 'web-dev',
            github_team_slug: 'web-game-dev-mentors',
            github_access_state: 'pending',
            github_access_repos: 1,
          },
        ]),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG_TOKEN: 'gh-org-token',
      GITHUB_WEBHOOK_SECRET: 'hook-secret',
    },
    fetchImpl,
  });

  const dashRes = await handler(
    new Request('https://camp.example/api/camp/read/get_my_dashboard', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: '{}',
    }),
  );
  assert.equal(dashRes.status, 200);
  const dashBody = await dashRes.json();
  assert.equal(dashboardReads, 2);
  assert.equal(accessUpdates[0].p_state, 'active');
  assert.equal(dashBody.mentor_assignments[0].github_access_state, 'active');
  assert.equal(dashBody.mentor_open_prs.length, 2);
  assert.equal(dashBody.mentor_open_prs[0].repo_kind, 'mentor_personal');
  assert.equal(dashBody.mentor_open_prs[1].is_slot_allocation, true);

  // Also verify membership webhook updates pending invite to active
  const hookPayload = JSON.stringify({
    action: 'added',
    team: { slug: 'web-game-dev-mentors' },
    member: { id: 2001, login: 'camp-mentor' },
  });
  const sig = 'sha256=' + createHmac('sha256', 'hook-secret').update(hookPayload).digest('hex');
  const hookRes = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'membership',
        'x-hub-signature-256': sig,
      },
      body: hookPayload,
    }),
  );
  assert.equal(hookRes.status, 200);
  const hookBody = await hookRes.json();
  assert.equal(hookBody.updated_mentors, 1);
  assert.equal(accessUpdates.at(-1).p_state, 'active');
});

test('inspect-repo extracts metadata, README fallback, open issues, and add_mentor_project creates or pre-fills GitHub issues', async () => {
  const createdIssues = [];
  const savedRpcs = [];

  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(
        JSON.stringify({ id: 'mentor-1', identities: [{ provider: 'github', identity_data: { sub: '42' } }] }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id')) {
      return new Response(JSON.stringify([{ github_id: 42, username: 'camp-mentor' }]), { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) return new Response('null', { status: 200 });
    if (url === 'https://api.github.com/repos/camp-mentor/dev-toolkit') {
      return new Response(
        JSON.stringify({
          id: 909,
          name: 'dev-toolkit',
          html_url: 'https://github.com/camp-mentor/dev-toolkit',
          description: 'Short',
          language: 'TypeScript',
          topics: ['cli', 'react'],
          homepage: 'https://dev-toolkit.example.com',
          private: false,
          archived: false,
          disabled: false,
          owner: { id: 42, type: 'User', login: 'camp-mentor' },
        }),
        { status: 200 },
      );
    }
    if (url === 'https://api.github.com/repos/camp-mentor/dev-toolkit/languages') {
      return new Response(JSON.stringify({ TypeScript: 8000, CSS: 1200 }), { status: 200 });
    }
    if (url === 'https://api.github.com/repos/camp-mentor/dev-toolkit/readme') {
      return new Response(
        '# Dev Toolkit\n![build](https://img.shields.io/badge/build-ok-green)\nA full open-source developer toolkit with automated diagnostics and fast scaffolding for web apps.',
        { status: 200 },
      );
    }
    if (url.startsWith('https://api.github.com/repos/camp-mentor/dev-toolkit/issues?state=open')) {
      return new Response(
        JSON.stringify([
          {
            number: 14,
            title: 'Add unit tests for CLI flags',
            html_url: 'https://github.com/camp-mentor/dev-toolkit/issues/14',
            labels: [{ name: 'good first issue' }],
          },
          {
            number: 15,
            title: 'PR should be excluded',
            html_url: 'https://github.com/camp-mentor/dev-toolkit/pull/15',
            pull_request: { url: 'https://api.github.com/repos/camp-mentor/dev-toolkit/pulls/15' },
            labels: [],
          },
        ]),
        { status: 200 },
      );
    }
    if (url === 'https://api.github.com/repos/camp-mentor/dev-toolkit/issues' && init.method === 'POST') {
      createdIssues.push({
        auth: init.headers?.Authorization,
        body: JSON.parse(String(init.body)),
      });
      return new Response(
        JSON.stringify({
          number: 16,
          html_url: 'https://github.com/camp-mentor/dev-toolkit/issues/16',
          title: 'Starter docs',
        }),
        { status: 201 },
      );
    }
    if (url.endsWith('/rest/v1/rpc/add_mentor_project')) {
      savedRpcs.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify('33333333-3333-4333-8333-333333333333'), { status: 200 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    fetchImpl,
  });

  const inspectRes = await handler(
    new Request('https://camp.example/api/camp/inspect-repo', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ repo_url: 'https://github.com/camp-mentor/dev-toolkit' }),
    }),
  );
  assert.equal(inspectRes.status, 200);
  const inspected = await inspectRes.json();
  assert.equal(inspected.title, 'Dev Toolkit');
  assert.match(inspected.description, /developer toolkit with automated diagnostics/i);
  assert.deepEqual(inspected.tech_stack, ['TypeScript', 'CSS', 'cli', 'react']);
  assert.equal(inspected.deployment_url, 'https://dev-toolkit.example.com');
  assert.equal(
    inspected.thumbnail_url,
    'https://opengraph.githubassets.com/1/camp-mentor/dev-toolkit',
  );
  assert.equal(inspected.open_issues.length, 1);
  assert.equal(inspected.open_issues[0].number, 14);

  // Submitting with create_issue + github_provider_token opens an issue on GitHub and saves its URL
  const withTokenRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_mentor_project',
        create_issue: true,
        issue_title: 'Starter docs',
        github_provider_token: 'gho_mentor_token',
        input: {
          repo_url: inspected.repo_url,
          title: inspected.title,
          description: inspected.description,
          domain_id: 'web-dev',
          tech_stack: inspected.tech_stack,
          help_needed: 'Write quickstart docs and expand CLI tests.',
          deployment_url: inspected.deployment_url,
          thumbnail_url: inspected.thumbnail_url,
        },
      }),
    }),
  );
  assert.equal(withTokenRes.status, 200);
  const withTokenBody = await withTokenRes.json();
  assert.equal(withTokenBody.created_issue.number, 16);
  assert.equal(createdIssues[0].auth, 'Bearer gho_mentor_token');
  assert.match(savedRpcs[0].p_input.help_needed, /Issue #16: https:\/\/github\.com\/camp-mentor\/dev-toolkit\/issues\/16/);

  // Submitting without github_provider_token returns issue_prefill_url fallback
  const noTokenRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_mentor_project',
        create_issue: true,
        issue_title: 'Starter docs',
        input: {
          repo_url: inspected.repo_url,
          title: inspected.title,
          description: inspected.description,
          domain_id: 'web-dev',
          tech_stack: inspected.tech_stack,
          help_needed: 'Write quickstart docs and expand CLI tests.',
          deployment_url: inspected.deployment_url,
          thumbnail_url: inspected.thumbnail_url,
        },
      }),
    }),
  );
  assert.equal(noTokenRes.status, 200);
  const noTokenBody = await noTokenRes.json();
  assert.match(
    noTokenBody.issue_prefill_url,
    /^https:\/\/github\.com\/camp-mentor\/dev-toolkit\/issues\/new\?/,
  );
});

test('personal mentor repo PR/issue fetch falls back to mentor token, avoids org token, and reports token_required when blocked', async () => {
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    const auth = init.headers?.Authorization || '';
    if (url.endsWith('/rest/v1/rpc/get_my_dashboard')) {
      // Simulate pre-0005 payload without mentored_projects; projects contains personal repo
      return new Response(
        JSON.stringify({
          projects: [
            {
              id: 'proj-personal-2',
              domain_id: 'web-dev',
              title: 'Mentor Personal Repo',
              repo_owner: 'camp-mentor',
              repo_name: 'personal-app',
              repo_url: 'https://github.com/camp-mentor/personal-app',
              source_type: 'mentor_personal',
              status: 'approved',
            },
          ],
          reviews: [],
          mentor_assignments: [
            {
              user_id: 'mentor-1',
              domain_id: 'web-dev',
              domain_name: 'Web Development',
              github_team_slug: 'web-game-dev-mentors',
              github_access_state: 'active',
              github_access_repos: 0,
              slots: [],
            },
          ],
          contributions: [],
          summary: { github_id: 2001, username: 'camp-mentor', merged_prs: 0, projects_count: 0 },
          total: 0,
          page: 1,
          page_size: 25,
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/projects?select=')) return new Response('[]', { status: 200 });
    if (url.includes('/rest/v1/domain_slots?select=')) return new Response('[]', { status: 200 });
    if (url.includes('/rest/v1/camp_settings?select=')) return new Response('[]', { status: 200 });
    if (url.startsWith('https://api.github.com/search/issues?')) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (url.startsWith('https://api.github.com/repos/camp-mentor/personal-app/pulls')) {
      assert.notEqual(auth, 'Bearer gh-org-only-token', 'must never send org token to personal repo');
      if (auth !== 'Bearer gho_mentor_token') {
        return new Response(JSON.stringify({ message: 'Forbidden without mentor token' }), { status: 403 });
      }
      return new Response(
        JSON.stringify([
          {
            number: 21,
            title: 'Fix mobile nav on mentor personal repo',
            html_url: 'https://github.com/camp-mentor/personal-app/pull/21',
            created_at: '2026-12-12T15:00:00Z',
            updated_at: '2026-12-12T15:00:00Z',
            user: { login: 'student-9', avatar_url: '' },
            labels: [],
          },
        ]),
        { status: 200 },
      );
    }
    if (url.startsWith('https://api.github.com/repos/camp-mentor/personal-app/issues')) {
      assert.notEqual(auth, 'Bearer gh-org-only-token', 'must never send org token to personal repo');
      if (auth !== 'Bearer gho_mentor_token') {
        return new Response(JSON.stringify({ message: 'Forbidden without mentor token' }), { status: 403 });
      }
      return new Response(
        JSON.stringify([
          {
            number: 5,
            title: 'Add dark mode tokens',
            html_url: 'https://github.com/camp-mentor/personal-app/issues/5',
            created_at: '2026-12-12T14:00:00Z',
            updated_at: '2026-12-12T14:00:00Z',
            user: { login: 'camp-mentor' },
            labels: [{ name: 'good first issue' }],
          },
        ]),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG_TOKEN: 'gh-org-only-token',
    },
    fetchImpl,
  });

  // First load without mentor token reports repo in mentor_token_required_repos and does not cache []
  const blockedRes = await handler(
    new Request('https://camp.example/api/camp/read/get_my_dashboard', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: '{}',
    }),
  );
  assert.equal(blockedRes.status, 200);
  const blockedBody = await blockedRes.json();
  assert.equal(blockedBody.mentor_open_prs.length, 0);
  assert.equal(blockedBody.mentor_token_required_repos.length, 1);
  assert.equal(blockedBody.mentor_token_required_repos[0].repo_name, 'personal-app');

  // Second load with X-GitHub-Provider-Token succeeds immediately with both open PRs and open issues
  const authedRes = await handler(
    new Request('https://camp.example/api/camp/read/get_my_dashboard', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer jwt',
        'Content-Type': 'application/json',
        'X-GitHub-Provider-Token': 'gho_mentor_token',
      },
      body: '{}',
    }),
  );
  assert.equal(authedRes.status, 200);
  const authedBody = await authedRes.json();
  assert.equal(authedBody.mentor_token_required_repos.length, 0);
  assert.equal(authedBody.mentor_open_prs.length, 1);
  assert.equal(authedBody.mentor_open_prs[0].pr_number, 21);
  assert.equal(authedBody.mentor_open_issues.length, 1);
  assert.equal(authedBody.mentor_open_issues[0].issue_number, 5);
});

test('CAMP_STAGE=testing locks endpoints behind Supabase camp_access_settings.passcode and invalidates old cookies on passcode change', async () => {
  let dbPasscode = 'camp-secret-2026';

  const fetchImpl = async (input) => {
    const url = String(input);
    if (url.includes('/rest/v1/camp_access_settings?')) {
      return new Response(JSON.stringify([{ passcode: dbPasscode }]), { status: 200 });
    }
    if (url.includes('/rest/v1/domains')) {
      return new Response(
        JSON.stringify([
          { id: 'web-dev', name: 'Web & Game Development' },
          { id: 'cp-dsa', name: 'CP & DSA' },
          { id: 'ai-ml', name: 'AI & ML' },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/camp_settings')) {
      return new Response(JSON.stringify([{ id: true, name: 'OSCC', registration_open: true }]), {
        status: 200,
      });
    }
    return new Response('{}', { status: 500 });
  };

  const testingHandler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      CAMP_STAGE: 'testing',
    },
    fetchImpl,
  });

  const statusBefore = await testingHandler(new Request('https://camp.example/api/camp/access'));
  assert.equal(statusBefore.status, 200);
  assert.deepEqual(await statusBefore.json(), {
    stage: 'testing',
    unlocked: false,
    configured: true,
  });

  const blocked = await testingHandler(new Request('https://camp.example/api/camp/bootstrap'));
  assert.equal(blocked.status, 401);
  assert.equal((await blocked.json()).code, 'TESTING_LOCKED');

  const wrong = await testingHandler(
    new Request('https://camp.example/api/camp/access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong-pass' }),
    }),
  );
  assert.equal(wrong.status, 403);

  const unlock = await testingHandler(
    new Request('https://camp.example/api/camp/access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'camp-secret-2026' }),
    }),
  );
  assert.equal(unlock.status, 200);
  const unlockBody = await unlock.json();
  assert.ok(unlockBody.access_token, 'returns signed access_token for cross-site header auth');
  const setCookie = unlock.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert.match(cookiePair, /^oscc_testing_pass=/);

  const allowed = await testingHandler(
    new Request('https://camp.example/api/camp/bootstrap', {
      headers: { Cookie: cookiePair },
    }),
  );
  assert.equal(allowed.status, 200);

  // Header-only access works even when third-party cookies are blocked (e.g. Brave -> Render)
  const allowedHeader = await testingHandler(
    new Request('https://camp.example/api/camp/bootstrap', {
      headers: { 'X-Camp-Access-Token': unlockBody.access_token },
    }),
  );
  assert.equal(allowedHeader.status, 200);

  // Rotating passcode in Supabase invalidates previously signed cookies and header tokens
  dbPasscode = 'new-secret-pass';
  const invalidated = await testingHandler(
    new Request('https://camp.example/api/camp/bootstrap?fresh=1', {
      headers: { Cookie: cookiePair, 'X-Camp-Access-Token': unlockBody.access_token },
    }),
  );
  assert.equal(invalidated.status, 401);

  // Hosted stage stays open without cookie
  const hostedHandler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      CAMP_STAGE: 'hosted',
    },
    fetchImpl,
  });
  const hostedRes = await hostedHandler(new Request('https://camp.example/api/camp/bootstrap'));
  assert.equal(hostedRes.status, 200);
});

test('ensureDomainMentorTeam maps domains and auto-renames legacy Web-Dev-Mentors team', async () => {
  assert.equal(teamSlugForDomain('web-dev'), 'web-game-dev-mentors');
  assert.equal(teamSlugForDomain('cp-dsa'), 'cp-dsa-mentors');
  assert.equal(teamSlugForDomain('ai-ml'), 'ai-ml-mentors');

  const requests = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    const method = init.method || 'GET';
    requests.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/teams/web-game-dev-mentors') && method === 'GET') {
      return new Response('{}', { status: 404 });
    }
    if (url.endsWith('/teams/web-dev-mentors') && method === 'GET') {
      return new Response(JSON.stringify({ slug: 'web-dev-mentors', name: 'Web-Dev-Mentors' }), { status: 200 });
    }
    if (url.endsWith('/teams/web-dev-mentors') && method === 'PATCH') {
      return new Response(JSON.stringify({ slug: 'web-game-dev-mentors', name: 'Web-Game-Dev-Mentors' }), { status: 200 });
    }
    if (url.endsWith('/teams/cp-dsa-mentors') && method === 'GET') {
      return new Response('{}', { status: 404 });
    }
    if (url.endsWith('/orgs/open-source-code-camp/teams') && method === 'POST') {
      return new Response(JSON.stringify({ slug: 'cp-dsa-mentors', name: 'CP-DSA-Mentors' }), { status: 201 });
    }
    return new Response('{}', { status: 500 });
  };

  const renamed = await ensureDomainMentorTeam({
    org: 'open-source-code-camp',
    token: 'gh-org-token',
    domainId: 'web-dev',
    fetchImpl,
  });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.slug, 'web-game-dev-mentors');
  assert.equal(
    requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/teams/web-dev-mentors') && r.body?.name === 'Web-Game-Dev-Mentors'),
    true,
  );

  const created = await ensureDomainMentorTeam({
    org: 'open-source-code-camp',
    token: 'gh-org-token',
    domainId: 'cp-dsa',
    fetchImpl,
  });
  assert.equal(created.ok, true);
  assert.equal(created.slug, 'cp-dsa-mentors');
  assert.equal(
    requests.some((r) => r.method === 'POST' && r.body?.name === 'CP-DSA-Mentors'),
    true,
  );
});

test('score_pull_request validates score bounds, records PR score, and webhook ingests non-slot merged PRs', async () => {
  const rpcCalls = [];
  const upserts = [];
  const prUuid = '55555555-5555-4555-8555-555555555555';
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: '11111111-1111-4111-8111-111111111111',
          identities: [{ provider: 'github', identity_data: { sub: '2001' } }],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id,username')) {
      return new Response(JSON.stringify([{ github_id: 2001, username: 'camp-mentor' }]), { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
      return new Response('null', { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/score_pull_request')) {
      const payload = JSON.parse(String(init.body));
      rpcCalls.push(payload);
      return new Response(JSON.stringify({ pull_request_id: payload.p_pull_request, score: payload.p_score }), { status: 200 });
    }
    if (url.includes('/rest/v1/projects?select=*&status=eq.approved')) {
      return new Response(
        JSON.stringify([
          {
            id: 'proj-approved-1',
            github_repo_id: 77701,
            approved_at: '2026-12-01T00:00:00Z',
          },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/camp_settings?select=*')) {
      return new Response(JSON.stringify([{ starts_at: '2026-12-01T00:00:00Z', ends_at: null }]), { status: 200 });
    }
    if (url.includes('/rest/v1/pull_requests?on_conflict=github_repo_id,pr_number')) {
      upserts.push(...JSON.parse(String(init.body)));
      return new Response('null', { status: 201 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_WEBHOOK_SECRET: 'hook-secret',
    },
    fetchImpl,
  });

  const invalidRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'score_pull_request', pull_request_id: prUuid, score: 11, feedback: 'Bad' }),
    }),
  );
  assert.equal(invalidRes.status, 400);

  const validRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'score_pull_request', pull_request_id: prUuid, score: 9, feedback: 'Solid PR' }),
    }),
  );
  assert.equal(validRes.status, 200);
  assert.equal(rpcCalls[0].p_score, 9);
  assert.equal(rpcCalls[0].p_feedback, 'Solid PR');

  const hookBody = JSON.stringify({
    action: 'closed',
    repository: { id: 77701, name: 'camp-app', owner: { login: 'open-source-code-camp' } },
    pull_request: {
      number: 18,
      title: 'Add unit tests',
      html_url: 'https://github.com/open-source-code-camp/camp-app/pull/18',
      merged_at: '2026-12-16T10:00:00Z',
      merged: true,
      base: { repo: { id: 77701 } },
      user: { id: 3001, login: 'student-dev', avatar_url: '' },
      labels: [],
    },
  });
  const sig = 'sha256=' + createHmac('sha256', 'hook-secret').update(hookBody).digest('hex');
  const hookRes = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': sig,
      },
      body: hookBody,
    }),
  );
  assert.equal(hookRes.status, 200);
  const hookJson = await hookRes.json();
  assert.equal(hookJson.recorded_contribution, 18);
  assert.equal(upserts[0].pr_number, 18);
  assert.equal(upserts[0].author_login, 'student-dev');
});

test('fork slot-allocation checkbox/title auto-recognizes proposals, labels via webhook, and seeds repo files safely', async () => {
  // Unchecked PR template never triggers false positive
  assert.equal(hasSlotAllocationLabel({ title: 'Docs typo', body: SLOT_PR_TEMPLATE_CONTENT, labels: [] }), false);
  // Checked checkbox, directive, and [slot-allocation] title match
  assert.equal(
    hasSlotAllocationLabel({
      title: 'My Proposal',
      body: SLOT_PR_TEMPLATE_CONTENT.replace('- [ ] `slot-allocation`', '- [x] `slot-allocation`'),
      labels: [],
    }),
    true,
  );
  assert.equal(hasSlotAllocationLabel({ title: '[slot-allocation] Awesome App', body: '', labels: [] }), true);
  assert.equal(hasSlotAllocationLabel({ title: 'App', body: 'Label: slot-allocation', labels: [] }), true);

  const parsed = parseProposalFromPull(
    {
      number: 5,
      title: '[slot-allocation] Campus Navigator',
      body: `${SLOT_PR_TEMPLATE_CONTENT.replace('- [ ] `slot-allocation`', '- [x] `slot-allocation`')}\n\nA campus map tool built with accessible React routes and offline caching support.`,
    },
    'web-dev-slot-1',
  );
  assert.equal(parsed.title, 'Campus Navigator');
  assert.equal(parsed.description.includes('Pull Request Type'), false);
  assert.equal(parsed.description.includes('Campus map') || parsed.description.includes('campus map'), true);

  // ensureSlotRepoFiles continues gracefully if token lacks Workflows: write (403 on .github/workflows/*)
  const repoCalls = [];
  const templateSync = await ensureSlotRepoFiles({
    org: 'open-source-code-camp',
    repoName: 'web-dev-slot-1',
    token: 'gh-org-token',
    overwrite: true,
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      repoCalls.push({ url, method: init.method || 'GET' });
      if (url.endsWith('/labels')) return new Response('{}', { status: 422 });
      if (url.includes('/contents/.github/PULL_REQUEST_TEMPLATE.md') && (init.method || 'GET') === 'GET') {
        return new Response('{}', { status: 404 });
      }
      if (url.includes('/contents/.github/PULL_REQUEST_TEMPLATE.md') && init.method === 'PUT') {
        return new Response('{}', { status: 201 });
      }
      if (url.includes('/contents/.github/workflows/auto-label-slot.yml') && (init.method || 'GET') === 'GET') {
        return new Response('{}', { status: 404 });
      }
      if (url.includes('/contents/.github/workflows/auto-label-slot.yml') && init.method === 'PUT') {
        return new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), { status: 403 });
      }
      return new Response('{}', { status: 500 });
    },
  });
  assert.equal(templateSync.templateSynced, true);
  assert.equal(templateSync.workflowSynced, false);
  assert.equal(templateSync.warning.includes('Workflows: Read and write'), true);

  // Webhook auto-attaches slot-allocation label on newly opened fork PR checking [x] slot-allocation
  const addedLabels = [];
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG_TOKEN: 'gh-org-token',
      GITHUB_WEBHOOK_SECRET: 'hook-secret',
    },
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/domain_slots?select=*&status=eq.open&github_repo_id=eq.7009')) {
        return new Response(
          JSON.stringify([{ id: 'slot-9', repo_owner: 'open-source-code-camp', repo_name: 'web-dev-slot-1', status: 'open' }]),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/repos/open-source-code-camp/web-dev-slot-1/issues/14/labels') {
        addedLabels.push(JSON.parse(String(init.body)));
        return new Response('[]', { status: 200 });
      }
      return new Response('{}', { status: 500 });
    },
  });

  const payload = JSON.stringify({
    action: 'opened',
    repository: { id: 7009, name: 'web-dev-slot-1', owner: { login: 'open-source-code-camp' } },
    pull_request: {
      number: 14,
      state: 'open',
      title: 'My fork slot application',
      body: '- [x] `slot-allocation`\n\nBuilding a full-stack accessible scheduler for student communities.',
      labels: [],
      user: { id: 4444, login: 'fork-student' },
    },
  });
  const sig = 'sha256=' + createHmac('sha256', 'hook-secret').update(payload).digest('hex');
  const res = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': sig,
      },
      body: payload,
    }),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.labeled_slot_pr, 14);
  assert.deepEqual(addedLabels[0].labels, ['slot-allocation']);
});

test('dynamic workflow script filters against repo labels, strips comments/headings, and sync_slots preserves booked templates', async () => {
  // Multi-label directive and comment-safe recognition in hasSlotAllocationLabel & parseProposalFromPull
  assert.equal(
    hasSlotAllocationLabel({
      title: '[frontend] App proposal',
      body: '<!-- Labels: slot-allocation -->\nLabels: bug, challenge-1',
      labels: [],
    }),
    false,
  );
  assert.equal(
    hasSlotAllocationLabel({
      title: 'My proposal',
      body: 'Labels: bug, slot-allocation',
      labels: [],
    }),
    true,
  );
  const parsed = parseProposalFromPull(
    {
      number: 8,
      title: '[slot-allocation] [frontend] Neural Notes',
      body: `${SLOT_PR_TEMPLATE_CONTENT.replace('- [ ] `slot-allocation`', '- [x] `slot-allocation`').replace('Labels:', 'Labels: challenge-1')}\n\nA collaborative markdown and citation workspace for engineering teams.`,
    },
    'ai-ml-slot-1',
  );
  assert.equal(parsed.title, 'Neural Notes');
  assert.equal(parsed.description.includes('Labels'), false);
  assert.equal(parsed.description.includes('List comma-separated'), false);

  // Extract the embedded github-script from AUTO_LABEL_WORKFLOW_CONTENT and execute it against mock GitHub APIs
  const scriptMatch = AUTO_LABEL_WORKFLOW_CONTENT.match(/script:\s*\|\n([\s\S]+)$/);
  assert.ok(scriptMatch);
  const scriptBody = scriptMatch[1]
    .split('\n')
    .map((line) => (line.startsWith('            ') ? line.slice(12) : line))
    .join('\n');
  const runWorkflowScript = new Function(
    'context',
    'github',
    'core',
    `return (async () => {\n${scriptBody}\n})();`,
  );

  const infoLogs = [];
  const appliedBatches = [];
  const repoLabels = [
    { name: 'slot-allocation' },
    { name: 'Bug' },
    { name: 'challenge-1' },
    { name: 'frontend' },
    { name: 'good first issue' },
  ];
  const makeMockGitHub = () => ({
    paginate: async (fn, params) => fn(params),
    rest: {
      issues: {
        listLabelsForRepo: async () => repoLabels,
        addLabels: async (args) => {
          appliedBatches.push(args);
        },
      },
    },
  });
  const core = { info: (msg) => infoLogs.push(msg) };

  // Unedited PR template (even with HTML comment containing "Labels: bug, challenge-1") adds nothing
  await runWorkflowScript(
    {
      repo: { owner: 'open-source-code-camp', repo: 'ai-ml-slot-2' },
      payload: { pull_request: { number: 20, title: 'Docs fix', body: SLOT_PR_TEMPLATE_CONTENT, labels: [] } },
    },
    makeMockGitHub(),
    core,
  );
  assert.equal(appliedBatches.length, 0);

  // Contributor requests existing repo labels (mixed case + checkbox + title tag) and non-existent spam label
  await runWorkflowScript(
    {
      repo: { owner: 'open-source-code-camp', repo: 'ai-ml-slot-2' },
      payload: {
        pull_request: {
          number: 21,
          title: '[frontend] [nonexistent] Add dark theme',
          body: '- [x] good first issue — starter fix\nLabels: bug, Challenge-1, fake-spam-label',
          labels: [{ name: 'frontend' }],
        },
      },
    },
    makeMockGitHub(),
    core,
  );
  assert.equal(appliedBatches.length, 1);
  assert.deepEqual(appliedBatches[0].labels.sort(), ['Bug', 'challenge-1', 'good first issue']);

  // Mentor setup URL & templates generate valid pre-filled GitHub links without slot-allocation prompt
  assert.equal(MENTOR_PR_TEMPLATE_CONTENT.includes('slot-allocation'), false);
  assert.equal(MENTOR_AUTO_LABEL_WORKFLOW_CONTENT.includes('listLabelsForRepo'), true);
  const newUrl = buildGitHubNewFileUrl({
    owner: 'camp-mentor',
    repo: 'mentor-studio',
    branch: 'main',
    filename: '.github/workflows/auto-label.yml',
    value: MENTOR_AUTO_LABEL_WORKFLOW_CONTENT,
  });
  assert.equal(newUrl.startsWith('https://github.com/camp-mentor/mentor-studio/new/main?'), true);

  // sync_slots updates both template+workflow for open slots and workflow-only for booked slots
  const pushedPaths = [];
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG: 'open-source-code-camp',
      GITHUB_ORG_TOKEN: 'gh-org-token',
    },
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(
          JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', identities: [{ provider: 'github', identity_data: { sub: '2001' } }] }),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/profiles?select=github_id,username')) {
        return new Response(JSON.stringify([{ github_id: 2001, username: 'camp-mentor' }]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.includes('/rest/v1/domain_slots?select=*&status=eq.open')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/domain_slots?select=repo_owner,repo_name&status=eq.open')) {
        return new Response(
          JSON.stringify([{ repo_owner: 'open-source-code-camp', repo_name: 'web-dev-slot-1' }]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/domain_slots?') && url.includes('status=eq.booked')) {
        return new Response(
          JSON.stringify([{ repo_owner: 'open-source-code-camp', repo_name: 'web-dev-slot-2' }]),
          { status: 200 },
        );
      }
      if (url.endsWith('/labels')) {
        pushedPaths.push({ url, method: init.method || 'POST' });
        return new Response('{}', { status: 201 });
      }
      if (url.includes('/contents/.github/')) {
        if ((init.method || 'GET') === 'GET') return new Response('{}', { status: 404 });
        pushedPaths.push({ url, method: init.method });
        return new Response('{}', { status: 201 });
      }
      return new Response('{}', { status: 500 });
    },
  });

  const syncRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_slots' }),
    }),
  );
  assert.equal(syncRes.status, 200);
  const syncBody = await syncRes.json();
  assert.equal(syncBody.templates_updated, 1);
  assert.equal(syncBody.workflows_updated, 2);
  assert.equal(
    pushedPaths.some((p) => p.url.includes('web-dev-slot-2/contents/.github/PULL_REQUEST_TEMPLATE.md')),
    false,
  );
  assert.equal(
    pushedPaths.some((p) => p.url.includes('web-dev-slot-2/contents/.github/workflows/auto-label-slot.yml')),
    true,
  );
});

test('slot booking avoids commit-style titles/placeholders, enriches repo details, and get_project_details loads repo commits', async () => {
  // PR with generic commit title ("Update README.md") and unedited Help needed prompt strips placeholders cleanly
  const unedited = parseProposalFromPull(
    {
      number: 1,
      title: 'Update README.md',
      body: '## Pull Request Type\n\n- [x] `slot-allocation`\n\nThumbnail: https://\nTech: TypeScript, React\nHelp needed: Describe where contributors can help\n\nDescribe what you are building (at least 40 characters).',
    },
    'ai-ml-slot-3',
  );
  assert.equal(unedited.has_custom_title, false);
  assert.equal(unedited.has_custom_description, false);
  assert.equal(unedited.has_custom_tech, false);
  assert.equal(unedited.has_custom_help, false);
  assert.equal(unedited.title, 'Ai Ml Slot 3');
  assert.equal(unedited.description.includes('Help needed:'), false);

  const bookedPayloads = [];
  const metadataCalls = [];
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG: 'open-source-code-camp',
      GITHUB_ORG_TOKEN: 'gh-org-token',
      GITHUB_WEBHOOK_SECRET: 'hook-secret',
    },
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/domain_slots?select=*&github_repo_id=eq.7703')) {
        return new Response(
          JSON.stringify([{
            id: 'slot-3',
            domain_id: 'ai-ml',
            slot_number: 3,
            repo_owner: 'open-source-code-camp',
            repo_name: 'ai-ml-slot-3',
            repo_url: 'https://github.com/open-source-code-camp/ai-ml-slot-3',
            github_repo_id: 7703,
            status: 'open',
          }]),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/repos/open-source-code-camp/ai-ml-slot-3') {
        return new Response(
          JSON.stringify({
            id: 7703,
            name: 'ai-ml-slot-3',
            html_url: 'https://github.com/open-source-code-camp/ai-ml-slot-3',
            owner: { id: 10, login: 'open-source-code-camp' },
            description: "Open Source Code Camp ai-ml slot #3. Open a 'slot-allocation' PR to claim maintainer access.",
            language: 'Python',
            topics: ['llm', 'rag'],
            stargazers_count: 4,
            has_issues: true,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/ai-ml-slot-3/languages')) {
        return new Response(JSON.stringify({ Python: 4200, TypeScript: 800 }), { status: 200 });
      }
      if (url.includes('/ai-ml-slot-3/issues?state=open')) {
        return new Response(
          JSON.stringify([{ number: 2, title: 'Add dataset loader', html_url: 'https://github.com/open-source-code-camp/ai-ml-slot-3/issues/2', labels: [{ name: 'good first issue' }] }]),
          { status: 200 },
        );
      }
      if (url.endsWith('/ai-ml-slot-3/readme')) {
        return new Response('# Neural Study Assistant\n\nOpen Source Code Camp ai-ml slot #3. Open a \'slot-allocation\' PR to claim maintainer access.\nAn open-source AI study companion with local indexing and citation notes.', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/book_domain_slot')) {
        bookedPayloads.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify('99999999-9999-4999-8999-999999999999'), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/save_repository_metadata')) {
        metadataCalls.push(JSON.parse(String(init.body)));
        return new Response('null', { status: 200 });
      }
      if (url.includes('/collaborators/') || url.includes('/mark_slot_maintainer_granted')) {
        return new Response(null, { status: 204 });
      }
      if (url.includes('/pulls?state=open')) {
        return new Response('[]', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/get_project_details')) {
        return new Response(
          JSON.stringify({
            project: {
              id: '99999999-9999-4999-8999-999999999999',
              title: 'Neural Study Assistant',
              domain_id: 'ai-ml',
              repo_owner: 'open-source-code-camp',
              repo_name: 'ai-ml-slot-3',
              repo_url: 'https://github.com/open-source-code-camp/ai-ml-slot-3',
              description: 'An open-source AI study companion with local indexing and citation notes.',
              tech_stack: ['Python', 'llm'],
              help_needed: 'Add dataset loader',
              status: 'approved',
            },
            contributions: [],
            total: 0,
            page: 1,
            page_size: 25,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/repos/open-source-code-camp/ai-ml-slot-3/commits')) {
        return new Response(
          JSON.stringify([
            {
              sha: 'abcdef1234567890abcdef1234567890abcdef12',
              html_url: 'https://github.com/open-source-code-camp/ai-ml-slot-3/commit/abcdef1',
              author: { login: 'winner-student', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
              commit: {
                message: 'feat: implement vector index\n\nDetailed commit body',
                author: { name: 'Winner Student', date: '2026-12-14T16:40:00Z' },
              },
            },
          ]),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 500 });
    },
  });

  const payload = JSON.stringify({
    action: 'closed',
    repository: { id: 7703, name: 'ai-ml-slot-3', owner: { login: 'open-source-code-camp' } },
    pull_request: {
      number: 1,
      merged: true,
      merged_at: '2026-12-14T16:38:58Z',
      title: 'Update README.md',
      body: '## Pull Request Type\r\n\r\n- [x] `slot-allocation`\r\n\r\nThumbnail: https://\r\nTech: TypeScript, React\r\nHelp needed: Describe where contributors can help\r\n\r\nDescribe what you are building (at least 40 characters).',
      labels: [{ name: 'slot-allocation' }],
      user: { id: 901, login: 'winner-student' },
    },
  });
  const sig = 'sha256=' + createHmac('sha256', 'hook-secret').update(payload).digest('hex');
  const hookRes = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: { 'x-github-event': 'pull_request', 'x-hub-signature-256': sig },
      body: payload,
    }),
  );
  assert.equal(hookRes.status, 200);
  assert.equal(bookedPayloads[0].p_title, 'Neural Study Assistant');
  assert.equal(bookedPayloads[0].p_description.includes('AI study companion'), true);
  assert.deepEqual(bookedPayloads[0].p_tech_stack, ['Python', 'TypeScript', 'llm', 'rag']);
  assert.equal(metadataCalls[0].p_open_issues, 1);

  const detailRes = await handler(
    new Request(
      'https://camp.example/api/camp/read/get_project_details?p_project=' +
        encodeURIComponent('99999999-9999-4999-8999-999999999999') +
        '&p_page=1',
    ),
  );
  assert.equal(detailRes.status, 200);
  const detailBody = await detailRes.json();
  assert.equal(detailBody.commits.length, 1);
  assert.equal(detailBody.commits[0].short_sha, 'abcdef1');
  assert.equal(detailBody.commits[0].message, 'feat: implement vector index');
});

test('backend auto-sync updates immediately on wakeup after >=30 min sleep and schedules remaining time cleanly', async () => {
  let clock = Date.parse('2026-12-14T10:45:00Z');
  let dbLastRunAt = '2026-12-14T10:00:00Z';
  let activeRunningRows = [];
  let syncCount = 0;
  let scheduled = [];
  const nextTimerId = () => ({ id: scheduled.length + 1, unref() {} });

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    autoSync: true,
    syncIntervalMs: 30 * 60 * 1000,
    syncSchedulerOptions: {
      now: () => clock,
      setTimeoutFn: (fn, delay) => {
        const entry = { fn, delay };
        scheduled.push(entry);
        return nextTimerId();
      },
      clearTimeoutFn: () => {},
      onSync: async () => {
        syncCount++;
        dbLastRunAt = new Date(clock).toISOString();
        return { ok: true, checked: 3, failed: 0, runId: `run-${syncCount}` };
      },
    },
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.includes('/rest/v1/camp_sync_status')) {
        return new Response(JSON.stringify([{ last_run_at: dbLastRunAt, last_complete_sync_at: dbLastRunAt }]), { status: 200 });
      }
      if (url.includes('/rest/v1/sync_runs?select=id,started_at&status=eq.running')) {
        return new Response(JSON.stringify(activeRunningRows), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    },
  });

  // Backend wakes up after 45 min sleep -> health ping immediately triggers sync
  const pending = [];
  const res = await handler(
    new Request('https://camp.example/api/health'),
    undefined,
    { waitUntil: (p) => pending.push(p) },
  );
  assert.equal(res.status, 200);
  await Promise.all(pending);
  assert.equal(syncCount, 1);
  assert.equal(scheduled.at(-1).delay, 30 * 60 * 1000);

  // Within cooldown / 10 minutes later: fresh sync does not re-run and schedules only remaining 20 min
  clock += 10 * 60 * 1000;
  const freshCheck = await handler.checkAutoSync({ forceCheck: true });
  assert.equal(freshCheck.started, false);
  assert.equal(freshCheck.reason, 'fresh');
  assert.equal(freshCheck.nextInMs, 20 * 60 * 1000);
  assert.equal(scheduled.at(-1).delay, 20 * 60 * 1000);
  assert.equal(syncCount, 1);

  // If another worker (e.g. GitHub Actions) is actively running, scheduler skips duplicate run
  clock += 25 * 60 * 1000;
  activeRunningRows = [{ id: 'external-run', started_at: new Date(clock - 60_000).toISOString() }];
  const busyCheck = await handler.checkAutoSync({ forceCheck: true });
  assert.equal(busyCheck.started, false);
  assert.equal(busyCheck.reason, 'running_elsewhere');
  assert.equal(syncCount, 1);

  // Once external run finishes & >30m has elapsed, forced/scheduled check runs sync
  activeRunningRows = [];
  const dueCheck = await handler.checkAutoSync({ forceCheck: true });
  assert.equal(dueCheck.started, true);
  assert.equal(syncCount, 2);

  handler.stopAutoSync();
});

test('runCampSync fetches GitHub metadata/PRs and calls save_repository_metadata and finish_sync_run', async () => {
  const savedMetadata = [];
  const finishedRuns = [];
  const res = await runCampSync({
    url: 'https://example.supabase.co',
    serviceRoleKey: 'service-role-key',
    githubOrgToken: 'org-token',
    now: () => Date.parse('2026-12-14T18:00:00Z'),
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url.endsWith('/rest/v1/sync_runs') && init.method === 'POST') {
        return new Response(JSON.stringify([{ id: 'run-uuid-1' }]), { status: 201 });
      }
      if (url.includes('/rest/v1/domain_slots')) {
        return new Response('[]', { status: 200 });
      }
      if (url.includes('/rest/v1/camp_settings')) {
        return new Response(JSON.stringify([{ starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-16T23:59:59Z' }]), { status: 200 });
      }
      if (url.includes('/rest/v1/projects?select=*&status=eq.approved')) {
        return new Response(JSON.stringify([{
          id: 'proj-1',
          github_repo_id: 9001,
          github_owner_id: 10,
          repo_owner: 'open-source-code-camp',
          repo_name: 'ai-ml-slot-3',
          slot_id: 'slot-3',
          approved_at: '2026-12-14T16:38:58Z',
          last_synced_at: null,
        }]), { status: 200 });
      }
      if (url === 'https://api.github.com/repositories/9001') {
        return new Response(JSON.stringify({
          id: 9001,
          name: 'ai-ml-slot-3',
          html_url: 'https://github.com/open-source-code-camp/ai-ml-slot-3',
          owner: { id: 10, login: 'open-source-code-camp', type: 'Organization' },
          private: false,
          stargazers_count: 5,
          has_issues: true,
        }), { status: 200 });
      }
      if (url.includes('/repos/open-source-code-camp/ai-ml-slot-3/issues')) {
        return new Response(JSON.stringify([{ id: 11 }, { id: 12, pull_request: {} }]), { status: 200 });
      }
      if (url.includes('/repos/open-source-code-camp/ai-ml-slot-3/pulls')) {
        return new Response('[]', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/save_repository_metadata')) {
        savedMetadata.push(JSON.parse(String(init.body)));
        return new Response('null', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/complete_repository_sync')) {
        return new Response('true', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/finish_sync_run')) {
        finishedRuns.push(JSON.parse(String(init.body)));
        return new Response('true', { status: 200 });
      }
      return new Response('{}', { status: 500 });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.checked, 1);
  assert.equal(res.failed, 0);
  assert.equal(savedMetadata[0].p_open_issues, 1);
  assert.equal(savedMetadata[0].p_repository.stargazers_count, 5);
  assert.equal(finishedRuns[0].p_checked, 1);
});

test('save_resource_progress and verify_resource_progress enforce Drive or Learn proof URLs and call RPCs', async () => {
  const rpcCalls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: '11111111-1111-4111-8111-111111111111',
          identities: [{ provider: 'github', identity_data: { sub: '2001' } }],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id,username')) {
      return new Response(JSON.stringify([{ github_id: 2001, username: 'camp-admin' }]), { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
      return new Response('null', { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/upsert_resource_progress') || url.endsWith('/rest/v1/rpc/verify_resource_progress')) {
      const payload = JSON.parse(String(init.body));
      rpcCalls.push({ url, payload });
      return new Response(JSON.stringify({ ok: true, plan_id: payload.p_plan_id }), { status: 200 });
    }
    return new Response('{}', { status: 500 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    fetchImpl,
  });

  const badUrlRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_resource_progress',
        plan_id: 'basic',
        status: 'completed',
        transcript_url: 'https://learn.microsoft.com.evil.test/fake',
      }),
    }),
  );
  assert.equal(badUrlRes.status, 400);

  const missingProofRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_resource_progress',
        plan_id: 'basic',
        status: 'completed',
        transcript_url: '',
      }),
    }),
  );
  assert.equal(missingProofRes.status, 400);

  const folderDriveRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_resource_progress',
        plan_id: 'basic',
        status: 'completed',
        transcript_url: 'https://drive.google.com/drive/folders/1234567890abcdef',
      }),
    }),
  );
  assert.equal(folderDriveRes.status, 400);

  const saveTranscriptRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_resource_progress',
        plan_id: 'basic',
        status: 'completed',
        transcript_url: 'https://learn.microsoft.com/en-us/users/student/transcript/7ozqeb6q9l9965x',
      }),
    }),
  );
  assert.equal(saveTranscriptRes.status, 200);
  assert.equal(rpcCalls[0].payload.p_plan_id, 'basic');
  assert.equal(rpcCalls[0].payload.p_status, 'completed');

  const saveDriveRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_resource_progress',
        plan_id: 'ai-ml',
        status: 'completed',
        transcript_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing',
      }),
    }),
  );
  assert.equal(saveDriveRes.status, 200);
  assert.equal(rpcCalls[1].payload.p_plan_id, 'ai-ml');

  const verifyRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify_resource_progress',
        user_id: '22222222-2222-4222-8222-222222222222',
        plan_id: 'basic',
        verified: false,
        review_note: 'Show profile popup email next to completion badge.',
      }),
    }),
  );
  assert.equal(verifyRes.status, 200);
  assert.equal(rpcCalls[2].payload.p_verified, false);
  assert.equal(
    rpcCalls[2].payload.p_review_note,
    'Show profile popup email next to completion badge.',
  );
});

test('get_admin_overview enriches Drive screenshots, flags duplicates, and fetches Learn transcript summaries', async () => {
  const fetchImpl = async (input) => {
    const url = String(input);
    if (url.endsWith('/rest/v1/rpc/get_admin_overview')) {
      return new Response(
        JSON.stringify({
          projects: [],
          profiles: [],
          mentor_profiles: [],
          domains: [],
          mentors: [],
          slots: [],
          resource_submissions: [
            {
              user_id: 'u-1',
              username: 'alice',
              display_name: 'Alice',
              avatar_url: '',
              plan_id: 'basic',
              status: 'completed',
              transcript_url: 'https://drive.google.com/file/d/1SameDriveFileId1234/view?usp=sharing',
              verified: false,
              review_note: '',
              updated_at: '2026-12-15T10:00:00Z',
            },
            {
              user_id: 'u-2',
              username: 'bob',
              display_name: 'Bob',
              avatar_url: '',
              plan_id: 'basic',
              status: 'completed',
              transcript_url: 'https://drive.google.com/open?id=1SameDriveFileId1234',
              verified: false,
              review_note: '',
              updated_at: '2026-12-15T10:05:00Z',
            },
            {
              user_id: 'u-3',
              username: 'carol',
              display_name: 'Carol',
              avatar_url: '',
              plan_id: 'basic',
              status: 'completed',
              transcript_url: 'https://learn.microsoft.com/en-us/users/carol/transcript/7ozqeb6q9l9965x',
              verified: false,
              review_note: '',
              updated_at: '2026-12-15T10:10:00Z',
            },
          ],
          sync_runs: [],
          audit_logs: [],
          total_profiles: 0,
          total_audit_logs: 0,
          page: 1,
          page_size: 25,
          sync: {},
        }),
        { status: 200 },
      );
    }
    if (url === 'https://learn.microsoft.com/api/profiles/transcript/share/7ozqeb6q9l9965x') {
      return new Response(
        JSON.stringify({
          userName: 'Carol Builder',
          totalModulesCompleted: 5,
          totalLearningPathsCompleted: 1,
          totalTrainingMinutes: 140,
          modulesCompleted: [
            { title: 'Introduction to GitHub' },
            { title: 'Communicate using Markdown' },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 404 });
  };

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
    },
    fetchImpl,
  });

  const res = await handler(
    new Request('https://camp.example/api/camp/read/get_admin_overview', {
      headers: { Authorization: 'Bearer jwt' },
    }),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  const [alice, bob, carol] = body.resource_submissions;
  assert.equal(alice.proof_kind, 'drive');
  assert.equal(alice.drive_file_id, '1SameDriveFileId1234');
  assert.match(alice.drive_preview_url, /thumbnail\?id=1SameDriveFileId1234/);
  assert.deepEqual(alice.duplicate_with, ['bob']);
  assert.deepEqual(bob.duplicate_with, ['alice']);
  assert.equal(carol.proof_kind, 'transcript');
  assert.equal(carol.transcript_summary?.found, true);
  assert.equal(carol.transcript_summary?.user_name, 'Carol Builder');
  assert.equal(carol.transcript_summary?.total_modules, 5);
  assert.deepEqual(carol.transcript_summary?.sample_modules, [
    'Introduction to GitHub',
    'Communicate using Markdown',
  ]);
});

test('enforce single open slot-allocation PR per user per domain in analysis, webhook, sync_slots, and book_slot_pr', async () => {
  // Pure per-domain conflict analysis: allows 1 open PR per domain, flags 2nd open PR in same domain
  const conflicts = analyzeDomainSlotPrConflicts({
    domainSlots: [
      { id: 'w1', domain_id: 'web-dev', slot_number: 1, repo_name: 'web-dev-slot-1', status: 'open' },
      { id: 'w2', domain_id: 'web-dev', slot_number: 2, repo_name: 'web-dev-slot-2', status: 'open' },
      { id: 'a1', domain_id: 'ai-ml', slot_number: 1, repo_name: 'ai-ml-slot-1', status: 'open' },
    ],
    openPrsBySlotId: new Map([
      [
        'w1',
        [{ number: 2, created_at: '2026-12-15T08:00:00Z', user_id: 5001, user_login: 'student', is_slot_allocation: true }],
      ],
      [
        'w2',
        [{ number: 5, created_at: '2026-12-15T08:05:00Z', user_id: 5001, user_login: 'student', is_slot_allocation: true }],
      ],
      [
        'a1',
        [{ number: 1, created_at: '2026-12-15T08:10:00Z', user_id: 5001, user_login: 'student', is_slot_allocation: true }],
      ],
    ]),
  });
  assert.equal(conflicts.get('w1:2')?.kind, 'multiple_open_primary');
  assert.equal(conflicts.get('w2:5')?.kind, 'duplicate_open');
  assert.equal(conflicts.get('w2:5')?.primary_repo, 'web-dev-slot-1');
  assert.equal(conflicts.get('a1:1'), undefined);

  // Webhook auto-closes duplicate slot-allocation PR opened in the same domain while keeping earliest open
  const webhookClosed = [];
  const webhookComments = [];
  const webhookSecret = 'hook-secret';
  const webSlots = [
    {
      id: '33333333-3333-4333-8333-333333333301',
      domain_id: 'web-dev',
      slot_number: 1,
      repo_owner: 'open-source-code-camp',
      repo_name: 'web-dev-slot-1',
      github_repo_id: 7101,
      status: 'open',
    },
    {
      id: '33333333-3333-4333-8333-333333333302',
      domain_id: 'web-dev',
      slot_number: 2,
      repo_owner: 'open-source-code-camp',
      repo_name: 'web-dev-slot-2',
      github_repo_id: 7102,
      status: 'open',
    },
  ];
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      GITHUB_ORG_TOKEN: 'gh-org-token',
      GITHUB_WEBHOOK_SECRET: webhookSecret,
    },
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(
          JSON.stringify({ id: 'mentor-1', identities: [{ provider: 'github', identity_data: { sub: '2001' } }] }),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/profiles?select=github_id,username')) {
        return new Response(JSON.stringify([{ github_id: 2001, username: 'camp-mentor' }]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.includes('/rest/v1/user_roles?') && url.includes('role=eq.admin')) {
        return new Response('[]', { status: 200 });
      }
      if (url.includes('/rest/v1/domain_mentors?')) {
        return new Response(JSON.stringify([{ domain_id: 'web-dev' }]), { status: 200 });
      }
      if (url.includes('/rest/v1/domain_slots?select=*&status=eq.open&github_repo_id=eq.7102')) {
        return new Response(JSON.stringify([webSlots[1]]), { status: 200 });
      }
      if (url.includes('/rest/v1/domain_slots?select=*&id=eq.33333333-3333-4333-8333-333333333302')) {
        return new Response(JSON.stringify([webSlots[1]]), { status: 200 });
      }
      if (url.includes('/rest/v1/domain_slots?') && url.includes('status=eq.booked')) {
        return new Response(
          JSON.stringify([
            {
              id: 'slot-w1-booked',
              domain_id: 'web-dev',
              slot_number: 1,
              repo_name: 'web-dev-slot-1',
              status: 'booked',
              booked_by_github_id: 6006,
              booked_by_login: 'booked-student',
              booked_pr_number: 9,
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/domain_slots?') && url.includes('domain_id=eq.web-dev')) {
        return new Response(JSON.stringify(webSlots), { status: 200 });
      }
      if (
        url.startsWith('https://api.github.com/repos/open-source-code-camp/web-dev-slot-1/pulls?state=open')
      ) {
        return new Response(
          JSON.stringify([
            {
              number: 2,
              created_at: '2026-12-15T08:00:00Z',
              labels: [{ name: 'slot-allocation' }],
              user: { id: 5001, login: 'student' },
            },
          ]),
          { status: 200 },
        );
      }
      if (
        url.startsWith('https://api.github.com/repos/open-source-code-camp/web-dev-slot-2/pulls?state=open')
      ) {
        return new Response(
          JSON.stringify([
            {
              number: 5,
              created_at: '2026-12-15T08:05:00Z',
              labels: [{ name: 'slot-allocation' }],
              user: { id: 5001, login: 'student' },
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/pulls?state=closed')) {
        return new Response('[]', { status: 200 });
      }
      if (url.includes('/contents/.github/')) {
        return new Response('{}', { status: 200 });
      }
      if (url.endsWith('/labels')) {
        return new Response('{}', { status: 201 });
      }
      if (
        url === 'https://api.github.com/repos/open-source-code-camp/web-dev-slot-2/pulls/5' &&
        (!init.method || init.method === 'GET')
      ) {
        return new Response(
          JSON.stringify({
            number: 5,
            state: 'open',
            labels: [{ name: 'slot-allocation' }],
            user: { id: 6006, login: 'booked-student' },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/issues/') && url.endsWith('/comments')) {
        webhookComments.push({ url, body: JSON.parse(String(init.body)).body });
        return new Response('{}', { status: 201 });
      }
      if (url.includes('/pulls/') && init.method === 'PATCH') {
        webhookClosed.push(url);
        return new Response('{}', { status: 200 });
      }
      if (url.endsWith('/merge')) {
        throw new Error('Should never merge PR when contributor already booked a slot in this domain');
      }
      return new Response('{}', { status: 500 });
    },
  });

  const payload = JSON.stringify({
    action: 'opened',
    repository: { id: 7102, name: 'web-dev-slot-2', owner: { login: 'open-source-code-camp' } },
    pull_request: {
      number: 5,
      state: 'open',
      created_at: '2026-12-15T08:05:00Z',
      title: '[slot-allocation] Second slot try',
      body: '- [x] `slot-allocation`\n\nTrying to grab a second slot in the same domain.',
      labels: [],
      user: { id: 5001, login: 'student' },
    },
  });
  const sig = 'sha256=' + createHmac('sha256', webhookSecret).update(payload).digest('hex');
  const webhookRes = await handler(
    new Request('https://camp.example/api/webhooks/github', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': sig,
      },
      body: payload,
    }),
  );
  assert.equal(webhookRes.status, 200);
  const webhookBody = await webhookRes.json();
  assert.equal(webhookBody.closed_duplicate_slot_pr, 5);
  assert.equal(webhookBody.duplicate_reason, 'duplicate_open_slot_pr');
  assert.equal(webhookBody.existing_repo, 'web-dev-slot-1');
  assert.equal(webhookBody.existing_pr, 2);
  assert.equal(webhookClosed.some((u) => u.endsWith('/web-dev-slot-2/pulls/5')), true);
  assert.match(webhookComments[0].body, /only one open/i);

  // Mentor attempting to merge & book slot-w2 for a contributor who already holds a slot in web-dev is blocked BEFORE GitHub merge
  const bookBlockedRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'book_slot_pr',
        slot_id: '33333333-3333-4333-8333-333333333302',
        pr_number: 5,
      }),
    }),
  );
  assert.equal(bookBlockedRes.status, 409);
  const bookBlockedBody = await bookBlockedRes.json();
  assert.match(bookBlockedBody.error, /Only one slot per domain/);

  // sync_slots also sweeps & closes duplicate open slot-allocation PRs across open domain slots
  webhookClosed.length = 0;
  const syncRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_slots', domain_id: 'web-dev' }),
    }),
  );
  assert.equal(syncRes.status, 200);
  const syncBody = await syncRes.json();
  assert.equal(syncBody.closed_duplicates.length, 1);
  assert.equal(syncBody.closed_duplicates[0].repo_name, 'web-dev-slot-2');
  assert.equal(syncBody.closed_duplicates[0].pr_number, 5);
  assert.equal(webhookClosed.some((u) => u.endsWith('/web-dev-slot-2/pulls/5')), true);
});

test('save_announcement and delete_announcement validate inputs, invoke RPCs, and keep HomeSummary cache updated', async () => {
  const rpcCalls = [];
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    },
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) {
        return new Response(
          JSON.stringify({ id: 'admin-1', identities: [{ provider: 'github', identity_data: { sub: '1001' } }] }),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/profiles?select=github_id,username')) {
        return new Response(JSON.stringify([{ github_id: 1001, username: 'jayant' }]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/upsert_announcement')) {
        const body = JSON.parse(String(init.body || '{}'));
        rpcCalls.push({ rpc: 'upsert_announcement', body });
        return new Response(
          JSON.stringify({
            id: body.p_id || 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            title: body.p_title,
            body: body.p_body,
            category: body.p_category,
            link_url: body.p_link_url,
            link_label: body.p_link_label,
            pinned: body.p_pinned,
            is_active: body.p_is_active,
            author_username: 'jayant',
            created_at: '2026-12-15T10:00:00Z',
            updated_at: '2026-12-15T10:00:00Z',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/delete_announcement')) {
        const body = JSON.parse(String(init.body || '{}'));
        rpcCalls.push({ rpc: 'delete_announcement', body });
        return new Response('true', { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Rejects non-HTTPS announcement link
  const badUrlRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_announcement',
        title: 'Round 1 update',
        body: 'Participants can now check all open repositories across the camp.',
        category: 'round',
        link_url: 'http://insecure.example.com',
      }),
    }),
  );
  assert.equal(badUrlRes.status, 400);

  // Saves valid announcement
  const saveRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save_announcement',
        title: 'Round 1 Kickoff Notice',
        body: 'Round 1 problem statements are now open across all three domains.',
        category: 'important',
        link_url: 'https://unstop.com/o/test',
        link_label: 'Open Unstop',
        pinned: true,
        is_active: true,
      }),
    }),
  );
  assert.equal(saveRes.status, 200);
  const saveBody = await saveRes.json();
  assert.equal(saveBody.success, true);
  assert.equal(rpcCalls[0].rpc, 'upsert_announcement');
  assert.equal(rpcCalls[0].body.p_actor, 'admin-1');
  assert.equal(rpcCalls[0].body.p_pinned, true);
  assert.equal(rpcCalls[0].body.p_category, 'important');

  // Deletes announcement cleanly
  const deleteRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete_announcement',
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      }),
    }),
  );
  assert.equal(deleteRes.status, 200);
  assert.equal(rpcCalls[1].rpc, 'delete_announcement');
  assert.equal(rpcCalls[1].body.p_id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
});


test('CP & DSA Arena handles screenshot upload, problem CRUD, private reads, solution submission, and 3-criteria marking', async () => {
  const rpcCalls = [];
  let storageUploadCalled = false;
  let arenaReads = 0;

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      TESTING_STAGE: 'false',
    },
    fetchImpl: async (url, init = {}) => {
      if (url === 'https://proj.supabase.co/auth/v1/user') {
        const auth = init.headers?.Authorization || init.headers?.authorization || '';
        const uid = auth === 'Bearer jwt-mentor' ? 'mentor-1' : 'student-1';
        return new Response(
          JSON.stringify({ id: uid, identities: [{ provider: 'github', identity_data: { sub: '2002' } }] }),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/profiles?select=github_id,username')) {
        return new Response(JSON.stringify([{ github_id: 2002, username: 'coder' }]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.startsWith('https://proj.supabase.co/storage/v1/object/cp-dsa-screenshots/')) {
        storageUploadCalled = true;
        return new Response(JSON.stringify({ Key: 'ok' }), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/get_cp_arena')) {
        arenaReads += 1;
        const auth = init.headers?.Authorization || '';
        return new Response(
          JSON.stringify({
            problems: [],
            my_submissions: auth === 'Bearer jwt-student' ? [{ id: 'sub-own' }] : [],
            standings: [],
            is_cp_mentor: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/get_cp_mentor_queue')) {
        return new Response(
          JSON.stringify({ problems: [], submissions: [], standings: [] }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/upsert_cp_problem')) {
        const body = JSON.parse(String(init.body || '{}'));
        rpcCalls.push({ rpc: 'upsert_cp_problem', body });
        return new Response(
          JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', problem_code: body.p_problem_code }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/submit_cp_solution')) {
        const body = JSON.parse(String(init.body || '{}'));
        rpcCalls.push({ rpc: 'submit_cp_solution', body });
        return new Response(
          JSON.stringify({ id: '22222222-2222-4222-8222-222222222222', status: 'submitted' }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/grade_cp_submission')) {
        const body = JSON.parse(String(init.body || '{}'));
        rpcCalls.push({ rpc: 'grade_cp_submission', body });
        return new Response(
          JSON.stringify({
            id: body.p_submission_id,
            total_score:
              (body.p_correctness_score ?? 0) +
              body.p_time_score +
              body.p_space_score +
              body.p_structure_score,
            status: body.p_status,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/delete_cp_problem')) {
        const body = JSON.parse(String(init.body || '{}'));
        rpcCalls.push({ rpc: 'delete_cp_problem', body });
        return new Response('true', { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // 1. Authenticated get_cp_arena bypasses public cache so my_submissions never leak across callers
  const anonArenaRes = await handler(
    new Request('https://camp.example/api/camp/read/get_cp_arena?args=%7B%7D'),
  );
  assert.equal(anonArenaRes.status, 200);
  const anonArena = await anonArenaRes.json();
  assert.deepEqual(anonArena.my_submissions, []);

  const authArenaRes = await handler(
    new Request('https://camp.example/api/camp/read/get_cp_arena?args=%7B%7D', {
      headers: { Authorization: 'Bearer jwt-student' },
    }),
  );
  assert.equal(authArenaRes.status, 200);
  const authArena = await authArenaRes.json();
  assert.equal(authArena.my_submissions.length, 1);
  assert.equal(arenaReads, 2);

  // Mentor queue requires Bearer token and returns 200 when authenticated
  const unauthQueueRes = await handler(
    new Request('https://camp.example/api/camp/read/get_cp_mentor_queue?args=%7B%7D'),
  );
  assert.equal(unauthQueueRes.status, 401);
  const authQueueRes = await handler(
    new Request('https://camp.example/api/camp/read/get_cp_mentor_queue?args=%7B%7D', {
      headers: { Authorization: 'Bearer jwt-mentor' },
    }),
  );
  assert.equal(authQueueRes.status, 200);

  // 2. Rejects non-image upload and accepts real PNG magic-byte upload
  const badUploadRes = await handler(
    new Request('https://camp.example/api/camp/upload-cp-screenshot', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content_base64: Buffer.from('not-a-real-image-bytes').toString('base64'),
        filename: 'fake.png',
      }),
    }),
  );
  assert.equal(badUploadRes.status, 400);

  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const goodUploadRes = await handler(
    new Request('https://camp.example/api/camp/upload-cp-screenshot', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content_base64: `data:image/png;base64,${pngBytes.toString('base64')}`,
        filename: 'proof.png',
      }),
    }),
  );
  assert.equal(goodUploadRes.status, 200);
  const uploaded = await goodUploadRes.json();
  assert.equal(storageUploadCalled, true);
  assert.match(uploaded.url, /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/public\/cp-dsa-screenshots\/student-1\//);

  // 3. Rejects arbitrary third-party screenshot URL on submit
  const badShotSubmitRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'submit_cp_solution',
        problem_id: '11111111-1111-4111-8111-111111111111',
        language: 'cpp',
        source_code: 'int main(){return 0;}',
        screenshot_urls: ['https://evil.example.com/pic.png'],
      }),
    }),
  );
  assert.equal(badShotSubmitRes.status, 400);

  // 4. Accepts uploaded Supabase screenshot + Drive URL
  const goodSubmitRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'submit_cp_solution',
        problem_id: '11111111-1111-4111-8111-111111111111',
        language: 'python',
        source_code: 'print(42)',
        program_output: '42',
        claimed_time_complexity: 'O(1)',
        claimed_space_complexity: 'O(1)',
        screenshot_urls: [
          uploaded.url,
          'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view',
        ],
      }),
    }),
  );
  assert.equal(goodSubmitRes.status, 200);
  assert.equal(rpcCalls[0].rpc, 'submit_cp_solution');
  assert.equal(rpcCalls[0].body.p_screenshot_urls.length, 2);

  // 5. Rejects out-of-range criterion score (11) and persists valid 3-criteria evaluation
  const badGradeRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'grade_cp_submission',
        submission_id: '22222222-2222-4222-8222-222222222222',
        time_complexity_score: 11,
        space_complexity_score: 8,
        structure_score: 9,
      }),
    }),
  );
  assert.equal(badGradeRes.status, 400);

  const goodGradeRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'grade_cp_submission',
        submission_id: '22222222-2222-4222-8222-222222222222',
        time_complexity_score: 10,
        space_complexity_score: 8,
        structure_score: 9,
        mentor_feedback: 'Optimal sliding window and well-factored code.',
        status: 'evaluated',
      }),
    }),
  );
  assert.equal(goodGradeRes.status, 200);
  const gradeData = await goodGradeRes.json();
  assert.equal(gradeData.submission.total_score, 27);
  assert.equal(rpcCalls[1].rpc, 'grade_cp_submission');
  assert.equal(rpcCalls[1].body.p_actor, 'mentor-1');

  // 6. Problem upsert & delete pass expected RPC args
  const upsertRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_cp_problem',
        week_number: 2,
        problem_code: 'W2-B',
        title: 'Tree Diameter DP',
        difficulty: 'medium',
        statement: 'Given a tree of n vertices, compute its diameter in linear time.',
      }),
    }),
  );
  assert.equal(upsertRes.status, 200);
  assert.equal(rpcCalls[2].rpc, 'upsert_cp_problem');
  assert.equal(rpcCalls[2].body.p_problem_code, 'W2-B');

  const delRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete_cp_problem',
        id: '11111111-1111-4111-8111-111111111111',
      }),
    }),
  );
  assert.equal(delRes.status, 200);
  assert.equal(rpcCalls[3].rpc, 'delete_cp_problem');
});

test('CP & DSA online judge runs OnlineCompiler tests safely, recovers pending jobs on Render wakeup, and supports sample runs and bulk finalize', async () => {
  const cfg = parseCpJudgeConfig({ CP_JUDGE_API_KEY: 'oc-key-123' });
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.provider, 'onlinecompiler');
  assert.equal(onlineCompilerIdForLanguage('python'), 'python-3.14');
  assert.equal(onlineCompilerIdForLanguage('cpp'), 'g++-15-cpp20');
  assert.equal(onlineCompilerIdForLanguage('typescript'), 'typescript-deno');

  // Verify hidden test input/expected_output is never leaked in compile or WA message
  let ocCalls = 0;
  const sanitizedResult = await executeCodeAgainstTests({
    judgeConfig: cfg,
    language: 'python',
    sourceCode: 'print(int(input()) * 2)',
    testCases: [
      { ordinal: 1, stdin: '21', expected_output: '42', is_hidden: false },
      { ordinal: 2, stdin: 'SECRET_HIDDEN_INPUT_99', expected_output: 'SECRET_EXPECTED_198', is_hidden: true },
    ],
    sampleOnly: false,
    fetchImpl: async (url, init = {}) => {
      ocCalls += 1;
      assert.equal(String(url), 'https://api.onlinecompiler.io/api/run-tests/');
      const parsed = JSON.parse(String(init.body || '{}'));
      assert.equal(parsed.tests[0].hidden, false);
      assert.equal(parsed.tests[1].hidden, true);
      if (ocCalls === 1) {
        return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '0' } });
      }
      return new Response(
        JSON.stringify({
          verdict: 'wrong_answer',
          passed: 1,
          total: 2,
          tests: [
            { verdict: 'accepted', output: '42', time: '0.015', memory: '2400' },
            { verdict: 'wrong_answer', output: '999', time: '0.018', memory: '2500' },
          ],
        }),
        { status: 200 },
      );
    },
  });
  assert.equal(ocCalls, 2);
  assert.equal(sanitizedResult.verdict, 'wrong_answer');
  assert.equal(sanitizedResult.passed_tests, 1);
  assert.equal(sanitizedResult.total_tests, 2);
  assert.equal(sanitizedResult.correctness_score, 5);
  assert.equal(sanitizedResult.sample_results.length, 1);
  assert.equal(sanitizedResult.message.includes('SECRET_HIDDEN_INPUT_99'), false);
  assert.equal(sanitizedResult.message.includes('SECRET_EXPECTED_198'), false);

  // Verify end-to-end handler: cached test cases, cp-run-samples, Render sleep wakeup recovery, and bulk finalize
  const problemId = '11111111-1111-4111-8111-111111111111';
  const submissionId = '22222222-2222-4222-8222-222222222222';
  let testCaseReads = 0;
  let pendingJobs = [
    {
      submission_id: submissionId,
      problem_id: problemId,
      user_id: 'student-1',
      language: 'cpp',
      source_code: '#include <iostream>\nint main(){return 0;}',
      submission_revision: 3,
    },
  ];
  const savedJudgeResults = [];
  const bulkCalls = [];
  const requeueCalls = [];

  const waitUntilPromises = [];
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      CP_JUDGE_API_KEY: 'oc-key-123',
      CP_JUDGE_MIN_GAP_MS: '0',
      TESTING_STAGE: 'false',
    },
    fetchImpl: async (input, init = {}) => {
      const url = String(input);
      if (url === 'https://proj.supabase.co/auth/v1/user') {
        const auth = init.headers?.Authorization || init.headers?.authorization || '';
        return new Response(
          JSON.stringify({
            id: auth === 'Bearer jwt-mentor' ? 'mentor-1' : 'student-1',
            identities: [{ provider: 'github', identity_data: { sub: '2002' } }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/profiles?select=github_id,username')) {
        return new Response(JSON.stringify([{ github_id: 2002, username: 'coder' }]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.includes('/rest/v1/cp_problem_test_cases?')) {
        testCaseReads += 1;
        return new Response(
          JSON.stringify([
            { id: 'tc-1', ordinal: 1, stdin: '2', expected_output: '4', is_hidden: false, time_limit_ms: 2000, memory_limit_mb: 256 },
            { id: 'tc-2', ordinal: 2, stdin: '9', expected_output: '18', is_hidden: true, time_limit_ms: 2000, memory_limit_mb: 256 },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/claim_pending_cp_judge_jobs')) {
        const claimed = pendingJobs;
        pendingJobs = [];
        return new Response(JSON.stringify(claimed), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/save_cp_judge_result')) {
        const body = JSON.parse(String(init.body || '{}'));
        savedJudgeResults.push(body);
        return new Response(JSON.stringify({ id: body.p_submission_id, judge_verdict: body.p_verdict }), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/get_cp_arena')) {
        return new Response(
          JSON.stringify({ problems: [], my_submissions: [], standings: [], is_cp_mentor: false }),
          { status: 200 },
        );
      }
      if (url.endsWith('/rest/v1/rpc/requeue_cp_judge_submission')) {
        const body = JSON.parse(String(init.body || '{}'));
        requeueCalls.push(body);
        return new Response(JSON.stringify({ id: body.p_submission_id, judge_verdict: 'pending' }), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/bulk_finalize_failed_cp_submissions')) {
        const body = JSON.parse(String(init.body || '{}'));
        bulkCalls.push(body);
        return new Response(JSON.stringify({ finalized_count: 3 }), { status: 200 });
      }
      if (url === 'https://api.onlinecompiler.io/api/run-tests/') {
        const parsed = JSON.parse(String(init.body || '{}'));
        const len = parsed.tests.length;
        return new Response(
          JSON.stringify({
            verdict: 'accepted',
            passed: len,
            total: len,
            tests: parsed.tests.map((_, idx) => ({
              verdict: 'accepted',
              output: idx === 0 ? '4' : '18',
              time: '0.012',
              memory: '1024',
            })),
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // 1. Sample run endpoint requires auth, runs only visible samples, and caches problem test cases
  const sampleRes = await handler(
    new Request('https://camp.example/api/camp/cp-run-samples', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problem_id: problemId,
        language: 'python',
        source_code: 'print(int(input())*2)',
      }),
    }),
  );
  assert.equal(sampleRes.status, 200);
  const sampleBody = await sampleRes.json();
  assert.equal(sampleBody.total_tests, 1);
  assert.equal(sampleBody.verdict, 'accepted');
  assert.equal(testCaseReads, 1);

  // Per-user cooldown rejects immediate second sample click
  const tooFastRes = await handler(
    new Request('https://camp.example/api/camp/cp-run-samples', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problem_id: problemId,
        language: 'python',
        source_code: 'print(int(input())*2)',
      }),
    }),
  );
  assert.equal(tooFastRes.status, 429);

  // 2. Wakeup recovery: get_cp_arena after Render sleep claims pending job and grades it using cached test cases
  const wakeRes = await handler(
    new Request('https://camp.example/api/camp/read/get_cp_arena?args=%7B%7D'),
    {},
    { waitUntil: (p) => waitUntilPromises.push(p) },
  );
  assert.equal(wakeRes.status, 200);
  const wakeBody = await wakeRes.json();
  assert.equal(wakeBody.judge_enabled, true);
  assert.equal(wakeBody.judge_provider, 'onlinecompiler');
  await Promise.all(waitUntilPromises);

  assert.equal(savedJudgeResults.length, 1);
  assert.equal(savedJudgeResults[0].p_verdict, 'accepted');
  assert.equal(savedJudgeResults[0].p_passed_tests, 2);
  assert.equal(savedJudgeResults[0].p_total_tests, 2);
  assert.equal(savedJudgeResults[0].p_correctness_score, 10);
  assert.equal(testCaseReads, 1);

  // 3. Requeue & bulk finalize write actions map cleanly
  const requeueRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'requeue_cp_judge', submission_id: submissionId }),
    }),
  );
  assert.equal(requeueRes.status, 200);
  assert.equal(requeueCalls[0].p_submission_id, submissionId);

  const bulkRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'bulk_finalize_failed_cp', week_number: 1, problem_id: problemId }),
    }),
  );
  assert.equal(bulkRes.status, 200);
  const bulkBody = await bulkRes.json();
  assert.equal(bulkBody.finalized_count, 3);
  assert.equal(bulkCalls[0].p_week, 1);
  assert.equal(bulkCalls[0].p_problem_id, problemId);
});

test('CP & DSA multi-key pool auto-swaps on quota exhaustion, rate limits, and repeated failures without leaking keys', async () => {
  const keys = parseApiKeyList('k1, k2\nk2; k3');
  assert.deepEqual(keys, ['k1', 'k2', 'k3']);

  const cfg = parseCpJudgeConfig({
    CP_JUDGE_API_KEY: 'key-alpha',
    CP_JUDGE_API_KEYS: 'key-alpha, key-beta, key-gamma',
    CP_JUDGE_KEY_FAILURE_THRESHOLD: '3',
  });
  assert.deepEqual(cfg.apiKeys, ['key-alpha', 'key-beta', 'key-gamma']);

  let nowMs = 1_000_000;
  const pool = createJudgeKeyPool(cfg.apiKeys, {
    failureThreshold: 3,
    failureCooldownMs: 60_000,
    rateLimitCooldownMs: 10_000,
    quotaCooldownMs: 3_600_000,
    now: () => nowMs,
  });

  // 1. Key 1 consecutive failures -> circuit-breaks into error_cooldown at threshold=3 -> skips Key 1 cleanly
  pool.markFailure(0, { status: 503, errorText: 'Transient error 1' });
  pool.markFailure(0, { status: 503, errorText: 'Transient error 2' });
  pool.markFailure(0, { status: 503, errorText: 'Transient error 3' });
  assert.equal(pool.status().activeKeySlot, 2);
  assert.equal(pool.status().keys[0].state, 'error_cooldown');
  assert.equal(pool.status().keys[0].failures, 3);

  // Key 2 handles requests without touching Key 1; if Key 2 hits monthly quota full, swaps immediately to Key 3
  const quotaCalls = [];
  const afterQuota = await executeCodeAgainstTests({
    judgeConfig: cfg,
    keyPool: pool,
    language: 'python',
    sourceCode: 'print(42)',
    testCases: [{ ordinal: 1, stdin: '', expected_output: '42', is_hidden: false }],
    fetchImpl: async (_url, init) => {
      const auth = init.headers.Authorization;
      quotaCalls.push(auth);
      if (auth === 'key-beta') {
        return new Response('{"error":"Monthly quota limit exceeded"}', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          verdict: 'accepted',
          passed: 1,
          total: 1,
          tests: [{ verdict: 'accepted', output: '42', time: '0.01', memory: '1024' }],
        }),
        { status: 200 },
      );
    },
  });
  assert.equal(afterQuota.verdict, 'accepted');
  assert.deepEqual(quotaCalls, ['key-beta', 'key-gamma']);
  assert.equal(pool.status().activeKeySlot, 3);
  assert.equal(pool.status().keys[1].state, 'quota_exhausted');

  // Verify Key 1 cooldown expires cleanly after 60s
  nowMs += 61_000;
  assert.equal(pool.status().keys[0].state, 'healthy');
  assert.equal(pool.status().keys[1].state, 'quota_exhausted');

  // Verify OnlineCompiler's real 404 "Invalid or inactive API key" auto-swaps to backup key too
  const pool404 = createJudgeKeyPool(['dead-key-1', 'live-key-2']);
  const res404 = await executeCodeAgainstTests({
    judgeConfig: { ...cfg, apiKeys: ['dead-key-1', 'live-key-2'] },
    keyPool: pool404,
    language: 'python',
    sourceCode: 'print(42)',
    testCases: [{ ordinal: 1, stdin: '', expected_output: '42', is_hidden: false }],
    fetchImpl: async (_url, init) => {
      if (init.headers.Authorization === 'dead-key-1') {
        return new Response('{"error":"Invalid or inactive API key"}', { status: 404 });
      }
      return new Response(
        JSON.stringify({
          verdict: 'accepted',
          passed: 1,
          total: 1,
          tests: [{ verdict: 'accepted', output: '42', time: '0.01', memory: '1024' }],
        }),
        { status: 200 },
      );
    },
  });
  assert.equal(res404.verdict, 'accepted');
  assert.equal(pool404.status().activeKeySlot, 2);
  assert.equal(pool404.status().keys[0].state, 'quota_exhausted');

  // Verify /api/health reports pool status without ever exposing raw secret keys
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      CP_JUDGE_API_KEYS: 'secret-key-one,secret-key-two,secret-key-three',
      CAMP_STAGE: 'hosted',
    },
  });
  const healthRes = await handler(new Request('https://camp.example/api/health'));
  const healthText = await healthRes.text();
  const health = JSON.parse(healthText);
  assert.equal(health.judge.keyPool.keyCount, 3);
  assert.equal(health.judge.keyPool.activeKeySlot, 1);
  assert.equal(healthText.includes('secret-key-'), false);
});

test('import-cp-problem enforces mentor/admin auth, parses LeetCode by number, parses Codeforces HTML 200, and falls back gracefully on Cloudflare 403', async () => {
  let activeRole = 'student';
  let cfHtmlStatus = 200;

  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      TESTING_STAGE: 'false',
    },
    fetchImpl: async (input) => {
      const url = String(input);
      if (url === 'https://proj.supabase.co/auth/v1/user') {
        return new Response(
          JSON.stringify({
            id: activeRole === 'mentor' ? 'mentor-cp-1' : 'student-1',
            identities: [{ provider: 'github', identity_data: { sub: '2002' } }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/rest/v1/profiles?select=github_id,username')) {
        return new Response(JSON.stringify([{ github_id: 2002, username: 'coder' }]), { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.includes('/rest/v1/user_roles?')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/rest/v1/domain_mentors?')) {
        return new Response(
          JSON.stringify(activeRole === 'mentor' ? [{ domain_id: 'cp-dsa' }] : []),
          { status: 200 },
        );
      }
      if (url === 'https://leetcode.com/graphql') {
        return new Response(
          JSON.stringify({
            data: {
              questionList: {
                data: [{ questionFrontendId: '1', titleSlug: 'two-sum' }],
              },
              question: {
                questionFrontendId: '1',
                title: 'Two Sum',
                titleSlug: 'two-sum',
                difficulty: 'Easy',
                isPaidOnly: false,
                content:
                  '<p>Given integers <code>nums</code> and <code>target</code>, return indices.</p><p><strong>Example 1:</strong></p><pre><strong>Input:</strong> nums = [2,7,11,15], target = 9\n<strong>Output:</strong> [0,1]\n</pre><p><strong>Constraints:</strong></p><ul><li><code>2 &lt;= nums.length &lt;= 10<sup>4</sup></code></li></ul>',
                sampleTestCase: '[2,7,11,15]\n9',
                topicTags: [{ name: 'Array' }, { name: 'Hash Table' }],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url === 'https://codeforces.com/api/problemset.problems') {
        return new Response(
          JSON.stringify({
            status: 'OK',
            result: {
              problems: [
                { contestId: 4, index: 'A', name: 'Watermelon', rating: 800, tags: ['brute force', 'math'] },
                { contestId: 1999, index: 'A', name: 'A+B Again?', rating: 800, tags: ['implementation', 'math'] },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith('https://codeforces.com/problemset/problem/')) {
        if (cfHtmlStatus === 403) {
          return new Response('<html><title>Just a moment...</title></html>', {
            status: 403,
            headers: { 'cf-mitigated': 'challenge' },
          });
        }
        return new Response(
          `<div class="problem-statement">
            <div class="header"><div class="title">A. Watermelon</div><div class="time-limit"><div class="property-title">time limit per test</div>1 second</div><div class="memory-limit"><div class="property-title">memory limit per test</div>64 megabytes</div></div>
            <div><p>Divide weight <code>w</code> into two positive even parts.</p></div>
            <div class="input-specification"><div class="section-title">Input</div><p>Single integer w.</p></div>
            <div class="output-specification"><div class="section-title">Output</div><p>Print YES or NO.</p></div>
            <div class="sample-tests"><div class="sample-test"><div class="input"><div class="title">Input</div><pre>8</pre></div><div class="output"><div class="title">Output</div><pre>YES</pre></div></div></div>
          </div>`,
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });

  // Non-mentor participant rejected with 403
  const forbiddenRes = await handler(
    new Request('https://camp.example/api/camp/import-cp-problem', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'auto', ref: '1' }),
    }),
  );
  assert.equal(forbiddenRes.status, 403);

  activeRole = 'mentor';

  // LeetCode #1 full statement extraction
  const lcRes = await handler(
    new Request('https://camp.example/api/camp/import-cp-problem', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'auto', ref: '1' }),
    }),
  );
  assert.equal(lcRes.status, 200);
  const lcBody = await lcRes.json();
  assert.equal(lcBody.platform, 'leetcode');
  assert.equal(lcBody.problem_code, 'LC-1');
  assert.equal(lcBody.title, 'Two Sum');
  assert.equal(lcBody.difficulty, 'easy');
  assert.equal(lcBody.sample_input, 'nums = [2,7,11,15], target = 9');
  assert.equal(lcBody.sample_output, '[0,1]');
  assert.equal(lcBody.partial, false);
  assert.match(lcBody.constraints_text, /2 <= nums\.length <= 10\^4/);

  // Codeforces 4A full HTML parse when 200 OK
  cfHtmlStatus = 200;
  const cfOkRes = await handler(
    new Request('https://camp.example/api/camp/import-cp-problem', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'auto', ref: '4A' }),
    }),
  );
  assert.equal(cfOkRes.status, 200);
  const cfOk = await cfOkRes.json();
  assert.equal(cfOk.problem_code, 'CF-4A');
  assert.equal(cfOk.title, 'Watermelon');
  assert.equal(cfOk.input_format, 'Single integer w.');
  assert.equal(cfOk.sample_input, '8');
  assert.equal(cfOk.sample_output, 'YES');
  assert.equal(cfOk.partial, false);

  // Codeforces 1999A graceful partial fallback on Cloudflare 403 challenge
  cfHtmlStatus = 403;
  const cfBlockedRes = await handler(
    new Request('https://camp.example/api/camp/import-cp-problem', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'codeforces', ref: '1999A' }),
    }),
  );
  assert.equal(cfBlockedRes.status, 200);
  const cfBlocked = await cfBlockedRes.json();
  assert.equal(cfBlocked.problem_code, 'CF-1999A');
  assert.equal(cfBlocked.title, 'A+B Again?');
  assert.equal(cfBlocked.partial, true);
  assert.match(cfBlocked.warning, /Cloudflare/);
});

test('CP & DSA weekly Editorial and Resources uploads valid PDFs and enforces mentor auth on writes', async () => {
  const storageUploads = [];
  const editorialRpcs = [];
  let actorRole = 'participant';
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: 'user-cp-1',
          identities: [{ provider: 'github', identity_data: { sub: '2003' } }],
        }),
        { status: 200 },
      );
    }
    if (url.includes('/rest/v1/profiles?select=github_id,username')) {
      return new Response(JSON.stringify([{ github_id: 2003, username: 'cp-mentor' }]), {
        status: 200,
      });
    }
    if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
      return new Response('null', { status: 200 });
    }
    if (url.includes('/rest/v1/user_roles?')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.includes('/rest/v1/domain_mentors?')) {
      return new Response(
        JSON.stringify(actorRole === 'mentor' ? [{ domain_id: 'cp-dsa' }] : []),
        { status: 200 },
      );
    }
    if (url.includes('/storage/v1/object/cp-editorial-docs/')) {
      storageUploads.push({ url, method: init.method, contentType: init.headers['Content-Type'] });
      return new Response(JSON.stringify({ Key: url }), { status: 200 });
    }
    if (url.endsWith('/rest/v1/rpc/upsert_cp_editorial_resource')) {
      const body = JSON.parse(init.body);
      editorialRpcs.push({ rpc: 'upsert_cp_editorial_resource', body });
      return new Response(JSON.stringify({ id: '22222222-2222-4222-8222-222222222222', ...body }), {
        status: 200,
      });
    }
    if (url.endsWith('/rest/v1/rpc/delete_cp_editorial_resource')) {
      const body = JSON.parse(init.body);
      editorialRpcs.push({ rpc: 'delete_cp_editorial_resource', body });
      return new Response(JSON.stringify({ deleted: true, id: body.p_id }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: `Unexpected ${url}` }), { status: 500 });
  };
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      TESTING_STAGE: 'false',
    },
    fetchImpl,
  });

  const unauthRes = await handler(
    new Request('https://camp.example/api/camp/upload-cp-editorial', {
      method: 'POST',
      body: JSON.stringify({ content_base64: '', filename: 'week1.pdf' }),
    }),
  );
  assert.equal(unauthRes.status, 401);

  const participantRes = await handler(
    new Request('https://camp.example/api/camp/upload-cp-editorial', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-part', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content_base64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
        filename: 'week1.pdf',
      }),
    }),
  );
  assert.equal(participantRes.status, 403);

  actorRole = 'mentor';
  const badBytesRes = await handler(
    new Request('https://camp.example/api/camp/upload-cp-editorial', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content_base64: Buffer.from('not a pdf file').toString('base64'),
        filename: 'fake.pdf',
      }),
    }),
  );
  assert.equal(badBytesRes.status, 400);

  const okUploadRes = await handler(
    new Request('https://camp.example/api/camp/upload-cp-editorial', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content_base64: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF').toString('base64'),
        filename: 'Week 1 Solutions.pdf',
      }),
    }),
  );
  assert.equal(okUploadRes.status, 200);
  const uploaded = await okUploadRes.json();
  assert.match(uploaded.url, /\/storage\/v1\/object\/public\/cp-editorial-docs\/user-cp-1\//);
  assert.equal(uploaded.file_name, 'Week-1-Solutions.pdf');
  assert.equal(storageUploads[0].contentType, 'application/pdf');

  const upsertRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_cp_editorial_resource',
        week_number: 1,
        title: 'Week 1 Official Editorial PDF',
        resource_kind: 'pdf',
        resource_url: uploaded.url,
        file_name: uploaded.file_name,
        description: 'Detailed proofs for all Week 1 problems.',
      }),
    }),
  );
  assert.equal(upsertRes.status, 200);
  assert.equal(editorialRpcs[0].rpc, 'upsert_cp_editorial_resource');
  assert.equal(editorialRpcs[0].body.p_week_number, 1);

  const delRes = await handler(
    new Request('https://camp.example/api/camp/write', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-mentor', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete_cp_editorial_resource',
        id: '22222222-2222-4222-8222-222222222222',
      }),
    }),
  );
  assert.equal(delRes.status, 200);
  assert.equal(editorialRpcs[1].rpc, 'delete_cp_editorial_resource');
});

test('list_challenges filters mentor challenge repos, excludes PRs from GitHub issues, and supports search', async () => {
  let issueFetchCount = 0;
  const handler = createCampHandler({
    env: {
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      TESTING_STAGE: 'false',
    },
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith('/rest/v1/rpc/check_api_rate_limit')) {
        return new Response('null', { status: 200 });
      }
      if (url.endsWith('/rest/v1/rpc/list_projects')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'medbrief-1',
                title: 'MedBrief',
                domain_id: 'ai-ml',
                source_type: 'mentor_personal',
                status: 'approved',
                repo_owner: 'Jayant-Chaudhary',
                repo_name: 'medBrief',
                repo_url: 'https://github.com/Jayant-Chaudhary/medBrief',
                tech_stack: ['React', 'Express'],
                help_needed: 'Solve #5 or #6',
                open_issues_count: null,
                created_at: '2026-12-20T00:00:00Z',
              },
              {
                id: 'slot-1',
                title: 'AI Slot 1',
                domain_id: 'ai-ml',
                source_type: 'org_slot',
                status: 'approved',
                repo_owner: 'open-source-code-camp',
                repo_name: 'ai-ml-slot-1',
                repo_url: 'https://github.com/open-source-code-camp/ai-ml-slot-1',
                tech_stack: ['Python'],
                help_needed: '',
                open_issues_count: 1,
                created_at: '2026-12-21T00:00:00Z',
              },
            ],
            total: 2,
            page: 1,
            page_size: 50,
            all_projects: 2,
            technologies: ['Express', 'Python', 'React'],
          }),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/repos/Jayant-Chaudhary/medBrief/issues?state=open&per_page=25') {
        issueFetchCount += 1;
        return new Response(
          JSON.stringify([
            {
              number: 5,
              title: '[Bug] Assistant loses track',
              html_url: 'https://github.com/Jayant-Chaudhary/medBrief/issues/5',
              body: '### Summary\nKeeps workflow state cleanly across retries.',
              comments: 2,
              user: { login: 'Jayant-Chaudhary' },
              labels: [{ name: 'bug' }, { name: 'hacksagon' }],
              created_at: '2026-12-22T00:00:00Z',
              updated_at: '2026-12-23T00:00:00Z',
            },
            {
              number: 99,
              title: 'Some open PR returned by GitHub issues API',
              pull_request: { url: 'https://api.github.com/repos/Jayant-Chaudhary/medBrief/pulls/99' },
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: `Unexpected ${url}` }), { status: 500 });
    },
  });

  const allRes = await handler(
    new Request('https://camp.example/api/camp/read/list_challenges?args=%7B%7D'),
  );
  assert.equal(allRes.status, 200);
  const allBody = await allRes.json();
  assert.equal(allBody.items.length, 1);
  assert.equal(allBody.items[0].project.title, 'MedBrief');
  assert.equal(allBody.items[0].project.open_issues_count, 1);
  assert.equal(allBody.items[0].open_issues.length, 1);
  assert.equal(allBody.items[0].open_issues[0].number, 5);
  assert.equal(allBody.items[0].open_issues[0].comments, 2);
  assert.match(allBody.items[0].open_issues[0].body_preview, /workflow state/);
  assert.equal(allBody.total_issues, 1);

  const searchRes = await handler(
    new Request(
      `https://camp.example/api/camp/read/list_challenges?args=${encodeURIComponent(
        JSON.stringify({ p_search: 'hacksagon' }),
      )}`,
    ),
  );
  assert.equal(searchRes.status, 200);
  const searchBody = await searchRes.json();
  assert.equal(searchBody.items.length, 1);
  assert.equal(searchBody.items[0].open_issues[0].number, 5);
  assert.equal(issueFetchCount, 1);
});
