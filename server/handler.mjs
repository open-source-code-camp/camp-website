import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { contributionFromPull } from '../scripts/sync-lib.mjs';
import { createCache } from './cache.mjs';
import { clampPage, clampPageSize, filterLeaderboardCatalog, filterProjectCatalog } from './filter.mjs';
import {
  addPullRequestLabels,
  analyzeDomainSlotPrConflicts,
  enforceSingleOpenSlotPrPerDomain,
  getPullRequest,
  getTeamMembershipState,
  GitHubOrgError,
  hasGitHubSlotLabel,
  hasSlotAllocationLabel,
  inspectGitHubRepository,
  isRepoCollaborator,
  listRepoCommits,
  listRepoOpenIssuesStatus,
  listSlotPullRequestsStatus,
  parseProposalFromPull,
  searchUserPullRequests,
  teamSlugForDomain,
  verifyWebhookSignature,
} from './github-org.mjs';
import { parseResourceProofUrl } from './resource-proof.mjs';
import { createAutoSyncScheduler, DEFAULT_SYNC_INTERVAL_MS } from './sync-runner.mjs';
import {
  CP_EDITORIAL_BUCKET,
  CP_LANGUAGE_IDS,
  CP_SCREENSHOT_BUCKET,
  detectImageMimeType,
  detectPdfHeader,
  extensionForImageMime,
  MAX_CP_EDITORIAL_BYTES,
  MAX_CP_SCREENSHOT_BYTES,
  sanitizePdfFilename,
} from './cp-arena.mjs';
import { importExternalCpProblem, parseExternalProblemRef } from './cp-importer.mjs';
import {
  createCpJudgeScheduler,
  executeCodeAgainstTests,
  parseCpJudgeConfig,
} from './cp-judge.mjs';
import { parseRepository } from './validation.mjs';
import {
  authenticateCampActor,
  createServiceClient,
  finalizeSlotBooking,
  handleCampWrite,
  WriteHttpError,
} from './write.mjs';

const PUBLIC_RPCS = new Set([
  'get_home_summary',
  'list_projects',
  'list_challenges',
  'get_project_details',
  'get_leaderboard',
  'get_contributor',
  'get_cp_arena',
]);
const PRIVATE_RPCS = new Set([
  'get_my_dashboard',
  'list_review_proposals',
  'get_admin_overview',
  'get_cp_mentor_queue',
]);
const CATALOG_MAX_ITEMS = 500;
const MAX_BODY_BYTES = 24_576;
const MAX_SCREENSHOT_UPLOAD_BODY_BYTES = 4_800_000;
const MAX_EDITORIAL_UPLOAD_BODY_BYTES = 21_500_000;
const MAX_WEBHOOK_BYTES = 262_144;
const TESTING_COOKIE_NAME = 'oscc_testing_pass';
const TESTING_COOKIE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function parseCookies(headerValue) {
  const result = {};
  for (const part of String(headerValue || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(val);
    } catch {
      result[name] = val;
    }
  }
  return result;
}

function timingSafeEqualText(a, b) {
  const hashA = createHash('sha256').update(String(a || '')).digest();
  const hashB = createHash('sha256').update(String(b || '')).digest();
  return timingSafeEqual(hashA, hashB);
}

function deriveTestingCookieKey(config, passcode) {
  return `${config.serviceRoleKey || config.anonKey || 'oscc'}:testing-gate:${passcode}`;
}

function signTestingCookie(config, passcode, expiresAtMs = Date.now() + TESTING_COOKIE_TTL_MS) {
  const exp = String(expiresAtMs);
  const sig = createHmac('sha256', deriveTestingCookieKey(config, passcode)).update(exp).digest('hex');
  return `${exp}.${sig}`;
}

function verifyTestingCookie(config, passcode, tokenValue) {
  if (!passcode || typeof tokenValue !== 'string') return false;
  const dot = tokenValue.indexOf('.');
  if (dot <= 0) return false;
  const exp = tokenValue.slice(0, dot);
  const sig = tokenValue.slice(dot + 1);
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum <= Date.now()) return false;
  const expected = createHmac('sha256', deriveTestingCookieKey(config, passcode)).update(exp).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function summarizeIssueBody(raw) {
  const clean = String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>|[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= 220) return clean;
  return `${clean.slice(0, 217).trim()}...`;
}

class BackendError extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function assertCpMentorOrAdmin(service, actor) {
  const [adminRows, mentorRows] = await Promise.all([
    service.rest(
      `user_roles?select=role&user_id=eq.${encodeURIComponent(actor)}&role=eq.admin&limit=1`,
    ),
    service.rest(
      `domain_mentors?select=domain_id&user_id=eq.${encodeURIComponent(actor)}&domain_id=eq.cp-dsa&limit=1`,
    ),
  ]);
  const allowed = (Array.isArray(adminRows) && adminRows.length > 0) ||
    (Array.isArray(mentorRows) && mentorRows.length > 0);
  if (!allowed) {
    throw new BackendError(403, 'CP & DSA mentor or administrator access required.', '42501');
  }
}

async function uploadCpBucketObject({
  config,
  fetchImpl,
  signal,
  bucket,
  objectPath,
  contentType,
  bytes,
  allowedMimeTypes,
  maxBytes,
  errorLabel,
}) {
  const storageHeaders = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
  };
  const uploadObject = () =>
    fetchImpl(
      `${config.url}/storage/v1/object/${bucket}/${objectPath}`,
      {
        method: 'POST',
        headers: { ...storageHeaders, 'Content-Type': contentType, 'x-upsert': 'true' },
        body: bytes,
        signal: signal ?? AbortSignal.timeout(20_000),
      },
    );
  let uploadRes = await uploadObject();
  if (uploadRes.status === 404 || uploadRes.status === 400) {
    const checkText = await uploadRes.text().catch(() => '');
    if (/bucket/i.test(checkText)) {
      await fetchImpl(`${config.url}/storage/v1/bucket`, {
        method: 'POST',
        headers: { ...storageHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: bucket,
          name: bucket,
          public: true,
          file_size_limit: maxBytes,
          allowed_mime_types: allowedMimeTypes,
        }),
        signal: signal ?? AbortSignal.timeout(10_000),
      }).catch(() => {});
      uploadRes = await uploadObject();
    } else {
      throw new BackendError(502, errorLabel);
    }
  }
  if (!uploadRes.ok) {
    throw new BackendError(502, errorLabel);
  }
  return `${config.url}/storage/v1/object/public/${bucket}/${objectPath}`;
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
  const rawStage = String(env.CAMP_STAGE || env.VITE_CAMP_STAGE || 'hosted').trim().toLowerCase();
  const campStage = rawStage === 'testing' ? 'testing' : 'hosted';
  const testingAccessFallback = String(env.CAMP_ACCESS_PASS || '').trim();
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
    campStage,
    testingAccessFallback,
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
  autoSync = defaultEnv?.AUTO_SYNC === 'true',
  syncIntervalMs = DEFAULT_SYNC_INTERVAL_MS,
  syncSchedulerOptions = {},
} = {}) {
  const autoSyncScheduler = createAutoSyncScheduler({
    config: parseSupabaseConfig(defaultEnv),
    cache,
    fetchImpl,
    enabled: Boolean(autoSync),
    intervalMs: syncIntervalMs,
    ...syncSchedulerOptions,
  });
  const cpJudgeScheduler = createCpJudgeScheduler({
    config: parseSupabaseConfig(defaultEnv),
    env: defaultEnv,
    cache,
    fetchImpl,
    enabled: true,
  });
  const sampleRunCooldownByUser = new Map();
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
            `domain_mentors?select=*&user_id=eq.${actor}`,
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

    async function getProjectCatalog() {
      return cache.getOrLoad(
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
    }

    if (name === 'list_projects') {
      const normalized = normalizeProjectArgs(args);
      const catalogResult = await getProjectCatalog();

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

    if (name === 'list_challenges') {
      const domainFilter = ['web-dev', 'cp-dsa', 'ai-ml'].includes(String(args.p_domain || ''))
        ? String(args.p_domain)
        : '';
      const search = typeof args.p_search === 'string'
        ? args.p_search.trim().slice(0, 120).toLowerCase()
        : '';

      const baseChallenges = await cache.getOrLoad(
        `read:list_challenges:${domainFilter || 'all'}`,
        async () => {
          const catalogResult = await getProjectCatalog();
          let allProjects = Array.isArray(catalogResult.value?.items) ? catalogResult.value.items : [];
          if (!catalogResult.value?.complete || allProjects.length === 0) {
            const fallback = await callRpc(
              config,
              'list_projects',
              { p_domain: null, p_search: '', p_technology: null, p_page: 1, p_page_size: 50 },
              null,
              signal,
            );
            allProjects = Array.isArray(fallback?.items) ? fallback.items : allProjects;
          }

          const challengeProjects = allProjects
            .filter((p) =>
              p?.status === 'approved' &&
              p?.source_type === 'mentor_personal' &&
              (!domainFilter || p.domain_id === domainFilter)
            )
            .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

          return Promise.all(
            challengeProjects.map(async (project) => {
              const issueRes = await loadRepoGitHubItems({
                kind: 'issues',
                config,
                owner: project.repo_owner,
                repo: project.repo_name,
                force,
                signal,
              });
              const openIssues = Array.isArray(issueRes.items) ? issueRes.items : [];
              const liveOpenCount = !issueRes.error ? openIssues.length : project.open_issues_count;
              return {
                project: {
                  ...project,
                  open_issues_count: liveOpenCount ?? project.open_issues_count ?? null,
                },
                open_issues: openIssues,
                ...(issueRes.error ? { issues_error: issueRes.error } : {}),
              };
            }),
          );
        },
        { ttlMs: 30_000, staleTtlMs: 90_000, tags: ['public', 'projects', 'challenges'], force, waitUntil },
      );

      const rawItems = Array.isArray(baseChallenges.value) ? baseChallenges.value : [];
      const filtered = search
        ? rawItems
          .map((entry) => {
            const p = entry.project;
            const repoMatches = [
              p.title,
              p.description,
              p.repo_owner,
              p.repo_name,
              p.help_needed,
              Array.isArray(p.tech_stack) ? p.tech_stack.join(' ') : '',
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase()
              .includes(search);
            const matchingIssues = (entry.open_issues || []).filter((issue) =>
              `#${issue.number} ${issue.number} ${issue.title} ${issue.body_preview || ''} ${(issue.labels || []).join(' ')}`
                .toLowerCase()
                .includes(search)
            );
            if (!repoMatches && matchingIssues.length === 0) return null;
            return {
              ...entry,
              open_issues: matchingIssues.length > 0 ? matchingIssues : entry.open_issues,
            };
          })
          .filter(Boolean)
        : rawItems;

      const totalIssues = filtered.reduce(
        (sum, entry) => sum + (Array.isArray(entry.open_issues) ? entry.open_issues.length : 0),
        0,
      );
      return {
        payload: {
          items: filtered,
          total_issues: totalIssues,
        },
        cacheHeader: baseChallenges.cache,
        isPrivate: false,
      };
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

      const attachRepoDetails = async (payload) => {
        const project = payload?.project;
        if (!project?.repo_owner || !project?.repo_name) return payload;
        const commitKey = `repo:commits:${String(project.repo_owner).toLowerCase()}/${String(project.repo_name).toLowerCase()}`;
        const [commitRes, issueRes] = await Promise.all([
          cache.getOrLoad(
            commitKey,
            () =>
              listRepoCommits({
                owner: project.repo_owner,
                repo: project.repo_name,
                token: tokenForRepo(config, project.repo_owner),
                limit: 15,
                fetchImpl,
                signal,
              }),
            { ttlMs: 60_000, staleTtlMs: 120_000, tags: ['public', 'projects'], force, waitUntil },
          ).catch(() => ({ value: [] })),
          project.source_type === 'mentor_personal'
            ? loadRepoGitHubItems({
              kind: 'issues',
              config,
              owner: project.repo_owner,
              repo: project.repo_name,
              force,
              signal,
            }).catch(() => ({ items: [] }))
            : Promise.resolve({ items: [] }),
        ]);
        const openIssues = Array.isArray(issueRes?.items) ? issueRes.items : [];
        return {
          ...payload,
          commits: Array.isArray(commitRes?.value) ? commitRes.value : [],
          ...(project.source_type === 'mentor_personal'
            ? {
              open_issues: openIssues,
              project: {
                ...project,
                open_issues_count: !issueRes?.error ? openIssues.length : project.open_issues_count,
              },
            }
            : {}),
        };
      };

      if (accessToken) {
        const publicCached = !force ? cache.get(key) : { status: 'miss' };
        if (publicCached.status === 'fresh' && publicCached.value?.project) {
          return {
            payload: await attachRepoDetails(publicCached.value),
            cacheHeader: 'HIT',
            isPrivate: false,
          };
        }
        const data = await callRpc(config, 'get_project_details', normalized, accessToken, signal);
        if (data?.project?.status === 'approved') {
          cache.set(key, data, {
            ttlMs: publicTtlMs,
            staleTtlMs: publicStaleTtlMs,
            tags: ['public', 'projects'],
          });
          return {
            payload: await attachRepoDetails(data),
            cacheHeader: 'MISS',
            isPrivate: false,
          };
        }
        return {
          payload: await attachRepoDetails(data),
          cacheHeader: 'PRIVATE',
          isPrivate: true,
        };
      }

      const result = await cache.getOrLoad(
        key,
        () => callRpc(config, 'get_project_details', normalized, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'projects'], force, waitUntil },
      );
      return {
        payload: await attachRepoDetails(result.value),
        cacheHeader: result.cache,
        isPrivate: false,
      };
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

    if (name === 'get_cp_arena') {
      cpJudgeScheduler.onRequest(waitUntil);
      const weekNum = args.p_week === undefined || args.p_week === null || args.p_week === ''
        ? null
        : Math.max(1, Math.min(10, Math.floor(Number(args.p_week) || 1)));
      const normalized = { p_week: weekNum };
      const judgeCfg = parseCpJudgeConfig(defaultEnv);
      if (accessToken) {
        const data = await callRpc(config, 'get_cp_arena', normalized, accessToken, signal);
        return {
          payload: {
            ...(data || {}),
            judge_enabled: Boolean(data?.judge_enabled ?? judgeCfg.enabled),
            judge_provider: judgeCfg.provider,
          },
          cacheHeader: 'PRIVATE',
          isPrivate: true,
        };
      }
      const key = `rpc:get_cp_arena:${weekNum ?? 'all'}`;
      const result = await cache.getOrLoad(
        key,
        () => callRpc(config, 'get_cp_arena', normalized, null, signal),
        { ttlMs: publicTtlMs, staleTtlMs: publicStaleTtlMs, tags: ['public', 'cp-arena'], force, waitUntil },
      );
      return {
        payload: {
          ...(result.value || {}),
          judge_enabled: Boolean(result.value?.judge_enabled ?? judgeCfg.enabled),
          judge_provider: judgeCfg.provider,
        },
        cacheHeader: result.cache,
        isPrivate: false,
      };
    }

    throw new BackendError(404, 'Unknown read model.');
  }

  function tokenForRepo(config, owner, mentorToken = '') {
    const isOrg = String(owner || '').trim().toLowerCase() === config.githubOrg.toLowerCase();
    if (isOrg) return config.githubOrgToken || config.githubReadToken || mentorToken || '';
    return mentorToken || config.githubReadToken || '';
  }

  async function loadRepoGitHubItems({
    kind,
    config,
    owner,
    repo,
    mentorToken = '',
    force,
    signal,
  }) {
    if (!owner || !repo) return { items: [], needsToken: false, error: '' };
    const isPersonal = String(owner).trim().toLowerCase() !== config.githubOrg.toLowerCase();
    const token = tokenForRepo(config, owner, mentorToken);
    const baseKey = `repo-open-${kind}:${String(owner).toLowerCase()}/${String(repo).toLowerCase()}`;
    const key = isPersonal && mentorToken ? `${baseKey}:u:${await hashToken(mentorToken)}` : baseKey;
    const tags = isPersonal && mentorToken ? ['user-progress'] : ['public', 'slots'];

    try {
      const result = await cache.getOrLoad(
        key,
        async () => {
          const statusRes = kind === 'pulls'
            ? await listSlotPullRequestsStatus({
              owner,
              repo,
              token,
              state: 'open',
              fetchImpl,
              signal,
            })
            : await listRepoOpenIssuesStatus({
              owner,
              repo,
              token,
              fetchImpl,
              signal,
            });
          if (!statusRes.ok) {
            const lookupErr = new Error(statusRes.error || 'GitHub lookup failed');
            lookupErr.needsToken = statusRes.needsToken;
            throw lookupErr;
          }
          if (kind === 'pulls') {
            return statusRes.items.map((pr) => ({
              number: pr.number,
              title: pr.title,
              html_url: pr.html_url,
              created_at: pr.created_at,
              updated_at: pr.updated_at,
              user_id: pr.user?.id ?? null,
              user_login: pr.user?.login || '',
              user_avatar: pr.user?.avatar_url || '',
              is_slot_allocation: hasSlotAllocationLabel(pr),
              parsed: parseProposalFromPull(pr, repo),
            }));
          }
          return statusRes.items.map((issue) => ({
            number: issue.number,
            title: issue.title,
            html_url: issue.html_url,
            created_at: issue.created_at,
            updated_at: issue.updated_at,
            user_login: issue.user?.login || '',
            comments: Number(issue.comments ?? 0),
            body_preview: summarizeIssueBody(issue.body),
            labels: (Array.isArray(issue.labels) ? issue.labels : [])
              .map((l) => (typeof l === 'string' ? l : l?.name || ''))
              .filter(Boolean),
          }));
        },
        { ttlMs: 20_000, staleTtlMs: isPersonal && mentorToken ? 0 : 60_000, tags, force },
      );
      return { items: result.value || [], needsToken: false, error: '' };
    } catch (caught) {
      return {
        items: [],
        needsToken: Boolean(caught && typeof caught === 'object' && caught.needsToken),
        error: caught instanceof Error ? caught.message : 'GitHub lookup failed.',
      };
    }
  }

  async function loadRepoOpenPulls(config, owner, repo, force, signal, mentorToken = '') {
    const res = await loadRepoGitHubItems({
      kind: 'pulls',
      config,
      owner,
      repo,
      mentorToken,
      force,
      signal,
    });
    return res.items;
  }

  async function syncPendingMentorInvites(config, candidates, force, signal) {
    if (!config.serviceRoleKey || !config.githubOrgToken || !config.githubOrg) return false;
    const pending = (Array.isArray(candidates) ? candidates : []).filter(
      (m) => m && m.github_access_state === 'pending' && m.user_id && m.domain_id && m.username,
    );
    if (!pending.length) return false;
    const service = createServiceClient(config, fetchImpl, signal);
    let updatedAny = false;
    await Promise.all(
      pending.map(async (m) => {
        const checkKey = `mentor-invite:${m.user_id}:${m.domain_id}`;
        const result = await cache.getOrLoad(
          checkKey,
          async () => {
            const slug = m.github_team_slug || teamSlugForDomain(m.domain_id);
            const membership = await getTeamMembershipState({
              org: config.githubOrg,
              teamSlug: slug,
              username: m.username,
              token: config.githubOrgToken,
              fetchImpl,
              signal,
            }).catch(() => ({ ok: false, state: 'unknown' }));
            if (membership.ok && membership.state === 'active') return true;
            const firstSlot = Array.isArray(m.slots) ? m.slots[0] : null;
            if (firstSlot?.repo_owner && firstSlot?.repo_name) {
              return isRepoCollaborator({
                owner: firstSlot.repo_owner,
                repo: firstSlot.repo_name,
                username: m.username,
                token: config.githubOrgToken,
                fetchImpl,
                signal,
              }).catch(() => false);
            }
            return false;
          },
          { ttlMs: 10_000, staleTtlMs: 0, tags: ['user-progress'], force },
        ).catch(() => ({ value: false }));
        if (!result.value) return;
        const slug = m.github_team_slug || teamSlugForDomain(m.domain_id);
        await service.rpc('update_mentor_github_access', {
          p_user: m.user_id,
          p_domain: m.domain_id,
          p_team_slug: slug,
          p_state: 'active',
          p_repos: Number(m.github_access_repos ?? 0),
          p_error: null,
        }).then(() => {
          updatedAny = true;
        }).catch(() => {});
      }),
    );
    if (updatedAny) {
      cache.invalidateByTag('public');
      cache.invalidateByTag('auth');
    }
    return updatedAny;
  }

  async function collectMentorRepoData(
    config,
    { slots = [], projects = [], mentorToken = '', force = false, signal },
  ) {
    const repoEntries = [];
    const seen = new Set();
    const keyOf = (owner, repo) => `${String(owner).toLowerCase()}/${String(repo).toLowerCase()}`;

    for (const slot of slots) {
      if (!slot?.repo_owner || !slot?.repo_name) continue;
      const full = keyOf(slot.repo_owner, slot.repo_name);
      if (seen.has(full)) continue;
      seen.add(full);
      const linkedProject = projects.find((p) => p.id === slot.booked_project_id);
      repoEntries.push({
        repo_kind: slot.status === 'booked' ? 'booked_slot' : 'open_slot',
        slot_id: slot.id,
        slot_number: slot.slot_number,
        project_id: slot.booked_project_id || linkedProject?.id,
        project_title: slot.booked_project_title || linkedProject?.title || slot.repo_name,
        domain_id: slot.domain_id,
        repo_owner: slot.repo_owner,
        repo_name: slot.repo_name,
        repo_url: slot.repo_url,
      });
    }

    for (const project of projects) {
      if (!project?.repo_owner || !project?.repo_name) continue;
      const full = keyOf(project.repo_owner, project.repo_name);
      if (seen.has(full)) continue;
      seen.add(full);
      repoEntries.push({
        repo_kind: project.source_type === 'mentor_personal' ? 'mentor_personal' : 'booked_slot',
        slot_id: project.slot_id || undefined,
        slot_number: project.slot_number ?? null,
        project_id: project.id,
        project_title: project.title,
        domain_id: project.domain_id,
        repo_owner: project.repo_owner,
        repo_name: project.repo_name,
        repo_url: project.repo_url,
      });
    }

    const tokenRequiredMap = new Map();
    const perRepo = await Promise.all(
      repoEntries.map(async (entry) => {
        const [pullsRes, issuesRes] = await Promise.all([
          loadRepoGitHubItems({
            kind: 'pulls',
            config,
            owner: entry.repo_owner,
            repo: entry.repo_name,
            mentorToken,
            force,
            signal,
          }),
          loadRepoGitHubItems({
            kind: 'issues',
            config,
            owner: entry.repo_owner,
            repo: entry.repo_name,
            mentorToken,
            force,
            signal,
          }),
        ]);

        if (pullsRes.needsToken || issuesRes.needsToken) {
          const full = keyOf(entry.repo_owner, entry.repo_name);
          if (!tokenRequiredMap.has(full)) {
            tokenRequiredMap.set(full, {
              repo_owner: entry.repo_owner,
              repo_name: entry.repo_name,
              repo_url: entry.repo_url,
              reason: pullsRes.error || issuesRes.error || 'GitHub access token required.',
            });
          }
        }

        return {
          slot_id: entry.repo_kind === 'open_slot' ? entry.slot_id : '',
          prs: pullsRes.items.map((pr) => ({
            ...entry,
            pr_number: pr.number,
            title: pr.title,
            html_url: pr.html_url,
            created_at: pr.created_at,
            updated_at: pr.updated_at,
            user_id: pr.user_id ?? null,
            user_login: pr.user_login,
            user_avatar: pr.user_avatar,
            is_slot_allocation: pr.is_slot_allocation,
          })),
          issues: issuesRes.items.map((issue) => ({
            ...entry,
            issue_number: issue.number,
            title: issue.title,
            html_url: issue.html_url,
            created_at: issue.created_at,
            updated_at: issue.updated_at,
            user_login: issue.user_login,
            labels: issue.labels,
          })),
        };
      }),
    );

    const openPrsBySlotId = new Map();
    for (const item of perRepo) {
      if (item.slot_id) openPrsBySlotId.set(item.slot_id, item.prs);
    }
    const conflicts = analyzeDomainSlotPrConflicts({ domainSlots: slots, openPrsBySlotId });

    const open_prs = perRepo
      .flatMap((r) => r.prs)
      .map((pr) => ({
        ...pr,
        duplicate_slot_conflict: pr.repo_kind === 'open_slot' && pr.slot_id
          ? (conflicts.get(`${pr.slot_id}:${pr.pr_number}`) || null)
          : null,
      }))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const open_issues = perRepo
      .flatMap((r) => r.issues)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

    return {
      open_prs,
      open_issues,
      token_required_repos: Array.from(tokenRequiredMap.values()),
      conflicts,
    };
  }

  async function enrichReviewProposals(config, payload, force, signal, mentorToken = '') {
    const slots = Array.isArray(payload?.slots) ? payload.slots : [];
    const domainIds = (Array.isArray(payload?.domains) ? payload.domains : [])
      .map((d) => d?.id)
      .filter(Boolean);
    let domainProjects = [];
    if (config.serviceRoleKey && domainIds.length > 0) {
      const service = createServiceClient(config, fetchImpl, signal);
      const inList = domainIds.map((id) => encodeURIComponent(id)).join(',');
      const rows = await service.rest(
        `projects?select=id,title,domain_id,repo_owner,repo_name,repo_url,source_type,slot_id&status=eq.approved&domain_id=in.(${inList})`,
      ).catch(() => []);
      if (Array.isArray(rows)) domainProjects = rows;
    }
    const rawSlots = await Promise.all(
      slots.map(async (slot) => {
        if (slot.status !== 'open') return { ...slot, open_prs: [] };
        const open_prs = await loadRepoOpenPulls(
          config,
          slot.repo_owner,
          slot.repo_name,
          force,
          signal,
          mentorToken,
        );
        return { ...slot, open_prs };
      }),
    );
    const collected = await collectMentorRepoData(
      config,
      { slots: rawSlots, projects: domainProjects, mentorToken, force, signal },
    );
    const enrichedSlots = rawSlots.map((slot) => ({
      ...slot,
      open_prs: (slot.open_prs || []).map((pr) => ({
        ...pr,
        duplicate_slot_conflict: collected.conflicts.get(`${slot.id}:${pr.number}`) || null,
      })),
    }));
    return {
      ...payload,
      slots: enrichedSlots,
      repo_open_prs: collected.open_prs,
      repo_open_issues: collected.open_issues,
      mentor_token_required_repos: collected.token_required_repos,
    };
  }

  async function loadTranscriptSummary(shareId, force, signal) {
    if (!shareId || typeof fetchImpl !== 'function') return null;
    const result = await cache.getOrLoad(
      `ms-learn-transcript:${shareId}`,
      async () => {
        const controller = new AbortController();
        const onAbort = () => controller.abort();
        signal?.addEventListener('abort', onAbort, { once: true });
        const timer = setTimeout(() => controller.abort(), 3000);
        try {
          const response = await fetchImpl(
            `https://learn.microsoft.com/api/profiles/transcript/share/${encodeURIComponent(shareId)}`,
            {
              method: 'GET',
              headers: { Accept: 'application/json' },
              signal: controller.signal,
            },
          );
          if (!response?.ok) {
            return response?.status === 404
              ? { found: false, error: 'Transcript share link returned 404 (not found or private).' }
              : null;
          }
          const data = await response.json().catch(() => null);
          if (!data || typeof data !== 'object') return null;
          const modules = Array.isArray(data.modulesCompleted) ? data.modulesCompleted : [];
          return {
            found: true,
            user_name: String(data.userName || ''),
            total_modules: Number(data.totalModulesCompleted ?? modules.length) || 0,
            total_paths: Number(data.totalLearningPathsCompleted || 0),
            total_minutes: Number(data.totalTrainingMinutes || 0),
            sample_modules: modules
              .slice(0, 6)
              .map((m) => String(m?.title || '').trim())
              .filter(Boolean),
          };
        } catch {
          return null;
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
        }
      },
      { ttlMs: 10 * 60_000, staleTtlMs: 30 * 60_000, tags: ['admin-resources'], force },
    ).catch(() => ({ value: null }));
    return result?.value || null;
  }

  async function enrichAdminResourceSubmissions(submissions, force, signal) {
    const rows = Array.isArray(submissions) ? submissions : [];
    const parsedRows = rows.map((row) => ({
      row,
      parsed: parseResourceProofUrl(row?.transcript_url || ''),
    }));

    const driveUsersByFileId = new Map();
    for (const { row, parsed } of parsedRows) {
      if (!parsed.ok || parsed.kind !== 'drive' || !parsed.driveFileId) continue;
      const list = driveUsersByFileId.get(parsed.driveFileId) || [];
      const handle = String(row?.username || row?.display_name || row?.user_id || '').trim();
      if (handle && !list.includes(handle)) list.push(handle);
      driveUsersByFileId.set(parsed.driveFileId, list);
    }

    const shareIds = Array.from(
      new Set(
        parsedRows
          .map(({ parsed }) => (parsed.ok && parsed.kind === 'transcript' ? parsed.learnShareId : ''))
          .filter(Boolean),
      ),
    );
    const summariesByShareId = new Map();
    await Promise.all(
      shareIds.map(async (shareId) => {
        const summary = await loadTranscriptSummary(shareId, force, signal);
        if (summary) summariesByShareId.set(shareId, summary);
      }),
    );

    return parsedRows.map(({ row, parsed }) => {
      if (!parsed.ok || parsed.kind === 'none') {
        return {
          ...row,
          proof_kind: 'none',
          drive_file_id: '',
          drive_preview_url: '',
          learn_share_id: '',
          duplicate_with: [],
          transcript_summary: null,
        };
      }
      if (parsed.kind === 'drive') {
        const currentHandle = String(row?.username || row?.display_name || row?.user_id || '').trim();
        const others = (driveUsersByFileId.get(parsed.driveFileId) || []).filter(
          (u) => u && u !== currentHandle,
        );
        return {
          ...row,
          proof_kind: 'drive',
          drive_file_id: parsed.driveFileId,
          drive_preview_url: parsed.previewImageUrl,
          learn_share_id: '',
          duplicate_with: others,
          transcript_summary: null,
        };
      }
      return {
        ...row,
        proof_kind: 'transcript',
        drive_file_id: '',
        drive_preview_url: '',
        learn_share_id: parsed.learnShareId,
        duplicate_with: [],
        transcript_summary: parsed.learnShareId
          ? (summariesByShareId.get(parsed.learnShareId) || null)
          : null,
      };
    });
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

  async function loadTestingPasscode(config, force, signal) {
    if (config.campStage !== 'testing') return '';
    if (!config.url || !config.serviceRoleKey) return config.testingAccessFallback;
    const cached = await cache.getOrLoad(
      'testing-access-pass',
      async () => {
        const service = createServiceClient(config, fetchImpl, signal);
        const rows = await service.rest('camp_access_settings?select=passcode&id=eq.true&limit=1').catch(
          () => [],
        );
        const row = Array.isArray(rows) ? rows[0] : rows;
        const dbPass = String(row?.passcode || '').trim();
        return dbPass || config.testingAccessFallback;
      },
      { ttlMs: 15_000, staleTtlMs: 0, tags: ['testing-access'], force },
    ).catch(() => ({ value: config.testingAccessFallback }));
    return String(cached?.value || config.testingAccessFallback || '').trim();
  }

  async function inspectTestingAccess(config, request, force, signal) {
    if (config.campStage !== 'testing') {
      return { stage: 'hosted', unlocked: true, configured: true };
    }
    const passcode = await loadTestingPasscode(config, force, signal);
    if (!passcode) {
      return { stage: 'testing', unlocked: false, configured: false };
    }
    const cookies = parseCookies(request.headers.get('cookie'));
    const headerToken = String(request.headers.get('x-camp-access-token') || '').trim();
    const unlocked =
      verifyTestingCookie(config, passcode, headerToken) ||
      verifyTestingCookie(config, passcode, cookies[TESTING_COOKIE_NAME]);
    return { stage: 'testing', unlocked, configured: true };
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
    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new BackendError(400, 'Invalid JSON webhook payload.');
    }

    if (
      (event === 'membership' && payload?.action === 'added') ||
      (event === 'organization' && payload?.action === 'member_added')
    ) {
      if (!config.serviceRoleKey) return { ok: true, ignored: true };
      const githubUser = event === 'membership' ? payload?.member : payload?.membership?.user;
      const ghId = Number(githubUser?.id);
      if (!Number.isSafeInteger(ghId) || ghId <= 0) return { ok: true, ignored: true };
      const service = createServiceClient(config, fetchImpl, request.signal);
      const profiles = await service.rest(
        `profiles?select=id,username&github_id=eq.${ghId}&limit=1`,
      ).catch(() => []);
      const profile = Array.isArray(profiles) ? profiles[0] : null;
      if (!profile) return { ok: true, ignored: true };
      const teamSlug = String(payload?.team?.slug || '');
      const assignments = await service.rest(
        `domain_mentors?select=*&user_id=eq.${encodeURIComponent(profile.id)}`,
      ).catch(() => []);
      const targets = (Array.isArray(assignments) ? assignments : []).filter((m) =>
        teamSlug
          ? (m.github_team_slug || teamSlugForDomain(m.domain_id)) === teamSlug
          : m.github_access_state === 'pending'
      );
      if (!targets.length) return { ok: true, ignored: true };
      await Promise.all(
        targets.map((m) =>
          service.rpc('update_mentor_github_access', {
            p_user: m.user_id,
            p_domain: m.domain_id,
            p_team_slug: m.github_team_slug || teamSlugForDomain(m.domain_id),
            p_state: 'active',
            p_repos: Number(m.github_access_repos ?? 0),
            p_error: null,
          }).catch(() => null)
        ),
      );
      cache.invalidateByTag('public');
      cache.invalidateByTag('auth');
      cache.invalidateByTag('user-progress');
      return { ok: true, updated_mentors: targets.length };
    }

    if (event !== 'pull_request') {
      return { ok: true, ignored: true };
    }
    const pr = payload?.pull_request;
    const repo = payload?.repository;
    if (!pr || !repo) {
      return { ok: true, ignored: true };
    }

    const service = createServiceClient(config, fetchImpl, request.signal);
    const repoId = Number(repo.id);
    if (
      ['opened', 'edited', 'reopened', 'labeled'].includes(String(payload?.action || '')) &&
      pr.state === 'open' &&
      hasSlotAllocationLabel(pr)
    ) {
      const matches = Number.isSafeInteger(repoId) && repoId > 0
        ? await service.rest(`domain_slots?select=*&status=eq.open&github_repo_id=eq.${repoId}&limit=1`)
          .catch(() => [])
        : await service.rest(
          `domain_slots?select=*&status=eq.open&repo_owner=eq.${encodeURIComponent(String(repo.owner?.login || ''))}&repo_name=eq.${encodeURIComponent(String(repo.name || ''))}&limit=1`,
        ).catch(() => []);
      const slot = Array.isArray(matches) ? matches[0] : null;
      if (slot && config.githubOrgToken) {
        const enforced = await enforceSingleOpenSlotPrPerDomain({
          service,
          config,
          slot,
          pull: pr,
          fetchImpl,
          signal: request.signal,
        }).catch(() => ({
          closed: false,
          reason: '',
          existing_repo: '',
          existing_pr: null,
          closed_others: [],
        }));
        if (enforced.closed) {
          cache.invalidateByTag('public');
          cache.invalidateByTag('auth');
          cache.invalidateByTag('user-progress');
          return {
            ok: true,
            closed_duplicate_slot_pr: pr.number,
            duplicate_reason: enforced.reason,
            existing_repo: enforced.existing_repo,
            existing_pr: enforced.existing_pr,
            closed_other_slot_prs: enforced.closed_others,
          };
        }
        const labeled = !hasGitHubSlotLabel(pr)
          ? await addPullRequestLabels({
            owner: slot.repo_owner,
            repo: slot.repo_name,
            prNumber: pr.number,
            token: config.githubOrgToken,
            fetchImpl,
            signal: request.signal,
          })
          : false;
        cache.invalidateByTag('public');
        cache.invalidateByTag('auth');
        cache.invalidateByTag('user-progress');
        return {
          ok: true,
          labeled_slot_pr: labeled ? pr.number : null,
          ...(enforced.closed_others.length > 0
            ? { closed_other_slot_prs: enforced.closed_others }
            : {}),
        };
      }
      return { ok: true, ignored: true };
    }

    if (payload?.action !== 'closed' || !pr?.merged) {
      return { ok: true, ignored: true };
    }
    if (hasSlotAllocationLabel(pr)) {
      const matches = Number.isSafeInteger(repoId) && repoId > 0
        ? await service.rest(`domain_slots?select=*&github_repo_id=eq.${repoId}&limit=1`)
        : await service.rest(
          `domain_slots?select=*&repo_owner=eq.${encodeURIComponent(String(repo.owner?.login || ''))}&repo_name=eq.${encodeURIComponent(String(repo.name || ''))}&limit=1`,
        );
      const slot = Array.isArray(matches) ? matches[0] : null;
      if (slot) {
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
    }

    const projectQuery = Number.isSafeInteger(repoId) && repoId > 0
      ? `projects?select=*&status=eq.approved&github_repo_id=eq.${repoId}&limit=1`
      : `projects?select=*&status=eq.approved&repo_owner=eq.${encodeURIComponent(String(repo.owner?.login || ''))}&repo_name=eq.${encodeURIComponent(String(repo.name || ''))}&limit=1`;
    const [matchedProjects, settingsRows] = await Promise.all([
      service.rest(projectQuery).catch(() => []),
      service.rest('camp_settings?select=*&id=eq.true&limit=1').catch(() => []),
    ]);
    const project = Array.isArray(matchedProjects) ? matchedProjects[0] : null;
    const settings = Array.isArray(settingsRows) ? settingsRows[0] : settingsRows;
    if (!project || !settings) {
      return { ok: true, ignored: true };
    }
    let row = null;
    try {
      row = contributionFromPull(pr, project, settings);
    } catch {
      row = null;
    }
    if (!row) {
      return { ok: true, ignored: true };
    }
    await service.rest('pull_requests?on_conflict=github_repo_id,pr_number', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([row]),
    });
    cache.invalidateByTag('public');
    cache.invalidateByTag('leaderboard');
    cache.invalidateByTag('auth');
    cache.invalidateByTag('user-progress');
    return { ok: true, recorded_contribution: row.pr_number, project_id: project.id };
  }

  async function handleRequest(request, runtimeEnv = defaultEnv, ctx = {}) {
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
      headers.set('Access-Control-Allow-Credentials', 'true');
      headers.set(
        'Access-Control-Allow-Headers',
        'authorization, content-type, x-github-provider-token, x-camp-access-token',
      );
      headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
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

    autoSyncScheduler.onRequest(ctx?.waitUntil);

    const force = url.searchParams.get('fresh') === '1';
    const isSecureReq = url.protocol === 'https:' ||
      request.headers.get('x-forwarded-proto') === 'https';
    const isCrossOrigin = Boolean(origin && origin !== requestOrigin);
    const sameSiteFlag = isSecureReq && isCrossOrigin ? 'SameSite=None' : 'SameSite=Lax';

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return json(
        {
          ok: true,
          stage: config.campStage,
          cache: cache.info(),
          sync: autoSyncScheduler.status(),
          judge: cpJudgeScheduler.status(),
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    if (url.pathname === '/api/camp/access') {
      if (request.method === 'GET') {
        const access = await inspectTestingAccess(config, request, force, request.signal);
        return json(access, 200, { 'Cache-Control': 'no-store' });
      }
      if (request.method === 'POST') {
        const rawBody = await request.text();
        if (rawBody.length > 4096) {
          return json({ error: 'Request too large.' }, 413, { 'Cache-Control': 'no-store' });
        }
        let body;
        try {
          body = JSON.parse(rawBody || '{}');
        } catch {
          return json({ error: 'Send a valid JSON request.' }, 400, { 'Cache-Control': 'no-store' });
        }
        if (config.campStage !== 'testing') {
          return json(
            { ok: true, stage: 'hosted', unlocked: true, configured: true },
            200,
            { 'Cache-Control': 'no-store' },
          );
        }
        const expected = await loadTestingPasscode(config, true, request.signal);
        if (!expected) {
          return json(
            {
              error:
                'Testing passcode is not set in Supabase yet (camp_access_settings.passcode).',
              code: 'PASSCODE_NOT_CONFIGURED',
            },
            503,
            { 'Cache-Control': 'no-store' },
          );
        }
        const entered = typeof body?.passcode === 'string' ? body.passcode.trim() : '';
        if (!entered || !timingSafeEqualText(entered, expected)) {
          return json(
            { error: 'Incorrect testing passcode.' },
            403,
            { 'Cache-Control': 'no-store' },
          );
        }
        const cookieVal = signTestingCookie(config, expected);
        const cookieFlags = [
          `${TESTING_COOKIE_NAME}=${encodeURIComponent(cookieVal)}`,
          'Path=/',
          'HttpOnly',
          sameSiteFlag,
          `Max-Age=${Math.floor(TESTING_COOKIE_TTL_MS / 1000)}`,
          ...(isSecureReq ? ['Secure'] : []),
        ].join('; ');
        return json(
          {
            ok: true,
            stage: 'testing',
            unlocked: true,
            configured: true,
            access_token: cookieVal,
          },
          200,
          { 'Cache-Control': 'no-store', 'Set-Cookie': cookieFlags },
        );
      }
      if (request.method === 'DELETE') {
        const clearFlags = [
          `${TESTING_COOKIE_NAME}=`,
          'Path=/',
          'HttpOnly',
          sameSiteFlag,
          'Max-Age=0',
          ...(isSecureReq ? ['Secure'] : []),
        ].join('; ');
        return json(
          { ok: true, stage: config.campStage, unlocked: config.campStage !== 'testing' },
          200,
          { 'Cache-Control': 'no-store', 'Set-Cookie': clearFlags },
        );
      }
    }

    if (!config.url || !config.anonKey) {
      return json(
        { error: 'The caching backend is missing SUPABASE_URL or SUPABASE_ANON_KEY.' },
        503,
        { 'Cache-Control': 'no-store' },
      );
    }

    const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] || '';
    try {
      if (url.pathname === '/api/webhooks/github' && request.method === 'POST') {
        const rawBody = await request.text();
        if (rawBody.length > MAX_WEBHOOK_BYTES) {
          throw new BackendError(413, 'Webhook payload too large.');
        }
        const result = await handleGitHubWebhook(config, request, rawBody);
        return json(result, 200, { 'Cache-Control': 'no-store' });
      }

      if (config.campStage === 'testing') {
        const access = await inspectTestingAccess(config, request, force, request.signal);
        if (!access.unlocked) {
          return json(
            {
              error: access.configured
                ? 'Testing passcode required to access the camp.'
                : 'Testing passcode is not set in Supabase yet (camp_access_settings.passcode).',
              code: 'TESTING_LOCKED',
            },
            401,
            { 'Cache-Control': 'no-store' },
          );
        }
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
          const mentorToken = String(request.headers.get('x-github-provider-token') || '').trim();
          let payload = await callRpc(config, name, args, bearer, request.signal);
          if (name === 'list_review_proposals') {
            payload = await enrichReviewProposals(
              config,
              payload,
              force,
              request.signal,
              mentorToken,
            );
          } else if (name === 'get_admin_overview') {
            const mentorProfiles = Array.isArray(payload?.mentor_profiles) ? payload.mentor_profiles : [];
            const mentorSlots = Array.isArray(payload?.slots) ? payload.slots : [];
            const candidates = (Array.isArray(payload?.mentors) ? payload.mentors : []).map((m) => ({
              ...m,
              username: mentorProfiles.find((u) => u.id === m.user_id)?.username || '',
              slots: mentorSlots.filter((s) => s.domain_id === m.domain_id),
            }));
            if (await syncPendingMentorInvites(config, candidates, force, request.signal)) {
              payload = await callRpc(config, name, args, bearer, request.signal);
            }
            payload = {
              ...payload,
              resource_submissions: await enrichAdminResourceSubmissions(
                payload?.resource_submissions,
                force,
                request.signal,
              ),
            };
          } else if (name === 'get_my_dashboard') {
            const username = String(payload?.summary?.username || '').trim();
            const pendingAssignments = (Array.isArray(payload?.mentor_assignments)
              ? payload.mentor_assignments
              : []
            ).map((m) => ({ ...m, username }));
            const [progress, mentorInviteUpdated] = await Promise.all([
              syncUserGitHubProgress(config, payload, force, request.signal),
              syncPendingMentorInvites(config, pendingAssignments, force, request.signal),
            ]);
            if (progress.syncedAny || mentorInviteUpdated) {
              cache.invalidateByTag('public');
              payload = await callRpc(config, name, args, bearer, request.signal);
            }
            const mentorAssignments = Array.isArray(payload?.mentor_assignments)
              ? payload.mentor_assignments
              : [];
            const mentorDomainSet = new Set(mentorAssignments.map((m) => m.domain_id));
            const mentorSlots = mentorAssignments.flatMap((m) =>
              (Array.isArray(m.slots) ? m.slots : []).map((s) => ({
                ...s,
                domain_id: m.domain_id,
              }))
            );
            const mentoredProjects = [
              ...(Array.isArray(payload?.mentored_projects) ? payload.mentored_projects : []),
            ];
            for (const p of Array.isArray(payload?.projects) ? payload.projects : []) {
              if (
                p.status === 'approved' &&
                (p.source_type === 'mentor_personal' || mentorDomainSet.has(p.domain_id)) &&
                !mentoredProjects.some((existing) => existing.id === p.id)
              ) {
                mentoredProjects.push(p);
              }
            }
            const collected = (mentorSlots.length || mentoredProjects.length)
              ? await collectMentorRepoData(
                config,
                {
                  slots: mentorSlots,
                  projects: mentoredProjects,
                  mentorToken,
                  force,
                  signal: request.signal,
                },
              )
              : { open_prs: [], open_issues: [], token_required_repos: [] };
            payload = {
              ...payload,
              open_slot_prs: progress.open_slot_prs,
              open_contributions: progress.open_contributions,
              mentor_open_prs: collected.open_prs,
              mentor_open_issues: collected.open_issues,
              mentor_token_required_repos: collected.token_required_repos,
            };
          } else if (name === 'get_cp_mentor_queue') {
            cpJudgeScheduler.onRequest(ctx.waitUntil?.bind(ctx));
            const judgeCfg = parseCpJudgeConfig({ ...defaultEnv, ...runtimeEnv });
            payload = {
              ...(payload || {}),
              judge_enabled: Boolean(payload?.judge_enabled ?? judgeCfg.enabled),
              judge_provider: judgeCfg.provider,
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

      if (url.pathname === '/api/camp/inspect-repo' && request.method === 'POST') {
        if (!bearer) {
          throw new BackendError(401, 'Sign in with GitHub to inspect repositories.', '42501');
        }
        const rawBody = await request.text();
        if (rawBody.length > MAX_BODY_BYTES) {
          throw new BackendError(413, 'This request is too large.');
        }
        let body;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new BackendError(400, 'Send a valid JSON request.');
        }
        let repository;
        try {
          repository = parseRepository(String(body?.repo_url || ''));
        } catch (error) {
          throw new BackendError(
            400,
            error instanceof Error ? error.message : 'Enter a valid GitHub repository URL.',
          );
        }
        const mentorToken = String(request.headers.get('x-github-provider-token') || '').trim();
        const isPersonal =
          repository.owner.toLowerCase() !== config.githubOrg.toLowerCase();
        const token = tokenForRepo(config, repository.owner, mentorToken);
        const baseInspectKey =
          `repo-inspect:${repository.owner.toLowerCase()}/${repository.name.toLowerCase()}`;
        const inspectKey = isPersonal && mentorToken
          ? `${baseInspectKey}:u:${await hashToken(mentorToken)}`
          : baseInspectKey;
        const result = await cache.getOrLoad(
          inspectKey,
          () =>
            inspectGitHubRepository({
              owner: repository.owner,
              repo: repository.name,
              token,
              fetchImpl,
              signal: request.signal,
            }),
          {
            ttlMs: 30_000,
            staleTtlMs: isPersonal && mentorToken ? 0 : 30_000,
            tags: isPersonal && mentorToken ? ['user-progress'] : ['public'],
            force,
          },
        );
        return json(result.value, 200, { 'Cache-Control': 'private, no-store' });
      }

      if (url.pathname === '/api/camp/import-cp-problem' && request.method === 'POST') {
        if (!bearer) {
          throw new BackendError(401, 'Sign in with GitHub to import coding problems.', '42501');
        }
        const service = createServiceClient(config, fetchImpl, request.signal);
        const { actor } = await authenticateCampActor({
          config,
          bearer,
          service,
          fetchImpl,
          signal: request.signal,
        });
        await assertCpMentorOrAdmin(service, actor);
        const rawBody = await request.text();
        if (rawBody.length > MAX_BODY_BYTES) {
          throw new BackendError(413, 'This request is too large.');
        }
        let body;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new BackendError(400, 'Send a valid JSON request.');
        }
        let parsedRef;
        try {
          parsedRef = parseExternalProblemRef(body?.platform || 'auto', body?.ref || '');
        } catch (err) {
          throw new BackendError(
            400,
            err instanceof Error ? err.message : 'Enter a valid LeetCode or Codeforces problem reference.',
          );
        }
        const cacheKey = parsedRef.platform === 'codeforces'
          ? `cp-import:cf:${parsedRef.contestId}:${parsedRef.index}`
          : `cp-import:lc:${parsedRef.kind}:${parsedRef.value}`;
        try {
          const cached = await cache.getOrLoad(
            cacheKey,
            () =>
              importExternalCpProblem(body?.platform || 'auto', body?.ref || '', {
                fetchImpl,
                cache,
                signal: request.signal,
              }),
            {
              ttlMs: 300_000,
              staleTtlMs: 300_000,
              tags: ['cp-import'],
              force,
            },
          );
          return json(cached.value, 200, { 'Cache-Control': 'private, no-store' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Could not fetch external problem.';
          throw new BackendError(/not found/i.test(msg) ? 404 : 502, msg);
        }
      }

      if (url.pathname === '/api/camp/upload-cp-screenshot' && request.method === 'POST') {
        if (!bearer) {
          throw new BackendError(401, 'Sign in with GitHub to upload screenshots.', '42501');
        }
        const service = createServiceClient(config, fetchImpl, request.signal);
        const { actor } = await authenticateCampActor({
          config,
          bearer,
          service,
          fetchImpl,
          signal: request.signal,
        });
        const rawBody = await request.text();
        if (rawBody.length > MAX_SCREENSHOT_UPLOAD_BODY_BYTES) {
          throw new BackendError(413, 'Screenshot image is too large (max 3 MB).');
        }
        let body;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new BackendError(400, 'Send a valid JSON upload request.');
        }
        const base64 = typeof body?.content_base64 === 'string'
          ? body.content_base64.replace(/^data:[^;]+;base64,/i, '').trim()
          : '';
        if (!base64) {
          throw new BackendError(400, 'Choose an image file to upload.');
        }
        const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
        if (bytes.length === 0 || bytes.length > MAX_CP_SCREENSHOT_BYTES) {
          throw new BackendError(400, 'Screenshot image must be 3 MB or smaller.');
        }
        const mimeType = detectImageMimeType(bytes);
        const ext = extensionForImageMime(mimeType);
        if (!mimeType || !ext) {
          throw new BackendError(400, 'Only PNG, JPEG, or WebP images are supported.');
        }
        const objectPath = `${actor}/${crypto.randomUUID()}.${ext}`;
        const publicUrl = await uploadCpBucketObject({
          config,
          fetchImpl,
          signal: request.signal,
          bucket: CP_SCREENSHOT_BUCKET,
          objectPath,
          contentType: mimeType,
          bytes,
          allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
          maxBytes: MAX_CP_SCREENSHOT_BYTES,
          errorLabel: 'Could not store screenshot. Please retry.',
        });
        return json(
          {
            url: publicUrl,
            path: objectPath,
            mime_type: mimeType,
            bytes: bytes.length,
          },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }

      if (url.pathname === '/api/camp/upload-cp-editorial' && request.method === 'POST') {
        if (!bearer) {
          throw new BackendError(401, 'Sign in with GitHub to upload editorial PDFs.', '42501');
        }
        const service = createServiceClient(config, fetchImpl, request.signal);
        const { actor } = await authenticateCampActor({
          config,
          bearer,
          service,
          fetchImpl,
          signal: request.signal,
        });
        await assertCpMentorOrAdmin(service, actor);
        const rawBody = await request.text();
        if (rawBody.length > MAX_EDITORIAL_UPLOAD_BODY_BYTES) {
          throw new BackendError(413, 'Editorial PDF is too large (max 15 MB).');
        }
        let body;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new BackendError(400, 'Send a valid JSON upload request.');
        }
        const base64 = typeof body?.content_base64 === 'string'
          ? body.content_base64.replace(/^data:[^;]+;base64,/i, '').trim()
          : '';
        if (!base64) {
          throw new BackendError(400, 'Choose a PDF file to upload.');
        }
        const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
        if (bytes.length === 0 || bytes.length > MAX_CP_EDITORIAL_BYTES) {
          throw new BackendError(400, 'Editorial PDF must be 15 MB or smaller.');
        }
        if (!detectPdfHeader(bytes)) {
          throw new BackendError(400, 'Only valid PDF documents (.pdf) can be uploaded directly.');
        }
        const cleanName = sanitizePdfFilename(body?.filename);
        const objectPath = `${actor}/${crypto.randomUUID()}-${cleanName}`;
        const publicUrl = await uploadCpBucketObject({
          config,
          fetchImpl,
          signal: request.signal,
          bucket: CP_EDITORIAL_BUCKET,
          objectPath,
          contentType: 'application/pdf',
          bytes,
          allowedMimeTypes: ['application/pdf'],
          maxBytes: MAX_CP_EDITORIAL_BYTES,
          errorLabel: 'Could not store editorial PDF. Please retry.',
        });
        return json(
          {
            url: publicUrl,
            path: objectPath,
            file_name: cleanName,
            mime_type: 'application/pdf',
            bytes: bytes.length,
          },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }

      if (url.pathname === '/api/camp/cp-run-samples' && request.method === 'POST') {
        if (!bearer) {
          throw new BackendError(401, 'Sign in with GitHub to test code against samples.', '42501');
        }
        const service = createServiceClient(config, fetchImpl, request.signal);
        const { actor } = await authenticateCampActor({
          config,
          bearer,
          service,
          fetchImpl,
          signal: request.signal,
        });
        const nowTs = Date.now();
        const prevRun = sampleRunCooldownByUser.get(actor) || 0;
        if (nowTs - prevRun < 2_000) {
          throw new BackendError(429, 'Wait 2 seconds before running sample tests again.');
        }
        sampleRunCooldownByUser.set(actor, nowTs);
        if (sampleRunCooldownByUser.size > 500) {
          const cutoff = nowTs - 60_000;
          for (const [k, ts] of sampleRunCooldownByUser.entries()) {
            if (ts < cutoff) sampleRunCooldownByUser.delete(k);
          }
        }

        const rawBody = await request.text();
        if (rawBody.length > 48_000) {
          throw new BackendError(413, 'Source code payload is too large.');
        }
        let body;
        try {
          body = JSON.parse(rawBody);
        } catch {
          throw new BackendError(400, 'Send a valid JSON request.');
        }
        const problemId = String(body?.problem_id || '').trim();
        if (!isUuid(problemId)) {
          throw new BackendError(400, 'Choose a valid coding problem.');
        }
        const language = String(body?.language || '').trim().toLowerCase();
        if (!CP_LANGUAGE_IDS.has(language)) {
          throw new BackendError(400, 'Choose a supported programming language.');
        }
        const sourceCode = typeof body?.source_code === 'string' ? body.source_code : '';
        if (sourceCode.trim().length < 5 || sourceCode.length > 30000) {
          throw new BackendError(400, 'Source code must contain 5–30000 characters.');
        }

        const judgeCfg = parseCpJudgeConfig({ ...defaultEnv, ...runtimeEnv });
        if (!judgeCfg.enabled) {
          throw new BackendError(
            503,
            'Automated code runner is not configured yet (set CP_JUDGE_API_KEY on the backend).',
          );
        }
        const allTests = await cpJudgeScheduler.loadProblemTestCases(service, problemId);
        const visibleSamples = (Array.isArray(allTests) ? allTests : []).filter(
          (tc) => !tc.is_hidden,
        );
        if (visibleSamples.length === 0) {
          throw new BackendError(
            400,
            'This problem does not have visible sample test cases yet.',
          );
        }

        try {
          const result = await executeCodeAgainstTests({
            judgeConfig: judgeCfg,
            keyPool: runtimeEnv?.CP_JUDGE_API_KEY || runtimeEnv?.CP_JUDGE_API_KEYS
              ? undefined
              : cpJudgeScheduler.keyPool,
            language,
            sourceCode,
            testCases: visibleSamples,
            sampleOnly: true,
            fetchImpl,
            signal: request.signal,
          });
          return json(result, 200, { 'Cache-Control': 'private, no-store' });
        } catch (err) {
          const statusCode = Number(err?.status) === 429 ? 429 : 502;
          throw new BackendError(
            statusCode,
            err instanceof Error ? err.message : 'Could not run sample tests.',
          );
        }
      }

      if (url.pathname === '/api/camp/write' && request.method === 'POST') {
        const rawBody = await request.text();
        let parsedWriteAction = '';
        try {
          parsedWriteAction = String(JSON.parse(rawBody)?.action || '');
        } catch {
          parsedWriteAction = '';
        }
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
        cache.invalidateByTag('leaderboard');
        if (
          [
            'upsert_cp_problem',
            'delete_cp_problem',
            'submit_cp_solution',
            'grade_cp_submission',
            'requeue_cp_judge',
            'bulk_finalize_failed_cp',
            'upsert_cp_editorial_resource',
            'delete_cp_editorial_resource',
          ].includes(parsedWriteAction)
        ) {
          cache.invalidateByTag('cp-arena');
          cache.invalidateByTag('cp-test-cases');
        }
        if (['submit_cp_solution', 'requeue_cp_judge'].includes(parsedWriteAction)) {
          cpJudgeScheduler.nudge(ctx?.waitUntil?.bind(ctx));
        }
        return json(result, 200, { 'Cache-Control': 'no-store' });
      }

      return json({ error: 'Not found.' }, 404, { 'Cache-Control': 'no-store' });
    } catch (error) {
      if (
        error instanceof BackendError ||
        error instanceof WriteHttpError ||
        error instanceof GitHubOrgError
      ) {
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
  }

  handleRequest.startAutoSync = () => {
    autoSyncScheduler.start();
    cpJudgeScheduler.start();
  };
  handleRequest.stopAutoSync = () => {
    autoSyncScheduler.stop();
    cpJudgeScheduler.stop();
  };
  handleRequest.syncStatus = () => autoSyncScheduler.status();
  handleRequest.checkAutoSync = (options) => autoSyncScheduler.checkAndSync(options);
  handleRequest.judgeStatus = () => cpJudgeScheduler.status();
  handleRequest.drainCpJudge = (options) => cpJudgeScheduler.drain(options);

  return handleRequest;
}

