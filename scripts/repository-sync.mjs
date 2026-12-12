import {
  checkpointFor,
  contributionFromPull,
  countOpenIssues,
  fetchUpdatedPulls,
} from './sync-lib.mjs';

/** Each stage commits independently. A metadata failure must not lose valid PR progress. */
export async function syncRepository(
  { project, settings, started, github, saveMetadata, saveContributions, complete, recordError },
) {
  let repository;
  const message = (error) =>
    (error instanceof Error ? error.message : 'Synchronization failed.').slice(0, 500);
  try {
    ({ body: repository } = await github(`/repositories/${project.github_repo_id}`));
    const validOrgSlot = Boolean(project.slot_id) &&
      repository.owner?.type === 'Organization' &&
      String(repository.owner?.login || '').toLowerCase() ===
        String(project.repo_owner || '').toLowerCase();
    const validPersonal = !project.slot_id &&
      repository.owner?.id === project.github_owner_id &&
      repository.owner?.type === 'User';
    if (repository.private || repository.id !== project.github_repo_id || (!validOrgSlot && !validPersonal)) {
      throw new Error('Repository ownership or visibility changed. Organizer review is required.');
    }
  } catch (error) {
    await recordError({ last_sync_error: message(error), metadata_sync_error: message(error) });
    return false;
  }
  const base = `/repos/${encodeURIComponent(repository.owner.login)}/${
    encodeURIComponent(repository.name)
  }`;
  let success = true;
  try {
    if (
      !Number.isSafeInteger(repository.stargazers_count) || repository.stargazers_count < 0 ||
      typeof repository.has_issues !== 'boolean'
    ) throw new Error('GitHub returned incomplete repository metadata.');
    const issues = await countOpenIssues(async (page) => {
      const { body, hasNext } = await github(`${base}/issues?state=open&per_page=100&page=${page}`);
      return { items: body, hasNext };
    }, repository.has_issues);
    await saveMetadata(repository, issues, started);
  } catch (error) {
    success = false;
    await recordError({ metadata_sync_error: message(error) });
  }
  try {
    const pulls = await fetchUpdatedPulls(async (page) => {
      const { body, hasNext } = await github(
        `${base}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`,
      );
      return { items: body, hasNext };
    }, checkpointFor(project, settings));
    const contributions = pulls.map((pull) => contributionFromPull(pull, project, settings)).filter(
      Boolean,
    );
    for (let offset = 0; offset < contributions.length; offset += 100) {
      await saveContributions(contributions.slice(offset, offset + 100));
    }
    const committed = await complete(repository);
    if (!committed) {
      throw new Error(
        'Camp dates changed during this sync. The next run will backfill the new period.',
      );
    }
  } catch (error) {
    success = false;
    await recordError({ last_sync_error: message(error) });
  }
  return success;
}
