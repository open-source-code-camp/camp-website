import { createClient } from '@supabase/supabase-js';
import { checkpointFor, contributionFromPull, fetchUpdatedPulls } from './sync-lib.mjs';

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
  const settings = check(await db.from('camp_settings').select('*').single());
  const projects = check(await db.from('projects').select('*').eq('status', 'approved'));
  for (const project of projects) {
    try {
      const { body: repository } = await github(`/repositories/${project.github_repo_id}`);
      if (
        repository.private || repository.id !== project.github_repo_id ||
        repository.owner?.id !== project.github_owner_id || repository.owner?.type !== 'User'
      ) {
        throw new Error(
          'Repository ownership or visibility changed. Organizer review is required.',
        );
      }
      const path = `/repos/${encodeURIComponent(repository.owner.login)}/${
        encodeURIComponent(repository.name)
      }/pulls`;
      const pulls = await fetchUpdatedPulls(async (page) => {
        const { body, hasNext } = await github(
          `${path}?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`,
        );
        return { items: body, hasNext };
      }, checkpointFor(project, settings));
      const contributions = pulls.map((pull) => contributionFromPull(pull, project, settings))
        .filter(Boolean);
      // Commit pages in bounded batches; replays upsert the same immutable repository/PR key.
      for (let offset = 0; offset < contributions.length; offset += 100) {
        check(
          await db.from('pull_requests').upsert(contributions.slice(offset, offset + 100), {
            onConflict: 'github_repo_id,pr_number',
          }),
        );
      }
      // Only advance after every page and database write succeeded. An overlapping
      // look-back recovers eventual consistency and updates around the last run.
      const committed = check(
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
      );
      if (!committed) {
        throw new Error(
          'Camp dates changed during this sync. The next run will backfill the new period.',
        );
      }
      checked++;
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : 'Synchronization failed.';
      check(
        await db.from('projects').update({ last_sync_error: message.slice(0, 500) }).eq(
          'id',
          project.id,
        ),
      );
      console.error(`Project ${project.id}: ${message}`);
    }
  }
  check(
    await db.from('sync_runs').update({
      completed_at: new Date().toISOString(),
      status: failed ? checked ? 'partial' : 'failed' : 'success',
      projects_checked: checked,
      failed_projects: failed,
    }).eq('id', run.id),
  );
  console.log(`Sync complete: ${checked} repositories checked; ${failed} need a retry.`);
  if (failed) process.exitCode = 1;
} catch (error) {
  await db.from('sync_runs').update({
    completed_at: new Date().toISOString(),
    status: 'failed',
    projects_checked: checked,
    failed_projects: failed,
  }).eq('id', run.id);
  throw error;
}
