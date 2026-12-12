import { createClient } from '@supabase/supabase-js';
import { createServiceClient, reconcileOpenSlots } from '../server/write.mjs';
import { syncRepository } from './repository-sync.mjs';

const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'GH_TOKEN'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Set ${name} in the trusted sync job environment.`);
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const headers = {
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${process.env.GH_TOKEN}`,
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'OpenSourceCodeCamp',
};
const check = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
async function github(path) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers,
    signal: AbortSignal.timeout(20000),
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
}
const started = new Date().toISOString();
const run = check(await db.from('sync_runs').insert({ started_at: started }).select('id').single());
let checked = 0, failed = 0;
try {
  await reconcileOpenSlots({
    config: {
      url: process.env.SUPABASE_URL.replace(/\/+$/, ''),
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      githubOrgToken: process.env.GITHUB_ORG_TOKEN || '',
      githubReadToken: process.env.GH_TOKEN || '',
    },
    service: createServiceClient({
      url: process.env.SUPABASE_URL.replace(/\/+$/, ''),
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    }),
  }).catch((err) => {
    console.warn('Open slot reconciliation skipped:', err instanceof Error ? err.message : err);
  });
  const settings = check(await db.from('camp_settings').select('*').single());
  const projects = check(await db.from('projects').select('*').eq('status', 'approved'));
  for (const project of projects) {
    const ok = await syncRepository({
      project,
      settings,
      started,
      github,
      saveMetadata: async (repository, issues, synced) =>
        check(
          await db.rpc('save_repository_metadata', {
            p_project: project.id,
            p_repository: repository,
            p_open_issues: issues,
            p_synced: synced,
          }),
        ),
      saveContributions: async (rows) =>
        check(
          await db.from('pull_requests').upsert(rows, { onConflict: 'github_repo_id,pr_number' }),
        ),
      complete: async (repository) =>
        check(
          await db.rpc('complete_repository_sync', {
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
        check(await db.from('projects').update(errors).eq('id', project.id));
        console.error(`Project ${project.id}: ${Object.values(errors).join(' ')}`);
      },
    });
    checked++;
    if (!ok) failed++;
  }
  const complete = check(
    await db.rpc('finish_sync_run', {
      p_run: run.id,
      p_started: started,
      p_starts: settings.starts_at,
      p_ends: settings.ends_at,
      p_checked: checked,
      p_failed: failed,
    }),
  );
  console.log(`Sync complete: ${checked} repositories checked; ${failed} need a retry.`);
  if (!complete) {
    console.error('The camp sync is incomplete; check pending projects and retry.');
    process.exitCode = 1;
  }
} catch (error) {
  await db.from('camp_sync_status').update({ last_run_at: new Date().toISOString() }).eq(
    'id',
    true,
  );
  await db.from('sync_runs').update({
    completed_at: new Date().toISOString(),
    status: 'failed',
    projects_checked: checked,
    failed_projects: failed,
  }).eq('id', run.id);
  throw error;
}
