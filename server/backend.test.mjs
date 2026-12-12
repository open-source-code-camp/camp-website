import test from 'node:test';
import assert from 'node:assert/strict';
import { createCache } from './cache.mjs';
import { filterLeaderboardCatalog, filterProjectCatalog } from './filter.mjs';
import { createCampHandler } from './handler.mjs';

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
        domain_id: 'game-dev',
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
          { id: 'web-dev', name: 'Web Development', biome: 'Builder', description: 'Web', capacity: 12 },
          { id: 'game-dev', name: 'Game Development', biome: 'Arcade', description: 'Game', capacity: 12 },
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
      return new Response(JSON.stringify([{ id: 'web-dev' }, { id: 'game-dev' }, { id: 'ai-ml' }]), {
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

