import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  analyzeDomainSlotPrConflicts,
  AUTO_LABEL_WORKFLOW_CONTENT,
  formatRepoSlugTitle,
  hasGitHubSlotLabel,
  hasSlotAllocationLabel,
  parseProposalFromPull,
  SLOT_ALLOCATION_LABEL,
  SLOT_PR_TEMPLATE_CONTENT,
  slotAuthorKey,
} from './auto-label.mjs';
import { safeExternalUrl } from './validation.mjs';

export {
  analyzeDomainSlotPrConflicts,
  AUTO_LABEL_WORKFLOW_CONTENT,
  hasGitHubSlotLabel,
  hasSlotAllocationLabel,
  parseProposalFromPull,
  SLOT_ALLOCATION_LABEL,
  SLOT_PR_TEMPLATE_CONTENT,
  slotAuthorKey,
};

export class GitHubOrgError extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchGitHubWithPublicFallback({
  url,
  token = '',
  accept = '',
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const reqSignal = signal ?? AbortSignal.timeout(10_000);
  const makeHeaders = (authToken) => ({
    ...ghHeaders(authToken),
    ...(accept ? { Accept: accept } : {}),
  });
  let res = await fetchImpl(url, { headers: makeHeaders(token), signal: reqSignal });
  if (token && (res.status === 401 || res.status === 403 || res.status === 404)) {
    const publicRes = await fetchImpl(url, { headers: makeHeaders(''), signal: reqSignal }).catch(
      () => null,
    );
    if (publicRes && publicRes.ok) return publicRes;
  }
  return res;
}

function ghHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'OpenSourceCodeCamp',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

async function upsertRepoFile({
  org,
  repoName,
  path,
  message,
  textContent,
  token,
  overwrite = false,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(org)}/${encodeURIComponent(repoName)}/contents/${encodedPath}`;
  let existingSha = '';
  if (overwrite) {
    const existingRes = await fetchImpl(endpoint, {
      headers: ghHeaders(token),
      signal: signal ?? AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (existingRes?.ok) {
      const existing = await readJson(existingRes);
      existingSha = String(existing?.sha || '');
      if (typeof existing?.content === 'string') {
        const currentText = Buffer.from(existing.content.replace(/\s+/g, ''), 'base64').toString('utf8');
        if (currentText.trim() === textContent.trim()) {
          return { ok: true, skipped: true };
        }
      }
    }
  }
  const res = await fetchImpl(endpoint, {
    method: 'PUT',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      content: Buffer.from(textContent).toString('base64'),
      ...(existingSha ? { sha: existingSha } : {}),
    }),
    signal: signal ?? AbortSignal.timeout(10_000),
  }).catch((err) => ({ ok: false, status: 0, error: err }));

  if (res.ok) return { ok: true };
  if (res.status === 422 && !overwrite) return { ok: true, skipped: true };
  const body = res instanceof Response ? await readJson(res).catch(() => null) : null;
  return {
    ok: false,
    status: Number(res?.status || 0),
    error: body?.message || `Failed to update ${path} (${res?.status || 'network'}).`,
  };
}

export async function ensureSlotRepoFiles({
  org,
  repoName,
  token,
  overwrite = false,
  template = true,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !org || !repoName) {
    return { templateSynced: false, workflowSynced: false, warning: '' };
  }
  let templateRes = { ok: false };
  if (template) {
    // Ensure the slot-allocation label exists (ignore 422 if already created).
    await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(org)}/${encodeURIComponent(repoName)}/labels`,
      {
        method: 'POST',
        headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: SLOT_ALLOCATION_LABEL,
          color: '1f883d',
          description: 'Proposal PR competing to book this camp slot and become maintainer',
        }),
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    ).catch(() => {});

    templateRes = await upsertRepoFile({
      org,
      repoName,
      path: '.github/PULL_REQUEST_TEMPLATE.md',
      message: 'Update slot allocation pull request template',
      textContent: SLOT_PR_TEMPLATE_CONTENT,
      token,
      overwrite,
      fetchImpl,
      signal,
    });
  }

  const workflowRes = await upsertRepoFile({
    org,
    repoName,
    path: '.github/workflows/auto-label-slot.yml',
    message: 'Update dynamic auto-label workflow for PRs',
    textContent: AUTO_LABEL_WORKFLOW_CONTENT,
    token,
    overwrite,
    fetchImpl,
    signal,
  });

  return {
    templateSynced: Boolean(templateRes.ok),
    workflowSynced: workflowRes.ok,
    warning: !workflowRes.ok
      ? `Add "Workflows: Read and write" permission to GITHUB_ORG_TOKEN to auto-push .github/workflows/auto-label-slot.yml (${workflowRes.error}). Fork PRs checking [x] slot-allocation still work inside OSCC.`
      : '',
  };
}

export async function addPullRequestLabels({
  owner,
  repo,
  prNumber,
  labels = [SLOT_ALLOCATION_LABEL],
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !owner || !repo || !prNumber || !labels?.length) return false;
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${prNumber}/labels`,
    {
      method: 'POST',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ labels }),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  ).catch(() => null);
  return Boolean(res?.ok);
}

export async function createOrGetSlotRepo({
  org,
  token,
  domainId,
  slotNumber,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token) {
    throw new GitHubOrgError(503, 'GITHUB_ORG_TOKEN is required to provision slot repositories.');
  }
  const repoName = `${domainId}-slot-${slotNumber}`;
  let repo = null;
  const createRes = await fetchImpl(`https://api.github.com/orgs/${encodeURIComponent(org)}/repos`, {
    method: 'POST',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: repoName,
      description: `Open Source Code Camp ${domainId} slot #${slotNumber}. Open a '${SLOT_ALLOCATION_LABEL}' PR to claim maintainer access.`,
      private: false,
      auto_init: true,
    }),
    signal: signal ?? AbortSignal.timeout(12_000),
  });
  if (createRes.ok) {
    repo = await readJson(createRes);
  } else if (createRes.status === 422) {
    const getRes = await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(org)}/${encodeURIComponent(repoName)}`,
      { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
    );
    if (!getRes.ok) {
      throw new GitHubOrgError(502, `Could not inspect existing slot repo ${org}/${repoName}.`);
    }
    repo = await readJson(getRes);
  } else {
    const errBody = await readJson(createRes);
    throw new GitHubOrgError(
      createRes.status >= 500 ? 502 : createRes.status,
      errBody?.message || `Failed to create slot repo ${org}/${repoName}.`,
    );
  }

  await ensureSlotRepoFiles({ org, repoName, token, overwrite: false, fetchImpl, signal });

  return {
    id: repo.id,
    name: repo.name || repoName,
    owner: repo.owner?.login || org,
    html_url: repo.html_url || `https://github.com/${org}/${repoName}`,
  };
}

export async function listSlotPullRequestsStatus({
  owner,
  repo,
  token,
  state = 'open',
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=${encodeURIComponent(state)}&sort=created&direction=asc&per_page=50`;
  const res = await fetchGitHubWithPublicFallback({ url, token, fetchImpl, signal });
  if (!res.ok) {
    const body = await readJson(res);
    return {
      ok: false,
      status: res.status,
      needsToken: res.status === 401 || res.status === 403 || res.status === 404,
      error: body?.message || `GitHub pull request lookup failed (${res.status}).`,
      items: [],
    };
  }
  const data = await readJson(res);
  return { ok: true, status: res.status, needsToken: false, items: Array.isArray(data) ? data : [] };
}

export async function listSlotPullRequests(options) {
  const result = await listSlotPullRequestsStatus(options);
  return result.items;
}

export async function listRepoOpenIssuesStatus({
  owner,
  repo,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?state=open&per_page=25`;
  const res = await fetchGitHubWithPublicFallback({ url, token, fetchImpl, signal });
  if (!res.ok) {
    const body = await readJson(res);
    return {
      ok: false,
      status: res.status,
      needsToken: res.status === 401 || res.status === 403 || res.status === 404,
      error: body?.message || `GitHub issue lookup failed (${res.status}).`,
      items: [],
    };
  }
  const data = await readJson(res);
  const items = (Array.isArray(data) ? data : []).filter(
    (item) => item && !item.pull_request && Number(item.number) > 0,
  );
  return { ok: true, status: res.status, needsToken: false, items };
}

export async function getPullRequest({
  owner,
  repo,
  prNumber,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  if (!res.ok) {
    throw new GitHubOrgError(
      res.status === 404 ? 404 : 502,
      `Pull request #${prNumber} was not found on ${owner}/${repo}.`,
    );
  }
  return readJson(res);
}

export async function mergePullRequest({
  owner,
  repo,
  prNumber,
  commitTitle,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token) {
    throw new GitHubOrgError(503, 'GITHUB_ORG_TOKEN is required to merge slot pull requests.');
  }
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}/merge`,
    {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merge_method: 'squash',
        commit_title: commitTitle || `Book camp slot via PR #${prNumber}`,
      }),
      signal: signal ?? AbortSignal.timeout(12_000),
    },
  );
  if (!res.ok) {
    const body = await readJson(res);
    throw new GitHubOrgError(
      res.status === 409 || res.status === 405 ? 409 : 502,
      body?.message || `Could not merge PR #${prNumber}.`,
    );
  }
  return readJson(res);
}

export async function setRepoCollaborator({
  owner,
  repo,
  username,
  permission,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !username) {
    return { ok: false, state: 'failed', status: 0, error: 'Missing token or username.' };
  }
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators/${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ permission }),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) {
    const body = await readJson(res);
    return {
      ok: false,
      state: 'failed',
      status: res.status,
      error: body?.message || `GitHub collaborator request failed (${res.status}).`,
    };
  }
  return {
    ok: true,
    state: res.status === 204 ? 'active' : 'pending',
    status: res.status,
  };
}

export async function grantMaintainerAccess(opts) {
  const result = await setRepoCollaborator({ ...opts, permission: 'maintain' });
  return result.ok;
}

export async function grantRepoWriteCollaborator(opts) {
  return setRepoCollaborator({ ...opts, permission: 'push' });
}

export async function removeRepoCollaborator({
  owner,
  repo,
  username,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !username) return false;
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators/${encodeURIComponent(username)}`,
    {
      method: 'DELETE',
      headers: ghHeaders(token),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  );
  return res.ok || res.status === 404;
}

const DOMAIN_TEAM_META = {
  'web-dev': {
    slug: 'web-game-dev-mentors',
    name: 'Web-Game-Dev-Mentors',
    description: 'Responsible for reviewing Web & Game Development project proposals and mentoring participants.',
    legacySlugs: ['web-dev-mentors', 'game-dev-mentors'],
  },
  'cp-dsa': {
    slug: 'cp-dsa-mentors',
    name: 'CP-DSA-Mentors',
    description: 'Responsible for reviewing CP & DSA project proposals and mentoring participants.',
    legacySlugs: [],
  },
  'ai-ml': {
    slug: 'ai-ml-mentors',
    name: 'AI-ML-Mentors',
    description: 'Responsible for reviewing AI & Machine Learning project proposals and mentoring participants.',
    legacySlugs: [],
  },
};

function teamMetaForDomain(domainId) {
  return DOMAIN_TEAM_META[domainId] || {
    slug: `${domainId}-mentors`,
    name: `${domainId}-mentors`,
    description: `Domain mentors for ${domainId} repositories with write access.`,
    legacySlugs: [],
  };
}

export function teamSlugForDomain(domainId) {
  return teamMetaForDomain(domainId).slug;
}

export async function ensureDomainMentorTeam({
  org,
  token,
  domainId,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const meta = teamMetaForDomain(domainId);
  const slug = meta.slug;
  if (!token || !org) {
    return { ok: false, slug, status: 0, error: 'GITHUB_ORG_TOKEN is not configured.' };
  }
  const existing = await fetchImpl(
    `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(slug)}`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  if (existing.ok) {
    const team = await readJson(existing);
    if (team?.name && team.name !== meta.name) {
      const renamed = await fetchImpl(
        `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(slug)}`,
        {
          method: 'PATCH',
          headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: meta.name,
            description: meta.description,
          }),
          signal: signal ?? AbortSignal.timeout(10_000),
        },
      ).catch(() => null);
      if (renamed?.ok) {
        const patched = await readJson(renamed);
        return { ok: true, slug: patched?.slug || slug };
      }
    }
    return { ok: true, slug: team?.slug || slug };
  }
  if (existing.status !== 404) {
    const body = await readJson(existing);
    return {
      ok: false,
      slug,
      status: existing.status,
      error: body?.message || `Could not inspect org team ${slug} (${existing.status}).`,
    };
  }
  for (const legacySlug of meta.legacySlugs) {
    const legacy = await fetchImpl(
      `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(legacySlug)}`,
      { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
    );
    if (!legacy.ok) continue;
    const renamed = await fetchImpl(
      `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(legacySlug)}`,
      {
        method: 'PATCH',
        headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: meta.name,
          description: meta.description,
        }),
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    );
    if (renamed.ok) {
      const patched = await readJson(renamed);
      return { ok: true, slug: patched?.slug || slug };
    }
    const patchErr = await readJson(renamed);
    return {
      ok: false,
      slug,
      status: renamed.status,
      error: patchErr?.message || `Could not rename org team ${legacySlug} to ${meta.name} (${renamed.status}).`,
    };
  }
  const created = await fetchImpl(`https://api.github.com/orgs/${encodeURIComponent(org)}/teams`, {
    method: 'POST',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: meta.name,
      description: meta.description,
      privacy: 'closed',
    }),
    signal: signal ?? AbortSignal.timeout(10_000),
  });
  if (created.ok) {
    const team = await readJson(created);
    return { ok: true, slug: team?.slug || slug };
  }
  const errBody = await readJson(created);
  return {
    ok: false,
    slug,
    status: created.status,
    error: errBody?.message || `Could not create org team ${slug} (${created.status}).`,
  };
}

export async function addUserToOrgTeam({
  org,
  teamSlug,
  username,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !org || !teamSlug || !username) {
    return { ok: false, state: 'failed', status: 0, error: 'Missing org team parameters.' };
  }
  const res = await fetchImpl(
    `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(teamSlug)}/memberships/${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'member' }),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  );
  const body = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      state: 'failed',
      status: res.status,
      error: body?.message || `Team membership failed (${res.status}).`,
    };
  }
  return {
    ok: true,
    state: body?.state === 'active' ? 'active' : 'pending',
    status: res.status,
  };
}

export async function removeUserFromOrgTeam({
  org,
  teamSlug,
  username,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !org || !teamSlug || !username) return false;
  const res = await fetchImpl(
    `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(teamSlug)}/memberships/${encodeURIComponent(username)}`,
    {
      method: 'DELETE',
      headers: ghHeaders(token),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  );
  return res.ok || res.status === 404;
}

export async function grantTeamRepoWriteAccess({
  org,
  teamSlug,
  owner,
  repo,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !org || !teamSlug) return false;
  const res = await fetchImpl(
    `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(teamSlug)}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ permission: 'push' }),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  );
  return res.ok;
}

export async function closePullRequest({
  owner,
  repo,
  prNumber,
  comment = '',
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !owner || !repo || !prNumber) return false;
  if (comment) {
    await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${prNumber}/comments`,
      {
        method: 'POST',
        headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: comment }),
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    ).catch(() => {});
  }
  const closeRes = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${prNumber}`,
    {
      method: 'PATCH',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: 'closed' }),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  ).catch(() => null);
  return Boolean(closeRes?.ok);
}

/**
 * Closes ONLY competing open PRs carrying the `slot-allocation` label.
 * Non-slot-allocation PRs remain open for the newly appointed maintainer.
 */
export async function closeCompetingSlotPullRequests({
  owner,
  repo,
  winningPrNumber,
  winnerLogin,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token) return [];
  const openPulls = await listSlotPullRequests({
    owner,
    repo,
    token,
    state: 'open',
    fetchImpl,
    signal,
  });
  const competing = openPulls.filter(
    (pr) => pr.number !== winningPrNumber && hasSlotAllocationLabel(pr),
  );
  const closed = [];
  for (const pr of competing) {
    const ok = await closePullRequest({
      owner,
      repo,
      prNumber: pr.number,
      comment: `This slot has been booked by @${winnerLogin} (PR #${winningPrNumber}), so this \`${SLOT_ALLOCATION_LABEL}\` proposal PR is now closed. Non-slot PRs remain open for the new maintainer!`,
      token,
      fetchImpl,
      signal,
    });
    if (ok) closed.push(pr.number);
  }
  return closed;
}

function buildDuplicateSlotCloseComment({
  authorLogin,
  domainId,
  reason,
  primaryRepo,
  primaryPrNumber,
  booked = false,
}) {
  const mention = authorLogin ? `@${authorLogin}, you` : 'You';
  if (booked) {
    return `Congrats ${mention} were assigned **${primaryRepo}** (PR #${primaryPrNumber}) in \`${domainId}\`, so this duplicate \`${SLOT_ALLOCATION_LABEL}\` proposal is now closed.`;
  }
  if (reason === 'already_booked_domain') {
    return `${mention} have already booked **${primaryRepo}** (PR #${primaryPrNumber}) in the \`${domainId}\` domain. Each contributor can hold at most one slot per domain, so this \`${SLOT_ALLOCATION_LABEL}\` PR has been automatically closed.`;
  }
  return `${mention} already have an open \`${SLOT_ALLOCATION_LABEL}\` PR in the \`${domainId}\` domain (**${primaryRepo} #${primaryPrNumber}**). Each contributor can keep only one open \`${SLOT_ALLOCATION_LABEL}\` PR per domain at a time — close your existing slot PR first if you want to apply here instead.`;
}

/**
 * Enforces the 1-open-slot-PR-per-domain rule for an incoming/edited `slot-allocation` PR.
 * Closes the incoming PR if the contributor already holds a booked slot or has an earlier
 * open `slot-allocation` PR in the same domain, and closes any newer duplicates found.
 */
export async function enforceSingleOpenSlotPrPerDomain({
  service,
  config,
  slot,
  pull,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!service || !config?.githubOrgToken || !slot?.id || !slot?.domain_id || slot.status !== 'open') {
    return { closed: false, reason: '', existing_repo: '', existing_pr: null, closed_others: [] };
  }
  if (!pull?.number || !hasSlotAllocationLabel(pull)) {
    return { closed: false, reason: '', existing_repo: '', existing_pr: null, closed_others: [] };
  }
  const authorKey = slotAuthorKey(pull.user?.id, pull.user?.login);
  const authorLogin = String(pull.user?.login || '');
  if (!authorKey) {
    return { closed: false, reason: '', existing_repo: '', existing_pr: null, closed_others: [] };
  }

  const domainSlots = await service.rest(
    `domain_slots?select=id,domain_id,slot_number,repo_owner,repo_name,status,booked_by_github_id,booked_by_login,booked_pr_number&domain_id=eq.${encodeURIComponent(slot.domain_id)}&order=slot_number`,
  ).catch(() => []);
  if (!Array.isArray(domainSlots) || domainSlots.length === 0) {
    return { closed: false, reason: '', existing_repo: '', existing_pr: null, closed_others: [] };
  }

  const otherOpenSlots = domainSlots.filter((s) => s.status === 'open' && s.id !== slot.id);
  const readToken = config.githubOrgToken || config.githubReadToken;
  const openPrsBySlotId = new Map([[slot.id, [pull]]]);
  await Promise.all(
    otherOpenSlots.map(async (other) => {
      const pulls = await listSlotPullRequests({
        owner: other.repo_owner,
        repo: other.repo_name,
        token: readToken,
        state: 'open',
        fetchImpl,
        signal,
      }).catch(() => []);
      openPrsBySlotId.set(other.id, pulls);
    }),
  );

  const conflicts = analyzeDomainSlotPrConflicts({ domainSlots, openPrsBySlotId });
  const incomingConflict = conflicts.get(`${slot.id}:${pull.number}`);
  const closed_others = [];

  for (const other of otherOpenSlots) {
    for (const otherPr of openPrsBySlotId.get(other.id) || []) {
      if (slotAuthorKey(otherPr.user?.id, otherPr.user?.login) !== authorKey) continue;
      const otherConflict = conflicts.get(`${other.id}:${otherPr.number}`);
      if (otherConflict && (otherConflict.kind === 'already_booked' || otherConflict.kind === 'duplicate_open')) {
        const ok = await closePullRequest({
          owner: other.repo_owner,
          repo: other.repo_name,
          prNumber: otherPr.number,
          comment: buildDuplicateSlotCloseComment({
            authorLogin: otherPr.user?.login || authorLogin,
            domainId: slot.domain_id,
            reason: otherConflict.kind === 'already_booked' ? 'already_booked_domain' : 'duplicate_open_slot_pr',
            primaryRepo: otherConflict.primary_repo,
            primaryPrNumber: otherConflict.primary_pr_number,
          }),
          token: config.githubOrgToken,
          fetchImpl,
          signal,
        });
        if (ok) closed_others.push({ repo_name: other.repo_name, pr_number: otherPr.number });
      }
    }
  }

  if (incomingConflict && (incomingConflict.kind === 'already_booked' || incomingConflict.kind === 'duplicate_open')) {
    const reason = incomingConflict.kind === 'already_booked'
      ? 'already_booked_domain'
      : 'duplicate_open_slot_pr';
    const closed = await closePullRequest({
      owner: slot.repo_owner,
      repo: slot.repo_name,
      prNumber: pull.number,
      comment: buildDuplicateSlotCloseComment({
        authorLogin,
        domainId: slot.domain_id,
        reason,
        primaryRepo: incomingConflict.primary_repo,
        primaryPrNumber: incomingConflict.primary_pr_number,
      }),
      token: config.githubOrgToken,
      fetchImpl,
      signal,
    });
    if (closed) {
      return {
        closed: true,
        reason,
        existing_repo: incomingConflict.primary_repo,
        existing_pr: incomingConflict.primary_pr_number,
        closed_others,
      };
    }
  }

  return { closed: false, reason: '', existing_repo: '', existing_pr: null, closed_others };
}

/**
 * Closes any remaining open `slot-allocation` PRs opened by the slot winner
 * across other open slots in the same domain once a slot has been booked.
 */
export async function closeAuthorOtherOpenSlotPullRequestsInDomain({
  service,
  config,
  slot,
  winningPrNumber,
  authorGithubId,
  authorLogin,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!service || !config?.githubOrgToken || !slot?.domain_id) return [];
  const authorKey = slotAuthorKey(authorGithubId, authorLogin);
  if (!authorKey) return [];

  const otherOpenSlots = await service.rest(
    `domain_slots?select=id,domain_id,slot_number,repo_owner,repo_name,status&domain_id=eq.${encodeURIComponent(slot.domain_id)}&status=eq.open&id=neq.${encodeURIComponent(slot.id)}`,
  ).catch(() => []);
  if (!Array.isArray(otherOpenSlots) || otherOpenSlots.length === 0) return [];

  const closed = [];
  await Promise.all(
    otherOpenSlots.map(async (other) => {
      const pulls = await listSlotPullRequests({
        owner: other.repo_owner,
        repo: other.repo_name,
        token: config.githubOrgToken,
        state: 'open',
        fetchImpl,
        signal,
      }).catch(() => []);
      for (const pr of pulls) {
        if (!hasSlotAllocationLabel(pr)) continue;
        if (slotAuthorKey(pr.user?.id, pr.user?.login) !== authorKey) continue;
        const ok = await closePullRequest({
          owner: other.repo_owner,
          repo: other.repo_name,
          prNumber: pr.number,
          comment: buildDuplicateSlotCloseComment({
            authorLogin: pr.user?.login || authorLogin,
            domainId: slot.domain_id,
            primaryRepo: slot.repo_name,
            primaryPrNumber: winningPrNumber,
            booked: true,
          }),
          token: config.githubOrgToken,
          fetchImpl,
          signal,
        });
        if (ok) closed.push({ repo_name: other.repo_name, pr_number: pr.number });
      }
    }),
  );
  return closed;
}

/**
 * Closes any duplicate open `slot-allocation` PRs across open slots in the given slots list
 * (either because the author already booked a slot in that domain, or opened >1 slot PR in it).
 */
export async function cleanupDuplicateOpenSlotPullRequests({
  domainSlots = [],
  config,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!config?.githubOrgToken || !Array.isArray(domainSlots) || domainSlots.length === 0) {
    return [];
  }
  const openSlots = domainSlots.filter((s) => s?.status === 'open' && s.repo_owner && s.repo_name);
  if (openSlots.length === 0) return [];

  const openPrsBySlotId = new Map();
  await Promise.all(
    openSlots.map(async (slot) => {
      const pulls = await listSlotPullRequests({
        owner: slot.repo_owner,
        repo: slot.repo_name,
        token: config.githubOrgToken,
        state: 'open',
        fetchImpl,
        signal,
      }).catch(() => []);
      openPrsBySlotId.set(slot.id, pulls);
    }),
  );

  const conflicts = analyzeDomainSlotPrConflicts({ domainSlots, openPrsBySlotId });
  if (conflicts.size === 0) return [];

  const closed = [];
  for (const slot of openSlots) {
    for (const pr of openPrsBySlotId.get(slot.id) || []) {
      const conflict = conflicts.get(`${slot.id}:${pr.number}`);
      if (!conflict || (conflict.kind !== 'already_booked' && conflict.kind !== 'duplicate_open')) {
        continue;
      }
      const ok = await closePullRequest({
        owner: slot.repo_owner,
        repo: slot.repo_name,
        prNumber: pr.number,
        comment: buildDuplicateSlotCloseComment({
          authorLogin: pr.user?.login || '',
          domainId: slot.domain_id,
          reason: conflict.kind === 'already_booked' ? 'already_booked_domain' : 'duplicate_open_slot_pr',
          primaryRepo: conflict.primary_repo,
          primaryPrNumber: conflict.primary_pr_number,
        }),
        token: config.githubOrgToken,
        fetchImpl,
        signal,
      });
      if (ok) {
        closed.push({
          domain_id: slot.domain_id,
          repo_name: slot.repo_name,
          pr_number: pr.number,
          reason: conflict.kind,
        });
      }
    }
  }
  return closed;
}

export function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret || typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function searchUserPullRequests({
  username,
  isMerged,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!username) return [];
  const qualifier = isMerged ? 'is:merged' : 'is:open';
  const query = `type:pr author:${username} ${qualifier}`;
  const res = await fetchImpl(
    `https://api.github.com/search/issues?q=${encodeURIComponent(query)}&sort=updated&order=desc&per_page=100`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  if (!res.ok) return [];
  const data = await readJson(res);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function getTeamMembershipState({
  org,
  teamSlug,
  username,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !org || !teamSlug || !username) {
    return { ok: false, state: 'unknown', status: 0 };
  }
  const res = await fetchImpl(
    `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(teamSlug)}/memberships/${encodeURIComponent(username)}`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  if (res.status === 404) return { ok: true, state: 'none', status: 404 };
  if (!res.ok) return { ok: false, state: 'unknown', status: res.status };
  const body = await readJson(res);
  return {
    ok: true,
    state: body?.state === 'active' ? 'active' : 'pending',
    status: res.status,
  };
}

export async function isRepoCollaborator({
  owner,
  repo,
  username,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token || !owner || !repo || !username) return false;
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators/${encodeURIComponent(username)}`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  return res.status === 204;
}

export const formatRepoTitle = formatRepoSlugTitle;

const SLOT_PROVISION_BOILERPLATE_RE =
  /Open Source Code Camp\s+[a-z0-9-]+\s+slot\s+#\d+\.\s*Open a ['"`]?slot-allocation['"`]?\s*PR to claim maintainer access\.?/gi;

export function stripSlotBoilerplate(text) {
  return String(text || '').replace(SLOT_PROVISION_BOILERPLATE_RE, ' ').replace(/\s+/g, ' ').trim();
}

export function extractReadmeTitle(rawMarkdown, repoName = '') {
  if (typeof rawMarkdown !== 'string' || !rawMarkdown.trim()) return '';
  const match = rawMarkdown.match(/^\s*#\s+(.+?)\s*$/m);
  if (!match) return '';
  const heading = match[1].replace(/[`*_~]/g, '').trim();
  if (!heading) return '';
  const normHeading = heading.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const normRepo = String(repoName || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!normHeading || normHeading === 'readme' || (normRepo && normHeading === normRepo)) {
    return '';
  }
  return heading.slice(0, 100);
}

export function summarizeReadme(rawMarkdown) {
  if (typeof rawMarkdown !== 'string' || !rawMarkdown.trim()) return '';
  const cleaned = rawMarkdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+.*$/gm, ' ')
    .replace(/[`*_~>|]/g, ' ');
  return stripSlotBoilerplate(cleaned).slice(0, 600).trim();
}

export function buildNewIssueUrl({ owner, repo, title, body }) {
  const params = new URLSearchParams();
  if (title) params.set('title', String(title).slice(0, 120));
  if (body) params.set('body', String(body).slice(0, 1000));
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/new?${params.toString()}`;
}

export async function inspectGitHubRepository({
  owner,
  repo,
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const reqSignal = signal ?? AbortSignal.timeout(10_000);

  const [repoRes, langRes, issuesRes, readmeRes] = await Promise.all([
    fetchGitHubWithPublicFallback({ url: baseUrl, token, fetchImpl, signal: reqSignal }),
    fetchGitHubWithPublicFallback({
      url: `${baseUrl}/languages`,
      token,
      fetchImpl,
      signal: reqSignal,
    }).catch(() => null),
    fetchGitHubWithPublicFallback({
      url: `${baseUrl}/issues?state=open&per_page=15`,
      token,
      fetchImpl,
      signal: reqSignal,
    }).catch(() => null),
    fetchGitHubWithPublicFallback({
      url: `${baseUrl}/readme`,
      token,
      accept: 'application/vnd.github.raw+json',
      fetchImpl,
      signal: reqSignal,
    }).catch(() => null),
  ]);

  if (repoRes.status === 401 || repoRes.status === 403) {
    throw new GitHubOrgError(
      403,
      'GitHub needs a personal mentor access token to inspect this repository.',
      'GITHUB_TOKEN_REQUIRED',
    );
  }
  if (repoRes.status === 404) {
    throw new GitHubOrgError(
      400,
      'Repository not found. Make sure it is public or authorize GitHub access.',
      token ? '' : 'GITHUB_TOKEN_REQUIRED',
    );
  }
  if (repoRes.status === 429) {
    throw new GitHubOrgError(503, 'GitHub verification is temporarily rate limited. Please retry.');
  }
  if (!repoRes.ok) {
    throw new GitHubOrgError(503, 'Could not inspect this GitHub repository right now.');
  }

  const repoData = await readJson(repoRes);
  if (!repoData) {
    throw new GitHubOrgError(503, 'GitHub returned an empty repository payload.');
  }

  const rawRepoDesc = stripSlotBoilerplate(repoData.description || '');
  const readmeText = readmeRes?.ok ? await readmeRes.text().catch(() => '') : '';
  const readmeTitle = extractReadmeTitle(readmeText, repoData.name || repo);
  let description = rawRepoDesc;
  if (description.length < 40 && readmeText) {
    const summary = summarizeReadme(readmeText);
    if (summary) {
      description = description && !summary.toLowerCase().includes(description.toLowerCase())
        ? `${description} — ${summary}`.slice(0, 600)
        : summary;
    }
  }

  const langsObj = langRes?.ok ? await readJson(langRes) : null;
  const languages = langsObj && typeof langsObj === 'object'
    ? Object.entries(langsObj)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .map(([name]) => name)
    : [];
  const topics = Array.isArray(repoData.topics) ? repoData.topics : [];
  const tech_stack = [];
  const seenTech = new Set();
  for (const candidate of [repoData.language, ...languages, ...topics]) {
    const clean = String(candidate || '').trim().slice(0, 30);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenTech.has(key)) continue;
    seenTech.add(key);
    tech_stack.push(clean);
    if (tech_stack.length >= 10) break;
  }

  const rawIssues = issuesRes?.ok ? await readJson(issuesRes) : [];
  const open_issues = (Array.isArray(rawIssues) ? rawIssues : [])
    .filter((item) => item && !item.pull_request && Number(item.number) > 0)
    .map((item) => ({
      number: Number(item.number),
      title: String(item.title || '').trim(),
      html_url: String(item.html_url || ''),
      labels: (Array.isArray(item.labels) ? item.labels : [])
        .map((l) => (typeof l === 'string' ? l : l?.name || ''))
        .filter(Boolean),
    }));

  const preferredIssues = [
    ...open_issues.filter((i) =>
      i.labels.some((l) => ['good first issue', 'help wanted'].includes(l.toLowerCase()))
    ),
    ...open_issues.filter((i) =>
      !i.labels.some((l) => ['good first issue', 'help wanted'].includes(l.toLowerCase()))
    ),
  ].slice(0, 3);

  const help_needed_suggestion = preferredIssues.length > 0
    ? preferredIssues.map((i) => `#${i.number} ${i.title} (${i.html_url})`).join('\n').slice(0, 1000)
    : '';

  const ownerLogin = repoData.owner?.login || owner;
  const actualName = repoData.name || repo;
  const homepage = String(repoData.homepage || '').trim();

  return {
    repo_url: String(repoData.html_url || `https://github.com/${ownerLogin}/${actualName}`),
    owner_login: ownerLogin,
    owner_id: Number(repoData.owner?.id || 0),
    repo_name: actualName,
    private: Boolean(repoData.private),
    archived: Boolean(repoData.archived),
    disabled: Boolean(repoData.disabled),
    title: formatRepoSlugTitle(actualName),
    readme_title: readmeTitle,
    description,
    tech_stack,
    deployment_url: safeExternalUrl(homepage) ? homepage : '',
    thumbnail_url: `https://opengraph.githubassets.com/1/${encodeURIComponent(ownerLogin)}/${encodeURIComponent(actualName)}`,
    open_issues,
    open_issues_exact: open_issues.length,
    help_needed_suggestion,
    raw_repo: repoData,
  };
}

export async function listRepoCommits({
  owner,
  repo,
  token = '',
  limit = 15,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!owner || !repo) return [];
  const res = await fetchGitHubWithPublicFallback({
    url: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=${Math.min(Math.max(Number(limit) || 15, 1), 30)}`,
    token,
    fetchImpl,
    signal: signal ?? AbortSignal.timeout(5_000),
  }).catch(() => null);
  if (!res?.ok) return [];
  const items = await readJson(res);
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && typeof item.sha === 'string' && item.sha)
    .map((item) => {
      const firstLine = String(item.commit?.message || '')
        .split(/\r?\n/)[0]
        .trim()
        .slice(0, 200);
      return {
        sha: item.sha,
        short_sha: item.sha.slice(0, 7),
        message: firstLine || 'Commit update',
        author_login: String(item.author?.login || ''),
        author_name: String(
          item.author?.login ||
            item.commit?.author?.name ||
            item.commit?.committer?.name ||
            'Contributor',
        ),
        author_avatar: String(item.author?.avatar_url || ''),
        committed_at: String(item.commit?.author?.date || item.commit?.committer?.date || ''),
        html_url: safeExternalUrl(String(item.html_url || '')) || '',
      };
    });
}

export async function createRepoIssue({
  owner,
  repo,
  title,
  body,
  labels = ['help wanted', 'good first issue'],
  token,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!token) {
    return { ok: false, status: 0, error: 'Missing GitHub authorization token.' };
  }
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`;
  const reqSignal = signal ?? AbortSignal.timeout(10_000);
  const send = (withLabels) =>
    fetchImpl(url, {
      method: 'POST',
      headers: {
        ...ghHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title,
        body,
        ...(withLabels && labels?.length ? { labels } : {}),
      }),
      signal: reqSignal,
    });

  let res = await send(true);
  if (res.status === 422 && labels?.length) {
    res = await send(false);
  }
  const data = await readJson(res);
  if (!res.ok || !data?.html_url) {
    return {
      ok: false,
      status: res.status,
      error: data?.message || `Could not create GitHub issue (${res.status}).`,
    };
  }
  return {
    ok: true,
    number: Number(data.number),
    html_url: String(data.html_url),
    title: String(data.title || title),
  };
}
