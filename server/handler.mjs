import { contributionFromPull } from '../scripts/sync-lib.mjs';
import { createCache } from './cache.mjs';
import { clampPage, clampPageSize, filterLeaderboardCatalog, filterProjectCatalog } from './filter.mjs';
import {
  getPullRequest,
  hasSlotAllocationLabel,
  listSlotPullRequests,
  parseProposalFromPull,
  searchUserPullRequests,
  verifyWebhookSignature,
} from './github-org.mjs';
import {
  createServiceClient,
  finalizeSlotBooking,
  handleCampWrite,
  WriteHttpError,
} from './write.mjs';

const PUBLIC_RPCS = new Set([
  'get_home_summary',
  'list_projects',
  'get_project_details',
  'get_leaderboard',
  'get_contributor',
]);
const PRIVATE_RPCS = new Set([
  'get_my_dashboard',
  'list_review_proposals',
  'get_admin_overview',
]);
const CATALOG_MAX_ITEMS = 500;
const MAX_BODY_BYTES = 24_576;
const MAX_WEBHOOK_BYTES = 262_144;

class BackendError extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function hashToken(token) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseSupabaseConfig(env = {}) {
  const url = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = String(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const githubReadToken = String(env.GITHUB_READ_TOKEN || '').trim();
  const githubOrg = String(env.GITHUB_ORG || 'open-source-code-camp').trim();
  const githubOrgToken = String(env.GITHUB_ORG_TOKEN || '').trim();
  const githubWebhookSecret = String(env.GITHUB_WEBHOOK_SECRET || '').trim();
  const rawOrigins = env.FRONTEND_URLS !== undefined
    ? String(env.FRONTEND_URLS)
    : 'http://localhost:5173,http://127.0.0.1:5173';
  const frontendUrls = rawOrigins
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return {
    url,
    anonKey,
    serviceRoleKey,
    githubReadToken,
    githubOrg,
    githubOrgToken,
    githubWebhookSecret,
    frontendUrls,
  };
}

function parseArgsFromRequest(url, bodyArgs) {
  if (bodyArgs && typeof bodyArgs === 'object' && !Array.isArray(bodyArgs)) {
    return bodyArgs;
  }
  const rawArgs = url.searchParams.get('args');
  if (rawArgs) {
    if (rawArgs.length > 4096) throw new BackendError(400, 'Query arguments are too large.');
    try {
      const parsed = JSON.parse(rawArgs);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid args');
      }
      return parsed;
    } catch {
      throw new BackendError(400, 'Invalid JSON query arguments.');
    }
  }
  const fallback = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (key === 'fresh' || key === 'args') continue;
    fallback[key] = value;
  }
  return fallback;
}

function normalizeProjectArgs(args) {
  return {
    p_domain: typeof args.p_domain === 'string' && args.p_domain ? args.p_domain : null,
    p_search: typeof args.p_search === 'string' ? args.p_search.slice(0, 200) : '',
    p_technology: typeof args.p_technology === 'string' && args.p_technology
      ? args.p_technology
      : null,
    p_page: clampPage(args.p_page),
    p_page_size: clampPageSize(args.p_page_size),
  };
}

function normalizeLeaderboardArgs(args) {
  return {
    p_domain: typeof args.p_domain === 'string' && args.p_domain ? args.p_domain : null,
    p_search: typeof args.p_search === 'string' ? args.p_search.slice(0, 100) : '',
    p_page: clampPage(args.p_page),
    p_page_size: clampPageSize(args.p_page_size),
  };
}

function isUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function createCampHandler({
  env: defaultEnv = {},
  fetchImpl = globalThis.fetch,
  cache = createCache({ maxEntries: 500 }),
  publicTtlMs = 30_000,
  publicStaleTtlMs = 120_000,
  catalogTtlMs = 60_000,
  catalogStaleTtlMs = 300_000,
  authBootstrapTtlMs = 15_000,
} = {}) {
  async function readUpstreamJson(response) {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { message: text };
    }
  }

  async function callRpc(config, name, args, accessToken, signal) {
    const response = await fetchImpl(`${config.url}/rest/v1/rpc/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: {
        'apikey': config.anonKey,
        'Authorization': `Bearer ${accessToken || config.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args ?? {}),
      signal: signal ?? AbortSignal.timeout(10_000),
    });
    const body = await readUpstreamJson(response);
    if (!response.ok) {
      const code = typeof body?.code === 'string' ? body.code : '';
      const status = code === '42501' || response.status === 401 || response.status === 403
        ? 403
        : response.status >= 500
        ? 502
        : response.status;
      throw new BackendError(
        status,
        typeof body?.message === 'string' ? body.message : 'Upstream database read failed.',
        code,
      );
    }
    return body;
  }

  async function fetchRest(config, path, accessToken, signal) {
    const response = await fetchImpl(`${config.url}/rest/v1/${path}`, {
      method: 'GET',
      headers: {
        'apikey': config.anonKey,
        'Authorization': `Bearer ${accessToken || config.anonKey}`,
      },
      signal: signal ?? AbortSignal.timeout(10_000),
    });
    const body = await readUpstreamJson(response);
    if (!response.ok) {
      throw new BackendError(
        response.status >= 500 ? 502 : response.status,
        typeof body?.message === 'string' ? body.message : 'Upstream table read failed.',
        typeof body?.code === 'string' ? body.code : '',
      );
    }
    return body;
  }

  async function fetchAuthUser(config, accessToken, signal) {
    const response = await fetchImpl(`${config.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        'apikey': config.anonKey,
        'Authorization': `Bearer ${accessToken}`,
      },
      signal: signal ?? AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new BackendError(401, 'Your session expired. Sign in with GitHub again.');
    }
    const user = await readUpstreamJson(response);
    if (!user?.id) {
      throw new BackendError(401, 'Your session expired. Sign in with GitHub again.');
    }
    return user;
  }

  async function loadPagedCatalog(loader) {
    const first = await loader(1, 50);
    const total = Number(first?.total) || 0;
    const items = Array.isArray(first?.items) ? [...first.items] : [];
    if (total > CATALOG_MAX_ITEMS) {
      return { complete: false };
    }
    const totalPages = Math.ceil(total / 50);
    for (let page = 2; page <= totalPages; page++) {
      const next = await loader(page, 50);
      if (Array.isArray(next?.items)) items.push(...next.items);
    }
    return {
      complete: true,
      items,
      total,
      all_projects: first?.all_projects ?? total,
      technologies: first?.technologies,
      stats: first?.stats,
      sync: first?.sync,
    };
  }

  async function timedCheck(fn) {
    const start = Date.now();
    try {
      const result = await fn();
      return { ...result, latencyMs: Date.now() - start };
    } catch (caught) {
      return {
        ok: false,
        status: 0,
        error: caught instanceof Error ? caught.message : 'Connection failed.',
        latencyMs: Date.now() - start,
      };
    }
  }

  async function handleDiagnostics(config, signal) {
    const [supabaseRest, supabaseRpc, supabaseAuth, supabaseServiceRole] = await Promise.all([
      timedCheck(async () => {
        const res = await fetchImpl(`${config.url}/rest/v1/domains?select=id&limit=10`, {
          method: 'GET',
          headers: { apikey: config.anonKey, Authorization: `Bearer ${config.anonKey}` },
          signal: signal ?? AbortSignal.timeout(8_000),
        });
        const body = await readUpstreamJson(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: typeof body?.message === 'string' ? body.message : 'REST check failed.',
          };
        }
        return {
          ok: true,
          status: res.status,
          domainsCount: Array.isArray(body) ? body.length : 0,
        };
      }),
      timedCheck(async () => {
        const res = await fetchImpl(`${config.url}/rest/v1/rpc/get_home_summary`, {
          method: 'POST',
          headers: {
            apikey: config.anonKey,
            Authorization: `Bearer ${config.anonKey}`,
            'Content-Type': 'application/json',
          },
          body: '{}',
          signal: signal ?? AbortSignal.timeout(8_000),
        });
        const body = await readUpstreamJson(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: typeof body?.message === 'string' ? body.message : 'RPC check failed.',
          };
        }
        return {
          ok: true,
          status: res.status,
          hasStats: Boolean(body?.stats),
        };
      }),
      timedCheck(async () => {
        const res = await fetchImpl(`${config.url}/auth/v1/settings`, {
          method: 'GET',
          headers: { apikey: config.anonKey },
          signal: signal ?? AbortSignal.timeout(8_000),
        });
        const body = await readUpstreamJson(res);
        if (!res.ok) {
          return {
            ok: false,
            status: res.status,
            error: typeof body?.message === 'string' ? body.message : 'Auth settings check failed.',
          };
        }
        return {
          ok: true,
          status: res.status,
          githubEnabled: Boolean(body?.external?.github),
        };
      }),
      config.serviceRoleKey
        ? timedCheck(async () => {
          const res = await fetchImpl(`${config.url}/rest/v1/camp_settings?select=id&limit=1`, {
            method: 'GET',
            headers: {
              apikey: config.serviceRoleKey,
              Authorization: `Bearer ${config.serviceRoleKey}`,
            },
            signal: signal ?? AbortSignal.timeout(8_000),
          });
          const body = await readUpstreamJson(res);
          if (!res.ok) {
            return {
              ok: false,
              status: res.status,
              configured: true,
              error: typeof body?.message === 'string'
                ? body.message
                : 'Service role check failed.',
            };
          }
          return { ok: true, configured: true, status: res.status };
        })
        : Promise.resolve({
          ok: false,
          configured: false,
          status: 0,
          error: 'SUPABASE_SERVICE_ROLE_KEY is not set on the Node backend.',
          latencyMs: 0,
        }),
    ]);

    const ok = supabaseRest.ok && supabaseRpc.ok && supabaseAuth.ok &&
      (!config.serviceRoleKey || supabaseServiceRole.ok);
    return {
      ok,
      checkedAt: new Date().toISOString(),
      backend: {
        ok: true,
        cache: cache.info(),
        config: {
          hasUrl: Boolean(config.url),
          hasAnonKey: Boolean(config.anonKey),
          hasServiceRoleKey: Boolean(config.serviceRoleKey),
          hasGithubReadToken: Boolean(config.githubReadToken),
        },
      },
      checks: {
        supabaseRest,
        supabaseRpc,
        supabaseAuth,
        supabaseServiceRole,
      },
    };
  }

  async function handleBootstrap(config, accessToken, force, waitUntil, signal) {
    const publicResult = await cache.getOrLoad(
      'bootstrap:public',
      async () => {
        const [domains, settingsRows] = await Promise.all([
          fetchRest(config, 'domains?select=id,name,biome,description,capacity&order=id', null, signal),
          fetchRest(config, 'camp_settings?select=*&limit=1', null, signal),
        ]);
        const settings = Array.isArray(settingsRows) ? settingsRows[0] ?? null : settingsRows;
        if (!settings || !Array.isArray(domains) || domains.length !== 3) {
          throw new BackendError(
            503,
            'Camp setup is incomplete. Apply all database migrations before opening registration.',
          );
        }
        return { domains, settings };
      },
      { ttlMs: catalogTtlMs, staleTtlMs: catalogStaleTtlMs, tags: ['public', 'bootstrap'], force, waitUntil },
    );

    if (!accessToken) {
      return {
        payload: {
          ...publicResult.value,
          profile: null,
          roles: [],
          mentors: [],
        },
        cacheHeader: publicResult.cache,
        isPrivate: false,
      };
    }

    const tokenKey = await hashToken(accessToken);
    const authResult = await cache.getOrLoad(
      `bootstrap:auth:${tokenKey}`,
      async () => {
        const user = await fetchAuthUser(config, accessToken, signal);
        const actor = encodeURIComponent(user.id);
        const [profiles, roles, mentors] = await Promise.all([
          fetchRest(config, `profiles?select=*&id=eq.${actor}&limit=1`, accessToken, signal),
          fetchRest(config, `user_roles?select=user_id,role&user_id=eq.${actor}`, accessToken, signal),
          fetchRest(
            config,
            `domain_mentors?select=user_id,domain_id&user_id=eq.${actor}`,
            accessToken,
            signal,
          ),
        ]);
        const profile = Array.isArray(profiles) ? profiles[0] ?? null : profiles;
        if (!profile) {
          throw new BackendError(
            403,
            'Your GitHub profile is not ready. Ask the camp administrator to check identity provisioning.',
          );
        }
        return {
          profile,
          roles: Array.isArray(roles) ? roles : [],
          mentors: Array.isArray(mentors) ? mentors : [],
        };
      },
      { ttlMs: authBootstrapTtlMs, staleTtlMs: 0, tags: ['auth'], force, waitUntil },
    );

    return {
      payload: {
        ...publicResult.value,
        ...authResult.value,
      },
      cacheHeader: `${publicResult.cache}+${authResult.cache}`,
      isPrivate: true,
    };
  }

  async function handlePublicRead(config, name, args, accessToken, force, waitUntil, signal) {
    if (name === 'get_home_summary') {
      const result = await cache.getOrLoad(
        'rpc:get_home_summary',
        () => callRpc(config, 'get_home_summary', {}, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'home'], force, waitUntil },
      );
      return { payload: result.value, cacheHeader: result.cache, isPrivate: false };
    }

    if (name === 'list_projects') {
      const normalized = normalizeProjectArgs(args);
      const catalogResult = await cache.getOrLoad(
        'catalog:projects',
        () =>
          loadPagedCatalog((page, pageSize) =>
            callRpc(
              config,
              'list_projects',
              { p_domain: null, p_search: '', p_technology: null, p_page: page, p_page_size: pageSize },
              null,
              signal,
            )
          ),
        { ttlMs: catalogTtlMs, staleTtlMs: catalogStaleTtlMs, tags: ['public', 'projects'], force, waitUntil },
      );

      if (catalogResult.value?.complete) {
        return {
          payload: filterProjectCatalog(catalogResult.value, normalized),
          cacheHeader: `${catalogResult.cache}-FILTER`,
          isPrivate: false,
        };
      }

      const queryKey = `rpc:list_projects:${JSON.stringify({
        ...normalized,
        p_search: normalized.p_search.toLowerCase(),
      })}`;
      const result = await cache.getOrLoad(
        queryKey,
        () => callRpc(config, 'list_projects', normalized, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'projects'], force, waitUntil },
      );
      return { payload: result.value, cacheHeader: result.cache, isPrivate: false };
    }

    if (name === 'get_leaderboard') {
      const normalized = normalizeLeaderboardArgs(args);
      const domainKey = normalized.p_domain || 'all';
      const catalogResult = await cache.getOrLoad(
        `catalog:leaderboard:${domainKey}`,
        () =>
          loadPagedCatalog((page, pageSize) =>
            callRpc(
              config,
              'get_leaderboard',
              { p_domain: normalized.p_domain, p_search: '', p_page: page, p_page_size: pageSize },
              null,
              signal,
            )
          ),
        { ttlMs: catalogTtlMs, staleTtlMs: catalogStaleTtlMs, tags: ['public', 'leaderboard'], force, waitUntil },
      );

      if (catalogResult.value?.complete) {
        return {
          payload: filterLeaderboardCatalog(catalogResult.value, normalized),
          cacheHeader: `${catalogResult.cache}-FILTER`,
          isPrivate: false,
        };
      }

      const queryKey = `rpc:get_leaderboard:${JSON.stringify({
        ...normalized,
        p_search: normalized.p_search.toLowerCase(),
      })}`;
      const result = await cache.getOrLoad(
        queryKey,
        () => callRpc(config, 'get_leaderboard', normalized, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'leaderboard'], force, waitUntil },
      );
      return { payload: result.value, cacheHeader: result.cache, isPrivate: false };
    }

    if (name === 'get_project_details') {
      if (!isUuid(args.p_project)) {
        throw new BackendError(400, 'Choose a valid project.');
      }
      const page = clampPage(args.p_page);
      const pageSize = clampPageSize(args.p_page_size);
      const key = `rpc:get_project_details:${args.p_project}:${page}:${pageSize}`;
      const normalized = { p_project: args.p_project, p_page: page, p_page_size: pageSize };

      if (accessToken) {
        const publicCached = !force ? cache.get(key) : { status: 'miss' };
        if (publicCached.status === 'fresh' && publicCached.value?.project) {
          return { payload: publicCached.value, cacheHeader: 'HIT', isPrivate: false };
        }
        const data = await callRpc(config, 'get_project_details', normalized, accessToken, signal);
        if (data?.project?.status === 'approved') {
          cache.set(key, data, {
            ttlMs: publicTtlMs,
            staleTtlMs: publicStaleTtlMs,
            tags: ['public', 'projects'],
          });
          return { payload: data, cacheHeader: 'MISS', isPrivate: false };
        }
        return { payload: data, cacheHeader: 'PRIVATE', isPrivate: true };
      }

      const result = await cache.getOrLoad(
        key,
        () => callRpc(config, 'get_project_details', normalized, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'projects'], force, waitUntil },
      );
      return { payload: result.value, cacheHeader: result.cache, isPrivate: false };
    }

    if (name === 'get_contributor') {
      const username = typeof args.p_username === 'string' ? args.p_username.trim().slice(0, 64) : '';
      if (!username) throw new BackendError(400, 'Choose a contributor username.');
      const page = clampPage(args.p_page);
      const pageSize = clampPageSize(args.p_page_size);
      const normalized = { p_username: username, p_page: page, p_page_size: pageSize };
      const key = `rpc:get_contributor:${username.toLowerCase()}:${page}:${pageSize}`;
      const result = await cache.getOrLoad(
        key,
        () => callRpc(config, 'get_contributor', normalized, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'contributor'], force, waitUntil },
      );
      return { payload: result.value, cacheHeader: result.cache, isPrivate: false };
    }

    throw new BackendError(404, 'Unknown read model.');
  }

  async function enrichReviewProposals(config, payload, force, signal) {
    const slots = Array.isArray(payload?.slots) ? payload.slots : [];
    if (!slots.length) return payload;
    const token = config.githubOrgToken || config.githubReadToken;
    const enrichedSlots = await Promise.all(
      slots.map(async (slot) => {
        if (slot.status !== 'open') return { ...slot, open_prs: [] };
        const result = await cache.getOrLoad(
          `slot-prs:${slot.id}`,
          async () => {
            const pulls = await listSlotPullRequests({
              owner: slot.repo_owner,
              repo: slot.repo_name,
              token,
              state: 'open',
              fetchImpl,
              signal,
            });
            return pulls.map((pr) => ({
              number: pr.number,
              title: pr.title,
              html_url: pr.html_url,
              created_at: pr.created_at,
              updated_at: pr.updated_at,
              user_login: pr.user?.login || '',
              user_avatar: pr.user?.avatar_url || '',
              is_slot_allocation: hasSlotAllocationLabel(pr),
              parsed: parseProposalFromPull(pr, slot.repo_name),
            }));
          },
          { ttlMs: 20_000, staleTtlMs: 60_000, tags: ['public', 'slots'], force },
        ).catch(() => ({ value: [] }));
        return { ...slot, open_prs: result.value || [] };
      }),
    );
    return { ...payload, slots: enrichedSlots };
  }

  async function syncUserGitHubProgress(config, dashboard, force, signal) {
    const githubId = Number(dashboard?.summary?.github_id);
    const username = String(dashboard?.summary?.username || '').trim();
    if (!config.serviceRoleKey || !username || !Number.isSafeInteger(githubId) || githubId <= 0) {
      return { syncedAny: false, open_slot_prs: [], open_contributions: [] };
    }
    const token = config.githubOrgToken || config.githubReadToken;
    const key = `user-gh-progress:${githubId}`;
    const cached = await cache.getOrLoad(
      key,
      async () => {
        const service = createServiceClient(config, fetchImpl, signal);
        const [approvedProjects, openSlots, settingsRows, openItems, mergedItems] = await Promise
          .all([
            service.rest(
              'projects?select=id,title,domain_id,github_repo_id,repo_owner,repo_name,approved_at,slot_id&status=eq.approved',
            ).catch(() => []),
            service.rest(
              'domain_slots?select=id,domain_id,slot_number,repo_owner,repo_name,repo_url,github_repo_id,status&status=eq.open',
            ).catch(() => []),
            service.rest('camp_settings?select=starts_at,ends_at&limit=1').catch(() => []),
            searchUserPullRequests({ username, isMerged: false, token, fetchImpl, signal }),
            searchUserPullRequests({ username, isMerged: true, token, fetchImpl, signal }),
          ]);

        const settings = Array.isArray(settingsRows) ? settingsRows[0] : settingsRows;
        const repoKey = (owner, name) => `${String(owner).toLowerCase()}/${String(name).toLowerCase()}`;
        const repoFullFromApiUrl = (apiUrl) => {
          const match = String(apiUrl || '').match(/\/repos\/([^/]+\/[^/]+)$/);
          return match ? match[1].toLowerCase() : '';
        };

        const projectByRepo = new Map(
          (Array.isArray(approvedProjects) ? approvedProjects : []).map((p) => [
            repoKey(p.repo_owner, p.repo_name),
            p,
          ]),
        );
        const openSlotByRepo = new Map(
          (Array.isArray(openSlots) ? openSlots : []).map((s) => [
            repoKey(s.repo_owner, s.repo_name),
            s,
          ]),
        );

        const open_slot_prs = [];
        const open_contributions = [];
        for (const item of openItems) {
          const full = repoFullFromApiUrl(item.repository_url);
          if (!full) continue;
          const slot = openSlotByRepo.get(full);
          if (slot) {
            open_slot_prs.push({
              slot_id: slot.id,
              domain_id: slot.domain_id,
              slot_number: slot.slot_number,
              repo_name: slot.repo_name,
              pr_number: item.number,
              title: item.title,
              html_url: item.html_url,
              created_at: item.created_at,
              is_slot_allocation: hasSlotAllocationLabel(item),
            });
            continue;
          }
          const project = projectByRepo.get(full);
          if (project) {
            open_contributions.push({
              project_id: project.id,
              project_title: project.title,
              domain_id: project.domain_id,
              pr_number: item.number,
              title: item.title,
              html_url: item.html_url,
              created_at: item.created_at,
            });
          }
        }

        let syncedAny = false;
        const rowsToUpsert = [];
        for (const item of mergedItems) {
          const full = repoFullFromApiUrl(item.repository_url);
          if (!full) continue;
          const openSlot = openSlotByRepo.get(full);
          if (openSlot && hasSlotAllocationLabel(item)) {
            const [owner, repo] = full.split('/');
            const fullPull = await getPullRequest({
              owner,
              repo,
              prNumber: item.number,
              token,
              fetchImpl,
              signal,
            }).catch(() => null);
            if (fullPull?.merged_at && Number(fullPull.user?.id) === githubId) {
              await finalizeSlotBooking({
                config,
                service,
                slot: openSlot,
                pull: fullPull,
                fetchImpl,
                signal,
              }).then(() => {
                syncedAny = true;
              }).catch(() => {});
            }
            continue;
          }

          const project = projectByRepo.get(full);
          if (!project || !settings) continue;
          const [owner, repo] = full.split('/');
          const fullPull = await getPullRequest({
            owner,
            repo,
            prNumber: item.number,
            token,
            fetchImpl,
            signal,
          }).catch(() => null);
          if (!fullPull) continue;
          try {
            const row = contributionFromPull(fullPull, project, settings);
            if (row && row.github_user_id === githubId) rowsToUpsert.push(row);
          } catch {
            /* Skip PRs that fail verification checks. */
          }
        }

        if (rowsToUpsert.length > 0) {
          await service.rest('pull_requests?on_conflict=github_repo_id,pr_number', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify(rowsToUpsert),
          }).then(() => {
            syncedAny = true;
          }).catch(() => {});
        }

        return { open_slot_prs, open_contributions, syncedAny };
      },
      { ttlMs: 60_000, staleTtlMs: 0, tags: ['user-progress'], force },
    ).catch(() => ({ value: { open_slot_prs: [], open_contributions: [], syncedAny: false } }));

    const progress = cached.value || { open_slot_prs: [], open_contributions: [], syncedAny: false };
    return progress;
  }

  async function handleGitHubWebhook(config, request, rawBody) {
    if (!config.githubWebhookSecret) {
      throw new BackendError(503, 'GITHUB_WEBHOOK_SECRET is not configured.');
    }
    const sig = request.headers.get('x-hub-signature-256') || '';
    if (!verifyWebhookSignature(rawBody, sig, config.githubWebhookSecret)) {
      throw new BackendError(401, 'Invalid GitHub webhook signature.');
    }
    const event = request.headers.get('x-github-event') || '';
    if (event !== 'pull_request') {
      return { ok: true, ignored: true };
    }
    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new BackendError(400, 'Invalid JSON webhook payload.');
    }
    const pr = payload?.pull_request;
    const repo = payload?.repository;
    if (
      payload?.action !== 'closed' || !pr?.merged || !hasSlotAllocationLabel(pr) || !repo
    ) {
      return { ok: true, ignored: true };
    }

    const service = createServiceClient(config, fetchImpl, request.signal);
    const repoId = Number(repo.id);
    const matches = Number.isSafeInteger(repoId) && repoId > 0
      ? await service.rest(`domain_slots?select=*&github_repo_id=eq.${repoId}&limit=1`)
      : await service.rest(
        `domain_slots?select=*&repo_owner=eq.${encodeURIComponent(String(repo.owner?.login || ''))}&repo_name=eq.${encodeURIComponent(String(repo.name || ''))}&limit=1`,
      );
    const slot = Array.isArray(matches) ? matches[0] : null;
    if (!slot) return { ok: true, ignored: true };
    if (slot.status === 'booked') return { ok: true, already_booked: true };

    try {
      const result = await finalizeSlotBooking({
        config,
        service,
        slot,
        pull: pr,
        fetchImpl,
        signal: request.signal,
      });
      cache.invalidateByTag('public');
      cache.invalidateByTag('auth');
      cache.invalidateByTag('user-progress');
      return { ok: true, booked: result };
    } catch (error) {
      if (error instanceof WriteHttpError && error.status === 409) {
        return { ok: true, already_booked: true };
      }
      throw error;
    }
  }

  return async function handleRequest(request, runtimeEnv = defaultEnv, ctx = {}) {
    const config = parseSupabaseConfig({ ...defaultEnv, ...runtimeEnv });
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const requestOrigin = url.origin;
    const originAllowed = !origin || origin === requestOrigin ||
      config.frontendUrls.includes(origin);

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Vary': 'Origin, Authorization',
    });
    if (origin && originAllowed) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Headers', 'authorization, content-type');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }

    const json = (payload, status = 200, extraHeaders = {}) => {
      const merged = new Headers(headers);
      for (const [k, v] of Object.entries(extraHeaders)) merged.set(k, v);
      return new Response(JSON.stringify(payload), { status, headers: merged });
    };

    if (!originAllowed) {
      return json({ error: 'This origin is not configured for the camp.' }, 403);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return json({ ok: true, cache: cache.info() }, 200, { 'Cache-Control': 'no-store' });
    }

    if (!config.url || !config.anonKey) {
      return json(
        { error: 'The caching backend is missing SUPABASE_URL or SUPABASE_ANON_KEY.' },
        503,
        { 'Cache-Control': 'no-store' },
      );
    }

    const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] || '';
    const force = url.searchParams.get('fresh') === '1';

    try {
      if (url.pathname === '/api/webhooks/github' && request.method === 'POST') {
        const rawBody = await request.text();
        if (rawBody.length > MAX_WEBHOOK_BYTES) {
          throw new BackendError(413, 'Webhook payload too large.');
        }
        const result = await handleGitHubWebhook(config, request, rawBody);
        return json(result, 200, { 'Cache-Control': 'no-store' });
      }

      if (url.pathname === '/api/camp/diagnostics' && request.method === 'GET') {
        const result = await handleDiagnostics(config, request.signal);
        return json(result, result.ok ? 200 : 503, { 'Cache-Control': 'no-store' });
      }

      if (url.pathname === '/api/camp/bootstrap' && request.method === 'GET') {
        const result = await handleBootstrap(
          config,
          bearer,
          force,
          ctx.waitUntil?.bind(ctx),
          request.signal,
        );
        return json(result.payload, 200, {
          'X-Camp-Cache': result.cacheHeader,
          'Cache-Control': result.isPrivate
            ? 'private, no-store'
            : `public, max-age=${Math.floor(publicTtlMs / 1000)}, stale-while-revalidate=${Math.floor(publicStaleTtlMs / 1000)}`,
        });
      }

      if (url.pathname.startsWith('/api/camp/read/')) {
        const name = decodeURIComponent(url.pathname.slice('/api/camp/read/'.length));
        if (!PUBLIC_RPCS.has(name) && !PRIVATE_RPCS.has(name)) {
          return json({ error: 'Unknown read model.' }, 404, { 'Cache-Control': 'no-store' });
        }
        if (request.method !== 'GET' && request.method !== 'POST') {
          return json({ error: 'Method not allowed.' }, 405, { 'Cache-Control': 'no-store' });
        }

        let bodyArgs = null;
        if (request.method === 'POST') {
          const rawBody = await request.text();
          if (rawBody.length > MAX_BODY_BYTES) {
            throw new BackendError(413, 'This request is too large.');
          }
          if (rawBody) {
            let parsed;
            try {
              parsed = JSON.parse(rawBody);
            } catch {
              throw new BackendError(400, 'Send a valid JSON request.');
            }
            bodyArgs = parsed?.args && typeof parsed.args === 'object' ? parsed.args : parsed;
          }
        }
        const args = parseArgsFromRequest(url, bodyArgs);

        if (PRIVATE_RPCS.has(name)) {
          if (!bearer) {
            throw new BackendError(401, 'Sign in with GitHub to continue.', '42501');
          }
          let payload = await callRpc(config, name, args, bearer, request.signal);
          if (name === 'list_review_proposals') {
            payload = await enrichReviewProposals(config, payload, force, request.signal);
          } else if (name === 'get_my_dashboard') {
            const progress = await syncUserGitHubProgress(config, payload, force, request.signal);
            if (progress.syncedAny) {
              cache.invalidateByTag('public');
              payload = await callRpc(config, name, args, bearer, request.signal);
            }
            payload = {
              ...payload,
              open_slot_prs: progress.open_slot_prs,
              open_contributions: progress.open_contributions,
            };
          }
          return json(payload, 200, {
            'X-Camp-Cache': 'BYPASS',
            'Cache-Control': 'private, no-store',
          });
        }

        const result = await handlePublicRead(
          config,
          name,
          args,
          bearer,
          force,
          ctx.waitUntil?.bind(ctx),
          request.signal,
        );
        return json(result.payload, 200, {
          'X-Camp-Cache': result.cacheHeader,
          'Cache-Control': result.isPrivate
            ? 'private, no-store'
            : `public, max-age=${Math.floor(publicTtlMs / 1000)}, stale-while-revalidate=${Math.floor(publicStaleTtlMs / 1000)}`,
        });
      }

      if (url.pathname === '/api/camp/write' && request.method === 'POST') {
        const rawBody = await request.text();
        const result = await handleCampWrite({
          config,
          bearer,
          rawBody,
          fetchImpl,
          signal: request.signal,
        });
        cache.invalidateByTag('public');
        cache.invalidateByTag('auth');
        cache.invalidateByTag('user-progress');
        return json(result, 200, { 'Cache-Control': 'no-store' });
      }

      return json({ error: 'Not found.' }, 404, { 'Cache-Control': 'no-store' });
    } catch (error) {
      if (error instanceof BackendError || error instanceof WriteHttpError) {
        return json(
          { error: error.message, ...('code' in error && error.code ? { code: error.code } : {}) },
          error.status,
          { 'Cache-Control': 'no-store' },
        );
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        return json({ error: 'Request cancelled.' }, 499, { 'Cache-Control': 'no-store' });
      }
      return json(
        { error: 'The camp backend could not reach upstream services. Please retry.' },
        502,
        { 'Cache-Control': 'no-store' },
      );
    }
  };
}

