import { createHmac, timingSafeEqual } from 'node:crypto';
import { safeExternalUrl } from './validation.mjs';

export const SLOT_ALLOCATION_LABEL = 'slot-allocation';

export class GitHubOrgError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function hasSlotAllocationLabel(pull) {
  const labels = Array.isArray(pull?.labels) ? pull.labels : [];
  return labels.some((label) => {
    const name = String(typeof label === 'string' ? label : label?.name || '')
      .trim()
      .toLowerCase();
    return name === SLOT_ALLOCATION_LABEL || name === 'slot allocation';
  });
}

export function parseProposalFromPull(pull, fallbackRepoName = '') {
  const rawTitle = String(pull?.title || fallbackRepoName || 'Camp Project')
    .replace(/^\[slot[^\]]*\]\s*/i, '')
    .trim();
  const body = String(pull?.body || '').trim();
  const thumbMatch = body.match(/^(?:thumbnail(?:_url)?|image)\s*:\s*(https:\/\/\S+)/im);
  const thumbnailUrl = thumbMatch ? safeExternalUrl(thumbMatch[1].trim()) || '' : '';
  const techMatch = body.match(/^(?:tech(?:_stack)?|technologies)\s*:\s*(.+)$/im);
  const techStack = techMatch
    ? [...new Set(techMatch[1].split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 10)
    : [];
  const helpMatch = body.match(/^(?:help(?:_needed)?|contributions?)\s*:\s*(.+)$/im);
  const helpNeeded = helpMatch
    ? helpMatch[1].trim().slice(0, 1000)
    : 'Explore open issues and open a pull request on GitHub.';

  const cleanedBody = body
    .replace(/^(?:thumbnail(?:_url)?|image|tech(?:_stack)?|technologies|help(?:_needed)?|contributions?)\s*:.*$/gim, '')
    .trim();

  return {
    title: (rawTitle || fallbackRepoName).slice(0, 100),
    description: cleanedBody.length >= 40
      ? cleanedBody.slice(0, 3000)
      : `Maintained camp project booked via slot allocation PR #${pull?.number || 1}.`,
    tech_stack: techStack,
    help_needed: helpNeeded,
    thumbnail_url: thumbnailUrl,
  };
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

  // Seed a PR template if one doesn't already exist (ignore 422 when file exists).
  const templateContent = Buffer.from(
    [
      '## Slot Allocation Proposal',
      '',
      'Add your project proposal details below and apply the `slot-allocation` label.',
      'The first merged `slot-allocation` PR books this slot and grants you Maintainer access.',
      '',
      'Thumbnail: https://',
      'Tech: TypeScript, React',
      'Help needed: Describe where contributors can help',
      '',
      'Describe what you are building (at least 40 characters).',
    ].join('\n'),
  ).toString('base64');

  await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(org)}/${encodeURIComponent(repoName)}/contents/.github/PULL_REQUEST_TEMPLATE.md`,
    {
      method: 'PUT',
      headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Add slot allocation pull request template',
        content: templateContent,
      }),
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  ).catch(() => {});

  return {
    id: repo.id,
    name: repo.name || repoName,
    owner: repo.owner?.login || org,
    html_url: repo.html_url || `https://github.com/${org}/${repoName}`,
  };
}

export async function listSlotPullRequests({
  owner,
  repo,
  token,
  state = 'open',
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const res = await fetchImpl(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls?state=${encodeURIComponent(state)}&sort=created&direction=asc&per_page=50`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  if (!res.ok) return [];
  const data = await readJson(res);
  return Array.isArray(data) ? data : [];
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

export function teamSlugForDomain(domainId) {
  return `${domainId}-mentors`;
}

export async function ensureDomainMentorTeam({
  org,
  token,
  domainId,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const slug = teamSlugForDomain(domainId);
  if (!token || !org) {
    return { ok: false, slug, status: 0, error: 'GITHUB_ORG_TOKEN is not configured.' };
  }
  const existing = await fetchImpl(
    `https://api.github.com/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(slug)}`,
    { headers: ghHeaders(token), signal: signal ?? AbortSignal.timeout(10_000) },
  );
  if (existing.ok) return { ok: true, slug };
  if (existing.status !== 404) {
    const body = await readJson(existing);
    return {
      ok: false,
      slug,
      status: existing.status,
      error: body?.message || `Could not inspect org team ${slug} (${existing.status}).`,
    };
  }
  const created = await fetchImpl(`https://api.github.com/orgs/${encodeURIComponent(org)}/teams`, {
    method: 'POST',
    headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: slug,
      description: `Domain mentors for ${domainId} repositories with write access.`,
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
    await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${pr.number}/comments`,
      {
        method: 'POST',
        headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          body: `This slot has been booked by @${winnerLogin} (PR #${winningPrNumber}), so this \`${SLOT_ALLOCATION_LABEL}\` proposal PR is now closed. Non-slot PRs remain open for the new maintainer!`,
        }),
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    ).catch(() => {});

    const closeRes = await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pr.number}`,
      {
        method: 'PATCH',
        headers: { ...ghHeaders(token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: 'closed' }),
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    ).catch(() => null);
    if (closeRes?.ok) closed.push(pr.number);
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
