/** Fetch every changed page before advancing a repository checkpoint. */
export async function fetchUpdatedPulls(fetchPage, since, maxPages = 200) {
  const pulls = new Map();
  const threshold = Date.parse(since);
  for (let page = 1; page <= maxPages; page++) {
    const { items, hasNext } = await fetchPage(page);
    if (!Array.isArray(items)) throw new Error('GitHub returned an invalid pull request page.');
    let crossedCheckpoint = false;
    for (const pull of items) {
      if (!Number.isFinite(Date.parse(pull.updated_at))) {
        throw new Error('A pull request has an invalid update timestamp.');
      }
      if (Date.parse(pull.updated_at) < threshold) {
        crossedCheckpoint = true;
        continue;
      }
      pulls.set(pull.number, pull);
    }
    if (!hasNext || crossedCheckpoint) return [...pulls.values()];
    if (!items.length) throw new Error('GitHub pull request pagination was incomplete.');
  }
  throw new Error(
    'Repository backfill exceeded its safe page limit. An organizer must complete the backfill before its checkpoint can advance.',
  );
}
export function contributionFromPull(pull, project, settings) {
  if (!pull.merged_at) return null;
  if (!pull.user || pull.user.type === 'Bot' || pull.user.login?.endsWith('[bot]')) return null;
  const merged = Date.parse(pull.merged_at);
  const starts = Math.max(Date.parse(project.approved_at), Date.parse(settings.starts_at));
  if (!Number.isFinite(merged) || !Number.isFinite(starts)) {
    throw new Error('The camp or merge timestamp is invalid.');
  }
  if (merged < starts || (settings.ends_at && merged > Date.parse(settings.ends_at))) return null;
  if (
    !Number.isSafeInteger(pull.number) || pull.number < 1 || !Number.isSafeInteger(pull.user.id) ||
    pull.user.id < 1 || pull.base?.repo?.id !== project.github_repo_id
  ) throw new Error('Pull request identity did not match the registered repository.');
  if (typeof pull.html_url !== 'string' || !pull.html_url.startsWith('https://github.com/')) {
    throw new Error('GitHub returned an invalid pull request URL.');
  }
  return {
    project_id: project.id,
    github_repo_id: project.github_repo_id,
    pr_number: pull.number,
    github_user_id: pull.user.id,
    author_login: pull.user.login,
    author_avatar: pull.user.avatar_url || '',
    title: String(pull.title).slice(0, 1000),
    html_url: pull.html_url,
    merged_at: pull.merged_at,
  };
}
export function checkpointFor(project, settings) {
  const earliest = Math.max(Date.parse(project.approved_at), Date.parse(settings.starts_at));
  const checkpoint = project.last_synced_at
    ? Date.parse(project.last_synced_at) - 6 * 60 * 60 * 1000
    : earliest;
  return new Date(Math.max(earliest, checkpoint)).toISOString();
}

/** GitHub's issues endpoint also returns PRs. Only issue records count. */
export async function countOpenIssues(fetchPage, enabled = true, maxPages = 200) {
  if (!enabled) return null;
  const ids = new Set();
  for (let page = 1; page <= maxPages; page++) {
    const { items, hasNext } = await fetchPage(page);
    if (!Array.isArray(items)) throw new Error('GitHub returned an invalid issue page.');
    for (const item of items) {
      if (!Number.isSafeInteger(item.id) || item.id <= 0) {
        throw new Error('GitHub returned an invalid issue identity.');
      }
      if (!Object.hasOwn(item, 'pull_request')) ids.add(item.id);
    }
    if (!hasNext) return ids.size;
    if (!items.length) throw new Error('GitHub issue pagination was incomplete.');
  }
  throw new Error('Issue count exceeded its safe page limit. The previous snapshot is retained.');
}
