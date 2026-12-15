import { syncRepository } from '../scripts/repository-sync.mjs';
import { createServiceClient, reconcileOpenSlots } from './write.mjs';

export const DEFAULT_SYNC_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_CHECK_COOLDOWN_MS = 60 * 1000;
const DEFAULT_STALE_RUNNING_MS = 15 * 60 * 1000;
const RETRY_DELAY_MS = 5 * 60 * 1000;

function createGitHubFetcher(token, fetchImpl = globalThis.fetch) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'OpenSourceCodeCamp',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  return async function github(path) {
    const response = await fetchImpl(`https://api.github.com${path}`, {
      headers,
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      if (response.status === 403 || response.status === 429) {
        throw new Error(
          'GitHub rate limit reached. The next run will retry from the previous checkpoint.',
        );
      }
      if (response.status === 404) throw new Error('Repository is unavailable or no longer public.');
      throw new Error(`GitHub request failed (${response.status}).`);
    }
    return {
      body: await response.json(),
      hasNext: /rel="next"/.test(response.headers.get('link') || ''),
    };
  };
}

export async function runCampSync({
  url,
  serviceRoleKey,
  githubOrgToken = '',
  githubToken = '',
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  warn = console.warn,
  logError = console.error,
}) {
  const baseUrl = String(url || '').replace(/\/+$/, '');
  if (!baseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required to run camp sync.');
  }
  const service = createServiceClient({ url: baseUrl, serviceRoleKey }, fetchImpl);
  const github = createGitHubFetcher(githubToken || githubOrgToken || '', fetchImpl);
  const started = new Date(now()).toISOString();
  const insertedRuns = await service.rest('sync_runs', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ started_at: started }),
  });
  const run = Array.isArray(insertedRuns) ? insertedRuns[0] : insertedRuns;
  if (!run?.id) {
    throw new Error('Could not start a sync run record.');
  }

  let checked = 0;
  let failed = 0;
  try {
    await reconcileOpenSlots({
      config: {
        url: baseUrl,
        serviceRoleKey,
        githubOrgToken,
        githubReadToken: githubToken || githubOrgToken || '',
      },
      service,
      fetchImpl,
    }).catch((err) => {
      warn('Open slot reconciliation skipped:', err instanceof Error ? err.message : err);
    });

    const settingsRows = await service.rest('camp_settings?select=*&id=eq.true&limit=1');
    const settings = Array.isArray(settingsRows) ? settingsRows[0] : settingsRows;
    if (!settings) {
      throw new Error('Camp settings record is missing.');
    }

    const projects = await service.rest('projects?select=*&status=eq.approved');
    for (const project of Array.isArray(projects) ? projects : []) {
      const ok = await syncRepository({
        project,
        settings,
        started,
        github,
        saveMetadata: async (repository, issues, synced) =>
          service.rpc('save_repository_metadata', {
            p_project: project.id,
            p_repository: repository,
            p_open_issues: issues,
            p_synced: synced,
          }),
        saveContributions: async (rows) => {
          if (!rows.length) return null;
          return service.rest('pull_requests?on_conflict=github_repo_id,pr_number', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify(rows),
          });
        },
        complete: async (repository) =>
          Boolean(
            await service.rpc('complete_repository_sync', {
              p_project: project.id,
              p_started: started,
              p_starts: settings.starts_at,
              p_ends: settings.ends_at,
              p_repository: {
                id: repository.id,
                name: repository.name,
                html_url: repository.html_url,
                owner: { id: repository.owner.id, login: repository.owner.login },
              },
            }),
          ),
        recordError: async (errors) => {
          await service.rest(`projects?id=eq.${encodeURIComponent(project.id)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify(errors),
          });
          logError(`Project ${project.id}: ${Object.values(errors).join(' ')}`);
        },
      });
      checked++;
      if (!ok) failed++;
    }

    const complete = Boolean(
      await service.rpc('finish_sync_run', {
        p_run: run.id,
        p_started: started,
        p_starts: settings.starts_at,
        p_ends: settings.ends_at,
        p_checked: checked,
        p_failed: failed,
      }),
    );

    return { ok: complete, checked, failed, runId: run.id };
  } catch (error) {
    const finishedAt = new Date(now()).toISOString();
    await service.rest('camp_sync_status?id=eq.true', {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_run_at: finishedAt }),
    }).catch(() => {});
    await service.rest(`sync_runs?id=eq.${encodeURIComponent(run.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        completed_at: finishedAt,
        status: 'failed',
        projects_checked: checked,
        failed_projects: failed,
      }),
    }).catch(() => {});
    throw error;
  }
}

export function createAutoSyncScheduler({
  config,
  cache,
  fetchImpl = globalThis.fetch,
  enabled = false,
  intervalMs = DEFAULT_SYNC_INTERVAL_MS,
  checkCooldownMs = DEFAULT_CHECK_COOLDOWN_MS,
  staleRunningMs = DEFAULT_STALE_RUNNING_MS,
  now = () => Date.now(),
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  onSync = runCampSync,
  warn = console.warn,
}) {
  let inFlight = null;
  let lastCheckAt = 0;
  let nextRunDueAt = 0;
  let lastRunAt = '';
  let lastCompleteAt = '';
  let lastError = '';
  let timer = null;
  let stopped = false;

  const canRun = () => Boolean(enabled && !stopped && config?.url && config?.serviceRoleKey);

  const scheduleNext = (delayMs) => {
    if (timer) {
      clearTimeoutFn(timer);
      timer = null;
    }
    if (!canRun()) return;
    const bounded = Math.min(intervalMs, Math.max(checkCooldownMs, Math.ceil(delayMs)));
    nextRunDueAt = now() + bounded;
    timer = setTimeoutFn(() => {
      timer = null;
      void checkAndSync({ forceCheck: true });
    }, bounded);
    if (timer && typeof timer.unref === 'function') {
      timer.unref();
    }
  };

  async function checkAndSync({ forceCheck = false } = {}) {
    if (!canRun()) {
      return { started: false, reason: 'disabled' };
    }
    if (inFlight) {
      return inFlight;
    }
    if (!forceCheck && lastCheckAt > 0 && now() - lastCheckAt < checkCooldownMs) {
      return { started: false, reason: 'cooldown' };
    }

    inFlight = (async () => {
      try {
        const service = createServiceClient(config, fetchImpl);
        const [statusRows, activeRuns] = await Promise.all([
          service.rest('camp_sync_status?select=last_run_at,last_complete_sync_at&id=eq.true&limit=1'),
          service.rest('sync_runs?select=id,started_at&status=eq.running&order=started_at.desc&limit=1')
            .catch(() => []),
        ]);
        lastCheckAt = now();
        const statusRow = Array.isArray(statusRows) ? statusRows[0] : statusRows;
        lastRunAt = statusRow?.last_run_at ? String(statusRow.last_run_at) : '';
        lastCompleteAt = statusRow?.last_complete_sync_at
          ? String(statusRow.last_complete_sync_at)
          : '';

        const runningRow = Array.isArray(activeRuns) ? activeRuns[0] : null;
        if (runningRow?.started_at) {
          const runningAge = now() - Date.parse(runningRow.started_at);
          if (Number.isFinite(runningAge) && runningAge >= 0 && runningAge < staleRunningMs) {
            scheduleNext(Math.max(checkCooldownMs, RETRY_DELAY_MS / 2));
            return { started: false, reason: 'running_elsewhere' };
          }
        }

        const parsedLast = lastRunAt ? Date.parse(lastRunAt) : NaN;
        const elapsed = Number.isFinite(parsedLast) ? Math.max(0, now() - parsedLast) : Infinity;
        if (elapsed < intervalMs) {
          const remaining = intervalMs - elapsed;
          scheduleNext(remaining);
          return { started: false, reason: 'fresh', nextInMs: remaining };
        }

        const result = await onSync({
          url: config.url,
          serviceRoleKey: config.serviceRoleKey,
          githubOrgToken: config.githubOrgToken || '',
          githubToken: config.githubReadToken || config.githubOrgToken || '',
          fetchImpl,
          now,
          warn,
        });
        lastError = '';
        lastCheckAt = now();
        lastRunAt = new Date(lastCheckAt).toISOString();
        if (result?.ok) lastCompleteAt = lastRunAt;
        if (cache) {
          cache.invalidateByTag('public');
          cache.invalidateByTag('leaderboard');
          cache.invalidateByTag('auth');
          cache.invalidateByTag('user-progress');
        }
        scheduleNext(intervalMs);
        return { started: true, result };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Background sync failed.';
        lastError = msg;
        lastCheckAt = now();
        warn('Background repository sync failed:', msg);
        scheduleNext(RETRY_DELAY_MS);
        return { started: false, reason: 'error', error: msg };
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  function onRequest(waitUntil) {
    if (!canRun() || inFlight) return;
    if (lastCheckAt > 0 && now() - lastCheckAt < checkCooldownMs) return;
    const promise = checkAndSync();
    if (typeof waitUntil === 'function') {
      waitUntil(promise);
    }
  }

  function start() {
    if (!canRun()) return;
    void checkAndSync({ forceCheck: true });
  }

  function stop() {
    stopped = true;
    if (timer) {
      clearTimeoutFn(timer);
      timer = null;
    }
  }

  function status() {
    return {
      enabled: Boolean(enabled && config?.url && config?.serviceRoleKey),
      intervalMs,
      inProgress: Boolean(inFlight),
      lastCheckAt: lastCheckAt ? new Date(lastCheckAt).toISOString() : null,
      lastRunAt: lastRunAt || null,
      lastCompleteAt: lastCompleteAt || null,
      nextCheckAt: nextRunDueAt ? new Date(nextRunDueAt).toISOString() : null,
      lastError: lastError || null,
    };
  }

  return { start, stop, checkAndSync, onRequest, status };
}
