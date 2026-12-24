import type { AnnouncementCategory, Contribution, ContributionSummary, Project } from '../types.ts';

export const ANNOUNCEMENT_CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  update: 'Update',
  important: 'Important',
  round: 'Round',
  deadline: 'Deadline',
};

import { formatRepoSlugTitle, isGenericCommitTitle } from '../../server/auto-label.mjs';
export { parseRepository, safeExternalUrl } from '../../server/validation.mjs';
export {
  buildGitHubNewFileUrl,
  formatRepoSlugTitle,
  isGenericCommitTitle,
  MENTOR_AUTO_LABEL_WORKFLOW_CONTENT,
  MENTOR_PR_TEMPLATE_CONTENT,
} from '../../server/auto-label.mjs';

export function resolveDisplayProject(project: Pick<Project, 'title' | 'description' | 'repo_owner' | 'repo_name'>) {
  const title = isGenericCommitTitle(project.title)
    ? formatRepoSlugTitle(project.repo_name)
    : project.title;
  const rawDesc = String(project.description || '').trim();
  const description = /^Help needed:\s*Describe where contributors can help/i.test(rawDesc)
    ? `Open-source repository ${project.repo_owner}/${project.repo_name}. Click to view project details, issues, and commits.`
    : rawDesc;
  return { title, description };
}

export function summarize(contributions: Contribution[]): ContributionSummary[] {
  const users = new Map<
    number,
    {
      username: string;
      prs: Map<string, { projectId: string; qualityScore: number | null }>;
      projects: Set<string>;
    }
  >();
  for (const item of contributions) {
    const row = users.get(item.github_user_id) ?? {
      username: item.author_login,
      prs: new Map(),
      projects: new Set(),
    };
    row.username = item.author_login;
    const prKey = `${item.github_repo_id}:${item.pr_number}`;
    const existing = row.prs.get(prKey);
    const score = typeof item.quality_score === 'number' ? item.quality_score : null;
    if (!existing || (score !== null && existing.qualityScore === null)) {
      row.prs.set(prKey, { projectId: item.project_id, qualityScore: score });
    }
    row.projects.add(item.project_id);
    users.set(item.github_user_id, row);
  }
  return [...users.entries()].map(([id, row]) => {
    let qualityScore = 0;
    let scoredPrs = 0;
    for (const entry of row.prs.values()) {
      if (entry.qualityScore !== null) {
        qualityScore += entry.qualityScore;
        scoredPrs += 1;
      }
    }
    const avgQuality = scoredPrs > 0 ? Math.round((qualityScore / scoredPrs) * 10) / 10 : null;
    return {
      github_id: id,
      username: row.username,
      merged_prs: row.prs.size,
      projects_count: row.projects.size,
      quality_score: qualityScore,
      scored_prs: scoredPrs,
      avg_quality: avgQuality,
    };
  }).sort((a, b) =>
    (b.quality_score ?? 0) - (a.quality_score ?? 0) ||
    (b.avg_quality ?? 0) - (a.avg_quality ?? 0) ||
    (b.scored_prs ?? 0) - (a.scored_prs ?? 0) ||
    b.merged_prs - a.merged_prs ||
    a.username.localeCompare(b.username)
  );
}
export const rankAt = (rows: ContributionSummary[], index: number) =>
  rows.findIndex((row) =>
    (row.quality_score ?? 0) === (rows[index].quality_score ?? 0) &&
    (row.avg_quality ?? 0) === (rows[index].avg_quality ?? 0) &&
    (row.scored_prs ?? 0) === (rows[index].scored_prs ?? 0) &&
    row.merged_prs === rows[index].merged_prs
  ) + 1;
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

export {
  CP_LANGUAGES,
  CP_DIFFICULTY_LABELS,
  CP_WEEK1_TOPICS,
  CP_JUDGE_VERDICT_LABELS,
  CP_EDITORIAL_KIND_LABELS,
  MAX_CP_SCREENSHOTS,
  MAX_CP_SCREENSHOT_BYTES,
  MAX_CP_EDITORIAL_BYTES,
  MAX_CP_TEST_CASES,
  MAX_CP_TOPIC_TAGS,
  computeCorrectnessScore,
  normalizeTopicTags,
  normalizeCpTestCases,
  normalizeCpEditorialResourceUrl,
  resolveCpEditorialEmbedUrl,
  resolveCpScreenshotPreviewUrl,
  normalizeCpScreenshotUrls,
} from '../../server/cp-arena.mjs';
