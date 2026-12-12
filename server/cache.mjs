/**
 * Bounded in-memory TTL + Stale-While-Revalidate (SWR) cache with
 * singleflight request coalescing and generation-safe invalidation.
 */
export function createCache({ maxEntries = 500, now = () => Date.now() } = {}) {
  /** @type {Map<string, { value: unknown; freshUntil: number; staleUntil: number; tags: Set<string>; generation: number; storedAt: number }>} */
  const store = new Map();
  /** @type {Map<string, { generation: number; promise: Promise<unknown> }>} */
  const inFlight = new Map();
  let generation = 0;
  const stats = {
    hits: 0,
    staleHits: 0,
    misses: 0,
    coalesced: 0,
    invalidations: 0,
  };

  function evictIfNeeded() {
    while (store.size > maxEntries) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  }

  function touch(key, entry) {
    store.delete(key);
    store.set(key, entry);
  }

  function get(key) {
    const entry = store.get(key);
    if (!entry) return { status: "miss", value: undefined, ageMs: 0 };
    const ts = now();
    if (ts <= entry.freshUntil) {
      touch(key, entry);
      return {
        status: "fresh",
        value: entry.value,
        ageMs: ts - entry.storedAt,
      };
    }
    if (ts <= entry.staleUntil) {
      touch(key, entry);
      return {
        status: "stale",
        value: entry.value,
        ageMs: ts - entry.storedAt,
      };
    }
    store.delete(key);
    return { status: "miss", value: undefined, ageMs: 0 };
  }

  function set(
    key,
    value,
    { ttlMs, staleTtlMs = 0, tags = [] } = {},
    expectedGeneration = generation,
  ) {
    if (expectedGeneration !== generation) return;
    const ts = now();
    store.delete(key);
    store.set(key, {
      value,
      storedAt: ts,
      freshUntil: ts + Math.max(0, ttlMs || 0),
      staleUntil: ts + Math.max(0, ttlMs || 0) + Math.max(0, staleTtlMs || 0),
      tags: new Set(tags),
      generation: expectedGeneration,
    });
    evictIfNeeded();
  }

  function startLoad(key, loader, options) {
    const existing = inFlight.get(key);
    if (existing && existing.generation === generation) {
      stats.coalesced++;
      return existing.promise;
    }
    const loadGeneration = generation;
    const promise = Promise.resolve()
      .then(() => loader())
      .then((value) => {
        set(key, value, options, loadGeneration);
        return value;
      })
      .finally(() => {
        const current = inFlight.get(key);
        if (current && current.promise === promise) inFlight.delete(key);
      });
    inFlight.set(key, { generation: loadGeneration, promise });
    return promise;
  }

  async function getOrLoad(
    key,
    loader,
    { ttlMs, staleTtlMs = 0, tags = [], force = false, waitUntil } = {},
  ) {
    if (!force) {
      const cached = get(key);
      if (cached.status === "fresh") {
        stats.hits++;
        return { value: cached.value, cache: "HIT" };
      }
      if (cached.status === "stale") {
        stats.staleHits++;
        const refresh = startLoad(key, loader, {
          ttlMs,
          staleTtlMs,
          tags,
        }).catch(() => {});
        if (typeof waitUntil === "function") waitUntil(refresh);
        return { value: cached.value, cache: "STALE" };
      }
    }
    stats.misses++;
    const value = await startLoad(key, loader, { ttlMs, staleTtlMs, tags });
    return { value, cache: force ? "BYPASS" : "MISS" };
  }

  function invalidateByTag(tag) {
    generation++;
    stats.invalidations++;
    for (const [key, entry] of store.entries()) {
      if (entry.tags.has(tag)) store.delete(key);
    }
    inFlight.clear();
  }

  function invalidateByPrefix(prefix) {
    generation++;
    stats.invalidations++;
    for (const key of store.keys()) {
      if (key.startsWith(prefix)) store.delete(key);
    }
    for (const key of inFlight.keys()) {
      if (key.startsWith(prefix)) inFlight.delete(key);
    }
  }

  function clear() {
    generation++;
    stats.invalidations++;
    store.clear();
    inFlight.clear();
  }

  function info() {
    return {
      entries: store.size,
      inFlight: inFlight.size,
      ...stats,
    };
  }

  return {
    get,
    set,
    getOrLoad,
    invalidateByTag,
    invalidateByPrefix,
    clear,
    info,
  };
}
