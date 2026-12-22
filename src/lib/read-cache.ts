import type { LeaderboardResult, PageResult, Project, ReadResults } from '../types';
import { isPublicRead } from './camp-api';

interface CacheEntry<T = unknown> {
  data: T;
  storedAt: number;
  freshUntil: number;
  staleUntil: number;
}

export const PUBLIC_TTL_MS = 30_000;
export const PUBLIC_STALE_MS = 300_000;
export const PRIVATE_TTL_MS = 10_000;
export const PRIVATE_STALE_MS = 60_000;
export const FOCUS_COOLDOWN_MS = 30_000;
const MAX_CACHE_ENTRIES = 100;

const entries = new Map<string, CacheEntry>();
const inFlight = new Map<
  string,
  { generation: number; promise: Promise<unknown>; controller: AbortController; subscribers: number }
>();
let fullProjectCatalog: { data: PageResult<Project>; storedAt: number; freshUntil: number } | null = null;
const fullLeaderboards = new Map<
  string,
  { data: LeaderboardResult; storedAt: number; freshUntil: number }
>();
let generation = 0;

function evictIfNeeded() {
  while (entries.size > MAX_CACHE_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

export function buildReadCacheKey(
  name: keyof ReadResults,
  argsKey: string,
  userId?: string,
): string {
  const scope = isPublicRead(name) && name !== 'get_project_details' && name !== 'get_cp_arena'
    ? 'public'
    : `user:${userId || 'anon'}`;
  return `${scope}:${name}:${argsKey}`;
}

export function getCachedRead<N extends keyof ReadResults>(
  key: string,
  now = Date.now(),
): { status: 'fresh' | 'stale' | 'miss'; data: ReadResults[N] | null; storedAt: number } {
  const entry = entries.get(key);
  if (!entry) return { status: 'miss', data: null, storedAt: 0 };
  if (now <= entry.freshUntil) {
    entries.delete(key);
    entries.set(key, entry);
    return { status: 'fresh', data: entry.data as ReadResults[N], storedAt: entry.storedAt };
  }
  if (now <= entry.staleUntil) {
    entries.delete(key);
    entries.set(key, entry);
    return { status: 'stale', data: entry.data as ReadResults[N], storedAt: entry.storedAt };
  }
  entries.delete(key);
  return { status: 'miss', data: null, storedAt: 0 };
}

export function setCachedRead<N extends keyof ReadResults>(
  name: N,
  args: Record<string, unknown>,
  key: string,
  data: ReadResults[N],
  expectedGeneration = generation,
  now = Date.now(),
): void {
  if (expectedGeneration !== generation) return;
  const publicRead = isPublicRead(name);
  const ttlMs = publicRead ? PUBLIC_TTL_MS : PRIVATE_TTL_MS;
  const staleMs = publicRead ? PUBLIC_STALE_MS : PRIVATE_STALE_MS;
  entries.delete(key);
  entries.set(key, {
    data,
    storedAt: now,
    freshUntil: now + ttlMs,
    staleUntil: now + ttlMs + staleMs,
  });
  evictIfNeeded();

  if (name === 'list_projects') {
    const pageResult = data as PageResult<Project>;
    const unfiltered = !args.p_domain && !args.p_search && !args.p_technology &&
      (Number(args.p_page) || 1) === 1;
    if (unfiltered && pageResult.total <= pageResult.items.length) {
      fullProjectCatalog = {
        data: pageResult,
        storedAt: now,
        freshUntil: now + ttlMs,
      };
    }
  } else if (name === 'get_leaderboard') {
    const lb = data as LeaderboardResult;
    const unfiltered = !args.p_search && (Number(args.p_page) || 1) === 1;
    if (unfiltered && lb.total <= lb.items.length) {
      const domainKey = typeof args.p_domain === 'string' && args.p_domain ? args.p_domain : 'all';
      fullLeaderboards.set(domainKey, {
        data: lb,
        storedAt: now,
        freshUntil: now + ttlMs,
      });
    }
  }
}

export function tryLocalReadFilter<N extends keyof ReadResults>(
  name: N,
  args: Record<string, unknown>,
  now = Date.now(),
): { data: ReadResults[N]; storedAt: number } | null {
  if (name === 'list_projects' && fullProjectCatalog && now <= fullProjectCatalog.freshUntil) {
    const catalog = fullProjectCatalog.data;
    const domain = typeof args.p_domain === 'string' && args.p_domain ? args.p_domain : null;
    const tech = typeof args.p_technology === 'string' && args.p_technology
      ? args.p_technology
      : null;
    const search = typeof args.p_search === 'string'
      ? args.p_search.slice(0, 200).toLowerCase()
      : '';
    const page = Math.min(100000, Math.max(1, Math.floor(Number(args.p_page) || 1)));
    const pageSize = Math.min(50, Math.max(1, Math.floor(Number(args.p_page_size) || 25)));

    const filtered = catalog.items.filter((project) => {
      if (domain && project.domain_id !== domain) return false;
      if (tech && !project.tech_stack.includes(tech)) return false;
      if (search) {
        const text = `${project.title} ${project.description} ${project.tech_stack.join(' ')} ${project.help_needed}`
          .toLowerCase();
        if (!text.includes(search)) return false;
      }
      return true;
    });
    const start = (page - 1) * pageSize;
    return {
      data: {
        items: filtered.slice(start, start + pageSize),
        total: filtered.length,
        page,
        page_size: pageSize,
        all_projects: catalog.all_projects ?? catalog.items.length,
        technologies: catalog.technologies,
      } as ReadResults[N],
      storedAt: fullProjectCatalog.storedAt,
    };
  }

  if (name === 'get_leaderboard') {
    const domainKey = typeof args.p_domain === 'string' && args.p_domain ? args.p_domain : 'all';
    const cached = fullLeaderboards.get(domainKey);
    if (cached && now <= cached.freshUntil) {
      const search = typeof args.p_search === 'string'
        ? args.p_search.slice(0, 100).toLowerCase()
        : '';
      const page = Math.min(100000, Math.max(1, Math.floor(Number(args.p_page) || 1)));
      const pageSize = Math.min(50, Math.max(1, Math.floor(Number(args.p_page_size) || 25)));
      const filtered = search
        ? cached.data.items.filter((row) => row.username.toLowerCase().includes(search))
        : cached.data.items;
      const start = (page - 1) * pageSize;
      return {
        data: {
          items: filtered.slice(start, start + pageSize),
          total: filtered.length,
          page,
          page_size: pageSize,
          stats: cached.data.stats,
          sync: cached.data.sync,
        } as ReadResults[N],
        storedAt: cached.storedAt,
      };
    }
  }
  return null;
}

export function subscribeRead<T>(
  key: string,
  loader: (signal: AbortSignal, gen: number) => Promise<T>,
  force = false,
): { promise: Promise<T>; unsubscribe: () => void } {
  const existing = !force ? inFlight.get(key) : undefined;
  if (existing && existing.generation === generation) {
    existing.subscribers++;
    let released = false;
    return {
      promise: existing.promise as Promise<T>,
      unsubscribe: () => {
        if (released) return;
        released = true;
        existing.subscribers--;
        if (existing.subscribers <= 0) {
          existing.controller.abort();
          const current = inFlight.get(key);
          if (current && current.promise === existing.promise) inFlight.delete(key);
        }
      },
    };
  }
  const loadGeneration = generation;
  const controller = new AbortController();
  const entry = {
    generation: loadGeneration,
    controller,
    subscribers: 1,
    promise: Promise.resolve() as Promise<unknown>,
  };
  let rawPromise: Promise<T>;
  try {
    rawPromise = Promise.resolve(loader(controller.signal, loadGeneration));
  } catch (caught) {
    rawPromise = Promise.reject(caught);
  }
  const promise = rawPromise.finally(() => {
    const current = inFlight.get(key);
    if (current && current.promise === promise) inFlight.delete(key);
  });
  entry.promise = promise;
  if (!force) inFlight.set(key, entry);
  let released = false;
  return {
    promise,
    unsubscribe: () => {
      if (released) return;
      released = true;
      entry.subscribers--;
      if (entry.subscribers <= 0) {
        controller.abort();
        const current = inFlight.get(key);
        if (current && current.promise === promise) inFlight.delete(key);
      }
    },
  };
}

export function invalidateCampCache(scope: 'all' | 'private' = 'all'): void {
  generation++;
  if (scope === 'all') {
    entries.clear();
    inFlight.clear();
    fullProjectCatalog = null;
    fullLeaderboards.clear();
    return;
  }
  for (const key of entries.keys()) {
    if (key.startsWith('user:')) entries.delete(key);
  }
  for (const key of inFlight.keys()) {
    if (key.startsWith('user:')) inFlight.delete(key);
  }
}
