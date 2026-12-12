import type { Contribution, ContributionSummary, Project } from '../types.ts';

export { parseRepository, safeExternalUrl } from '../../server/validation.mjs';

export function summarize(contributions: Contribution[]): ContributionSummary[] {
  const users = new Map<number, { username: string; prs: Set<string>; projects: Set<string> }>();
  for (const item of contributions) {
    const row = users.get(item.github_user_id) ??
      { username: item.author_login, prs: new Set(), projects: new Set() };
    row.username = item.author_login;
    row.prs.add(`${item.github_repo_id}:${item.pr_number}`);
    row.projects.add(item.project_id);
    users.set(item.github_user_id, row);
  }
  return [...users.entries()].map(([id, row]) => ({
    github_id: id,
    username: row.username,
    merged_prs: row.prs.size,
    projects_count: row.projects.size,
  })).sort((a, b) => b.merged_prs - a.merged_prs || a.username.localeCompare(b.username));
}
export const rankAt = (rows: ContributionSummary[], index: number) =>
  rows.findIndex((row) => row.merged_prs === rows[index].merged_prs) + 1;
export const badgesFor = (summary?: ContributionSummary) => [
  {
    name: 'First block',
    description: 'Your first verified merged pull request.',
    earned: (summary?.merged_prs ?? 0) >= 1,
    icon: 'grass' as const,
  },
  {
    name: 'Getting crafty',
    description: 'Five verified merged pull requests.',
    earned: (summary?.merged_prs ?? 0) >= 5,
    icon: 'pickaxe' as const,
  },
  {
    name: 'World explorer',
    description: 'Contribute to three different projects.',
    earned: (summary?.projects_count ?? 0) >= 3,
    icon: 'compass' as const,
  },
];
export const slotsUsed = (projects: Project[], domainId: string) =>
  projects.filter((project) =>
    project.domain_id === domainId &&
    project.status === 'approved' &&
    project.source_type !== 'mentor_personal'
  ).length;
export const statusLabel = (status: string) =>
  ({
    pending: 'Awaiting review',
    changes_requested: 'Changes requested',
    approved: 'Approved',
    rejected: 'Not approved',
  })[status] ?? status;
export const formatDate = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
