import {
  addPullRequestLabels,
  addUserToOrgTeam,
  buildNewIssueUrl,
  cleanupDuplicateOpenSlotPullRequests,
  closeAuthorOtherOpenSlotPullRequestsInDomain,
  closeCompetingSlotPullRequests,
  createOrGetSlotRepo,
  createRepoIssue,
  ensureDomainMentorTeam,
  ensureSlotRepoFiles,
  getPullRequest,
  GitHubOrgError,
  grantMaintainerAccess,
  grantRepoWriteCollaborator,
  grantTeamRepoWriteAccess,
  hasGitHubSlotLabel,
  hasSlotAllocationLabel,
  inspectGitHubRepository,
  listSlotPullRequests,
  mergePullRequest,
  parseProposalFromPull,
  removeRepoCollaborator,
  removeUserFromOrgTeam,
  slotAuthorKey,
  teamSlugForDomain,
} from './github-org.mjs';
import { isGenericCommitTitle } from './auto-label.mjs';
import {
  CP_LANGUAGE_IDS,
  normalizeCpEditorialResourceUrl,
  normalizeCpScreenshotUrls,
  normalizeCpTestCases,
  normalizeTopicTags,
} from './cp-arena.mjs';
import { validateResourceProofInput } from './resource-proof.mjs';
import { parseRepository, safeExternalUrl } from './validation.mjs';

export class WriteHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MAX_WRITE_BODY_BYTES = 262_144;

function text(value, name, min, max) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new WriteHttpError(400, `${name} must contain ${min}–${max} characters.`);
  }
  return value.trim();
}

function uuid(value) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new WriteHttpError(400, 'Choose a valid project, slot, or user.');
  }
  return value;
}

function domain(value) {
  if (!['web-dev', 'cp-dsa', 'ai-ml'].includes(String(value))) {
    throw new WriteHttpError(400, 'Choose a camp domain.');
  }
  return String(value);
}

function optionalHttpsUrl(value, label) {
  if (!value) return '';
  const result = text(value, label, 1, 500);
  if (!safeExternalUrl(result)) throw new WriteHttpError(400, `${label} must use HTTPS.`);
  return result;
}

function resourcePlanId(value) {
  if (!['basic', 'ai-ml', 'web-dev'].includes(String(value))) {
    throw new WriteHttpError(400, 'Choose a valid Microsoft Learn plan.');
  }
  return String(value);
}

function resourceStatus(value) {
  if (!['not_started', 'in_progress', 'completed'].includes(String(value))) {
    throw new WriteHttpError(400, 'Choose a valid resource progress status.');
  }
  return String(value);
}

function announcementCategory(value) {
  const category = String(value || 'update').trim().toLowerCase();
  if (!['update', 'important', 'round', 'deadline'].includes(category)) {
    throw new WriteHttpError(400, 'Choose a valid announcement category.');
  }
  return category;
}

async function readJsonSafe(response) {
  const raw = await response.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return { message: raw };
  }
}

export function createServiceClient(config, fetchImpl = globalThis.fetch, signal) {
  if (!config.serviceRoleKey) {
    throw new WriteHttpError(503, 'The camp write service is missing SUPABASE_SERVICE_ROLE_KEY.');
  }
  const serviceHeaders = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    'Content-Type': 'application/json',
  };

  async function rpc(name, parameters) {
    const response = await fetchImpl(`${config.url}/rest/v1/rpc/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: serviceHeaders,
      body: JSON.stringify(parameters),
      signal: signal ?? AbortSignal.timeout(10_000),
    });
    const data = await readJsonSafe(response);
    if (!response.ok) {
      const code = typeof data?.code === 'string' ? data.code : '';
      const message = typeof data?.message === 'string' ? data.message : '';
      if (code === '23505') {
        throw new WriteHttpError(
          409,
          'This repository or slot is already registered, or you already have an active slot.',
        );
      }
      if (
        code === '23514' || code === '23502' || code === '22P02' || code === '22007'
      ) {
        throw new WriteHttpError(400, 'Check the project fields, capacity, and camp dates.');
      }
      if (code === '23503') {
        throw new WriteHttpError(
          400,
          'The selected project, domain, slot, or registered user no longer exists.',
        );
      }
      if (code === '42501') {
        throw new WriteHttpError(403, message || 'You do not have permission for this action.');
      }
      if (code === 'P0001') {
        throw new WriteHttpError(
          message.startsWith('Too many') ? 429 : message.includes('already booked') ? 409 : 400,
          message,
        );
      }
      console.error('Camp operation failed', name, code || response.status);
      throw new WriteHttpError(500, 'The camp could not save this change. Please retry.');
    }
    return data;
  }

  async function rest(path, init = {}) {
    const response = await fetchImpl(`${config.url}/rest/v1/${path}`, {
      ...init,
      headers: { ...serviceHeaders, ...(init.headers || {}) },
      signal: signal ?? AbortSignal.timeout(10_000),
    });
    const data = await readJsonSafe(response);
    if (!response.ok) {
      throw new WriteHttpError(
        response.status >= 500 ? 502 : response.status,
        typeof data?.message === 'string' ? data.message : 'Database request failed.',
      );
    }
    return data;
  }

  return { rpc, rest, serviceHeaders };
}

function buildRepoDescriptionFallback({ repoInspect, slot, pullNumber, parsedDescription }) {
  const repoDesc = String(repoInspect?.description || '').trim();
  if (repoDesc.length >= 40) return repoDesc.slice(0, 3000);
  if (repoDesc) {
    return `${repoDesc} — Open-source repository ${slot.repo_owner}/${slot.repo_name}.`.slice(0, 3000);
  }
  return parsedDescription || `Maintained open-source camp project booked via slot allocation PR #${pullNumber || 1}.`;
}

function resolveSlotProjectDetails({ slot, pullNumber, parsed, repoInspect, overrides = {} }) {
  const title = overrides.title ||
    (parsed.has_custom_title
      ? parsed.title
      : repoInspect?.readme_title || repoInspect?.title || parsed.title);
  const description = overrides.description ||
    (parsed.has_custom_description
      ? parsed.description
      : buildRepoDescriptionFallback({
        repoInspect,
        slot,
        pullNumber,
        parsedDescription: parsed.description,
      }));
  const tech_stack = Array.isArray(overrides.tech_stack)
    ? overrides.tech_stack
    : parsed.has_custom_tech
    ? parsed.tech_stack
    : repoInspect?.tech_stack?.length
    ? repoInspect.tech_stack
    : parsed.tech_stack;
  const help_needed = overrides.help_needed ||
    (parsed.has_custom_help
      ? parsed.help_needed
      : repoInspect?.help_needed_suggestion || parsed.help_needed);
  return { title, description, tech_stack, help_needed };
}

export async function finalizeSlotBooking({
  config,
  service,
  slot,
  pull,
  actorId = null,
  mentorId = null,
  overrides = {},
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const token = config.githubOrgToken || config.githubReadToken;
  const parsed = parseProposalFromPull(pull, slot.repo_name);
  const authorGithubId = Number(pull?.user?.id);
  const authorLogin = String(pull?.user?.login || '');
  if (!Number.isSafeInteger(authorGithubId) || authorGithubId <= 0 || !authorLogin) {
    throw new WriteHttpError(400, 'Pull request author GitHub identity is missing.');
  }

  let resolvedMentorId = mentorId || actorId;
  if (!resolvedMentorId && pull?.merged_by?.id) {
    const matches = await service.rest(
      `profiles?select=id&github_id=eq.${encodeURIComponent(String(pull.merged_by.id))}&limit=1`,
    ).catch(() => []);
    if (Array.isArray(matches) && matches[0]?.id) {
      resolvedMentorId = matches[0].id;
    }
  }

  const repoInspect = await inspectGitHubRepository({
    owner: slot.repo_owner,
    repo: slot.repo_name,
    token,
    fetchImpl,
    signal,
  }).catch(() => null);
  const resolved = resolveSlotProjectDetails({
    slot,
    pullNumber: pull.number,
    parsed,
    repoInspect,
    overrides,
  });

  const projectId = await service.rpc('book_domain_slot', {
    p_slot_id: slot.id,
    p_pr_number: pull.number,
    p_author_github_id: authorGithubId,
    p_author_login: authorLogin,
    p_title: resolved.title,
    p_description: resolved.description,
    p_tech_stack: resolved.tech_stack,
    p_help_needed: resolved.help_needed,
    p_thumbnail_url: overrides.thumbnail_url ?? parsed.thumbnail_url,
    p_merged_at: pull.merged_at || new Date().toISOString(),
    p_mentor_id: resolvedMentorId,
    p_actor: actorId,
  });

  if (repoInspect?.raw_repo && projectId) {
    await service.rpc('save_repository_metadata', {
      p_project: projectId,
      p_repository: repoInspect.raw_repo,
      p_open_issues: Number(repoInspect.open_issues_exact || 0),
      p_synced: new Date().toISOString(),
    }).catch(() => {});
  }

  const granted = await grantMaintainerAccess({
    owner: slot.repo_owner,
    repo: slot.repo_name,
    username: authorLogin,
    token: config.githubOrgToken,
    fetchImpl,
    signal,
  }).catch(() => false);

  if (granted) {
    await service.rpc('mark_slot_maintainer_granted', {
      p_slot_id: slot.id,
      p_granted_at: new Date().toISOString(),
    }).catch(() => {});
  }

  if (config.githubOrgToken && !hasGitHubSlotLabel(pull)) {
    await addPullRequestLabels({
      owner: slot.repo_owner,
      repo: slot.repo_name,
      prNumber: pull.number,
      token: config.githubOrgToken,
      fetchImpl,
      signal,
    }).catch(() => false);
  }

  const [closedPrs, closedOtherSlotPrs] = await Promise.all([
    closeCompetingSlotPullRequests({
      owner: slot.repo_owner,
      repo: slot.repo_name,
      winningPrNumber: pull.number,
      winnerLogin: authorLogin,
      token: config.githubOrgToken || token,
      fetchImpl,
      signal,
    }).catch(() => []),
    closeAuthorOtherOpenSlotPullRequestsInDomain({
      service,
      config,
      slot,
      winningPrNumber: pull.number,
      authorGithubId,
      authorLogin,
      fetchImpl,
      signal,
    }).catch(() => []),
  ]);

  return {
    project_id: projectId,
    slot_id: slot.id,
    pr_number: pull.number,
    maintainer_login: authorLogin,
    maintainer_granted: granted,
    closed_competing_prs: closedPrs,
    closed_author_other_slot_prs: closedOtherSlotPrs,
  };
}

async function reconcileAndCleanupSlots({
  config,
  service,
  domainFilter = null,
  actorId = null,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const token = config.githubOrgToken || config.githubReadToken;
  const query = domainFilter
    ? `domain_slots?select=*&status=eq.open&domain_id=eq.${encodeURIComponent(domainFilter)}&order=domain_id,slot_number`
    : 'domain_slots?select=*&status=eq.open&order=domain_id,slot_number';
  const openSlots = await service.rest(query);
  const booked = [];

  for (const slot of Array.isArray(openSlots) ? openSlots : []) {
    const closedPulls = await listSlotPullRequests({
      owner: slot.repo_owner,
      repo: slot.repo_name,
      token,
      state: 'closed',
      fetchImpl,
      signal,
    });
    const mergedSlotPrs = closedPulls
      .filter((pr) => pr.merged_at && hasSlotAllocationLabel(pr))
      .sort((a, b) =>
        String(a.merged_at).localeCompare(String(b.merged_at)) || a.number - b.number
      );
    if (mergedSlotPrs.length > 0) {
      const winner = await getPullRequest({
        owner: slot.repo_owner,
        repo: slot.repo_name,
        prNumber: mergedSlotPrs[0].number,
        token,
        fetchImpl,
        signal,
      }).catch(() => mergedSlotPrs[0]);
      try {
        const result = await finalizeSlotBooking({
          config,
          service,
          slot,
          pull: winner,
          actorId,
          fetchImpl,
          signal,
        });
        booked.push(result);
      } catch {
        /* Slot may have been booked concurrently by a webhook or another mentor. */
      }
    }
  }

  let closedDuplicates = [];
  if (config.githubOrgToken && Array.isArray(openSlots) && openSlots.length > 0) {
    const bookedIds = new Set(booked.map((b) => b.slot_id));
    const domainFilterClause = domainFilter
      ? `&domain_id=eq.${encodeURIComponent(domainFilter)}`
      : '';
    const bookedSlots = await service.rest(
      `domain_slots?select=id,domain_id,slot_number,repo_owner,repo_name,status,booked_by_github_id,booked_by_login,booked_pr_number&status=eq.booked${domainFilterClause}`,
    ).catch(() => []);
    const currentOpen = openSlots.filter((s) => !bookedIds.has(s.id));
    const allDomainSlots = [
      ...(Array.isArray(bookedSlots) ? bookedSlots : []),
      ...currentOpen,
    ];
    closedDuplicates = await cleanupDuplicateOpenSlotPullRequests({
      domainSlots: allDomainSlots,
      config,
      fetchImpl,
      signal,
    }).catch(() => []);
  }

  // Retry collaborator grant on any booked slots where maintain permission is pending.
  if (config.githubOrgToken) {
    const pendingGrant = await service.rest(
      'domain_slots?select=*&status=eq.booked&maintainer_granted_at=is.null',
    ).catch(() => []);
    for (const slot of Array.isArray(pendingGrant) ? pendingGrant : []) {
      if (!slot.booked_by_login) continue;
      const granted = await grantMaintainerAccess({
        owner: slot.repo_owner,
        repo: slot.repo_name,
        username: slot.booked_by_login,
        token: config.githubOrgToken,
        fetchImpl,
        signal,
      }).catch(() => false);
      if (granted) {
        await service.rpc('mark_slot_maintainer_granted', {
          p_slot_id: slot.id,
          p_granted_at: new Date().toISOString(),
        }).catch(() => {});
      }
    }
  }

  return { booked, closedDuplicates };
}

export async function reconcileOpenSlots(options) {
  const { booked } = await reconcileAndCleanupSlots(options);
  return booked;
}

export async function syncMentorGitHubAccess({
  config,
  service,
  userId,
  domainId,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  const [profiles, slots] = await Promise.all([
    service.rest(`profiles?select=username&id=eq.${encodeURIComponent(userId)}&limit=1`).catch(() => []),
    service.rest(
      `domain_slots?select=repo_owner,repo_name&domain_id=eq.${encodeURIComponent(domainId)}`,
    ).catch(() => []),
  ]);
  const username = Array.isArray(profiles) ? profiles[0]?.username || '' : profiles?.username || '';
  const slotList = Array.isArray(slots) ? slots : [];
  const teamSlug = teamSlugForDomain(domainId);

  if (!config.githubOrgToken || !username) {
    const error = !config.githubOrgToken
      ? 'GITHUB_ORG_TOKEN is not configured on the server.'
      : 'Mentor GitHub username not found.';
    await service.rpc('update_mentor_github_access', {
      p_user: userId,
      p_domain: domainId,
      p_team_slug: teamSlug,
      p_state: 'not_synced',
      p_repos: 0,
      p_error: error,
    }).catch(() => {});
    return { user_id: userId, domain_id: domainId, username, team_slug: teamSlug, state: 'not_synced', repos_synced: 0, error };
  }

  let state = 'failed';
  let reposSynced = 0;
  let errorMsg = null;

  const team = await ensureDomainMentorTeam({
    org: config.githubOrg,
    token: config.githubOrgToken,
    domainId,
    fetchImpl,
    signal,
  });

  if (team.ok) {
    const membership = await addUserToOrgTeam({
      org: config.githubOrg,
      teamSlug: team.slug,
      username,
      token: config.githubOrgToken,
      fetchImpl,
      signal,
    });
    if (membership.ok) {
      state = membership.state;
      for (const slot of slotList) {
        const granted = await grantTeamRepoWriteAccess({
          org: config.githubOrg,
          teamSlug: team.slug,
          owner: slot.repo_owner,
          repo: slot.repo_name,
          token: config.githubOrgToken,
          fetchImpl,
          signal,
        }).catch(() => false);
        if (granted) reposSynced++;
      }
    } else {
      errorMsg = membership.error || 'Could not add mentor to GitHub org team.';
    }
  } else {
    errorMsg = team.error || 'Could not access GitHub org team.';
  }

  // Fallback: if org team membership failed (e.g. token lacks Org Members: Write),
  // grant direct write (push) collaborator access on each slot repository.
  if (state === 'failed' && slotList.length > 0) {
    let anyPending = false;
    let directCount = 0;
    for (const slot of slotList) {
      const collab = await grantRepoWriteCollaborator({
        owner: slot.repo_owner,
        repo: slot.repo_name,
        username,
        token: config.githubOrgToken,
        fetchImpl,
        signal,
      }).catch(() => ({ ok: false, state: 'failed' }));
      if (collab.ok) {
        directCount++;
        if (collab.state === 'pending') anyPending = true;
      }
    }
    if (directCount > 0) {
      state = anyPending ? 'pending' : 'active';
      reposSynced = directCount;
      errorMsg = errorMsg
        ? `${errorMsg} Granted direct repo write access (${directCount}/${slotList.length}); add Organization "Members: Read and write" to GITHUB_ORG_TOKEN for team sync.`
        : null;
    }
  }

  const resolvedSlug = team.ok && team.slug ? team.slug : teamSlug;

  await service.rpc('update_mentor_github_access', {
    p_user: userId,
    p_domain: domainId,
    p_team_slug: resolvedSlug,
    p_state: state,
    p_repos: reposSynced,
    p_error: errorMsg,
  }).catch(() => {});

  return {
    user_id: userId,
    domain_id: domainId,
    username,
    team_slug: resolvedSlug,
    state,
    repos_synced: reposSynced,
    error: errorMsg,
  };
}

export async function removeMentorGitHubAccess({
  config,
  service,
  userId,
  domainId,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!config.githubOrgToken) return;
  const [profiles, slots] = await Promise.all([
    service.rest(`profiles?select=username&id=eq.${encodeURIComponent(userId)}&limit=1`).catch(() => []),
    service.rest(
      `domain_slots?select=repo_owner,repo_name&domain_id=eq.${encodeURIComponent(domainId)}`,
    ).catch(() => []),
  ]);
  const username = Array.isArray(profiles) ? profiles[0]?.username || '' : profiles?.username || '';
  if (!username) return;
  await removeUserFromOrgTeam({
    org: config.githubOrg,
    teamSlug: teamSlugForDomain(domainId),
    username,
    token: config.githubOrgToken,
    fetchImpl,
    signal,
  }).catch(() => {});
  for (const slot of Array.isArray(slots) ? slots : []) {
    await removeRepoCollaborator({
      owner: slot.repo_owner,
      repo: slot.repo_name,
      username,
      token: config.githubOrgToken,
      fetchImpl,
      signal,
    }).catch(() => {});
  }
}

function optionalText(value, name, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new WriteHttpError(400, `${name} must be text.`);
  }
  if (value.length > max) {
    throw new WriteHttpError(400, `${name} must be ${max} characters or fewer.`);
  }
  return value;
}

function cpScore(value, name) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 10) {
    throw new WriteHttpError(400, `${name} marks must be a whole number between 0 and 10.`);
  }
  return n;
}

export async function authenticateCampActor({
  config,
  bearer,
  service,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!bearer) throw new WriteHttpError(401, 'Sign in with GitHub to continue.');
  const authRes = await fetchImpl(`${config.url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${bearer}`,
    },
    signal: signal ?? AbortSignal.timeout(10_000),
  });
  if (!authRes.ok) {
    throw new WriteHttpError(401, 'Your session expired. Sign in with GitHub again.');
  }
  const authUser = await readJsonSafe(authRes);
  if (!authUser?.id) {
    throw new WriteHttpError(401, 'Your session expired. Sign in with GitHub again.');
  }

  const identity = Array.isArray(authUser.identities)
    ? authUser.identities.find((item) => item.provider === 'github')
    : null;
  const githubId = String(identity?.identity_data?.sub ?? '');
  if (!/^\d+$/.test(githubId)) {
    throw new WriteHttpError(403, 'Connect a verified GitHub identity to continue.');
  }

  const actor = authUser.id;
  const profiles = await service.rest(
    `profiles?select=github_id,username&id=eq.${encodeURIComponent(actor)}&limit=1`,
  );
  const profile = Array.isArray(profiles) ? profiles[0] ?? null : profiles;
  if (!profile || String(profile.github_id) !== githubId) {
    throw new WriteHttpError(
      403,
      'Your GitHub profile is not ready. Contact the camp administrator.',
    );
  }

  await service.rpc('check_api_rate_limit', { p_actor: actor });
  return { actor, profile, githubId };
}

export async function handleCampWrite({
  config,
  bearer,
  rawBody,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!bearer) throw new WriteHttpError(401, 'Sign in with GitHub to continue.');
  const service = createServiceClient(config, fetchImpl, signal);
  if (rawBody.length > MAX_WRITE_BODY_BYTES) {
    throw new WriteHttpError(413, 'This request is too large.');
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new WriteHttpError(400, 'Send a valid JSON request.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new WriteHttpError(400, 'Send a valid camp operation.');
  }

  const { actor, githubId } = await authenticateCampActor({
    config,
    bearer,
    service,
    fetchImpl,
    signal,
  });

  const githubToken = config.githubOrgToken || config.githubReadToken;

  async function verifyPersonalGitHubRepo(repoUrl) {
    let repository;
    try {
      repository = parseRepository(text(repoUrl, 'Repository URL', 1, 300));
    } catch (error) {
      throw new WriteHttpError(400, error instanceof Error ? error.message : 'Invalid repository URL.');
    }
    const response = await fetchImpl(
      `https://api.github.com/repos/${repository.owner}/${repository.name}`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'OpenSourceCodeCamp',
          ...(githubToken ? { Authorization: `Bearer ${githubToken}` } : {}),
        },
        signal: signal ?? AbortSignal.timeout(10_000),
      },
    );
    if (response.status === 404) {
      throw new WriteHttpError(
        400,
        'Repository not found. Make sure it is public and the URL is correct.',
      );
    }
    if (response.status === 403 || response.status === 429) {
      throw new WriteHttpError(
        503,
        'GitHub verification is temporarily rate limited. Please try again later.',
      );
    }
    if (!response.ok) {
      throw new WriteHttpError(503, 'GitHub verification is unavailable. Please retry shortly.');
    }
    const repo = await response.json();
    if (
      repo.private || repo.archived || repo.disabled || repo.owner?.type !== 'User' ||
      String(repo.owner?.id ?? '') !== githubId
    ) {
      throw new WriteHttpError(
        400,
        'Use an active public repository owned by your personal GitHub account.',
      );
    }
    return repo;
  }

  function cleanProjectInput(input) {
    if (!input || typeof input !== 'object') {
      throw new WriteHttpError(400, 'Add your project details.');
    }
    if (!Array.isArray(input.tech_stack) || input.tech_stack.length > 10) {
      throw new WriteHttpError(400, 'Add up to ten technologies.');
    }
    return {
      id: input.id ? uuid(input.id) : undefined,
      title: text(input.title, 'Project name', 3, 100),
      description: text(input.description, 'Description', 40, 3000),
      domain_id: domain(input.domain_id),
      tech_stack: [
        ...new Set(
          input.tech_stack
            .filter((s) => typeof s === 'string' && s.trim())
            .map((s) => text(s, 'Technology', 1, 30)),
        ),
      ],
      help_needed: text(input.help_needed, 'Contribution opportunities', 1, 1000),
      deployment_url: optionalHttpsUrl(input.deployment_url, 'Deployment URL'),
      thumbnail_url: optionalHttpsUrl(input.thumbnail_url, 'Thumbnail URL'),
    };
  }

  switch (body.action) {
    case 'submit_project': {
      const clean = cleanProjectInput(body.input);
      const repo = await verifyPersonalGitHubRepo(body.input.repo_url);
      const id = await service.rpc('submit_proposal', {
        p_actor: actor,
        p_input: clean,
        p_repository: repo,
      });
      return { project_id: id };
    }
    case 'add_mentor_project': {
      const clean = cleanProjectInput(body.input);
      const repo = await verifyPersonalGitHubRepo(body.input.repo_url);
      let createdIssue = null;
      let issuePrefillUrl = '';
      if (body.create_issue === true) {
        const issueTitle = text(
          typeof body.issue_title === 'string' && body.issue_title.trim()
            ? body.issue_title
            : `Good first contribution: ${clean.title}`,
          'Issue title',
          3,
          120,
        );
        const ownerLogin = repo.owner?.login || parseRepository(body.input.repo_url).owner;
        const repoName = repo.name || parseRepository(body.input.repo_url).name;
        issuePrefillUrl = buildNewIssueUrl({
          owner: ownerLogin,
          repo: repoName,
          title: issueTitle,
          body: clean.help_needed,
        });
        const providerToken = typeof body.github_provider_token === 'string'
          ? body.github_provider_token.trim()
          : '';
        if (providerToken) {
          const created = await createRepoIssue({
            owner: ownerLogin,
            repo: repoName,
            title: issueTitle,
            body: clean.help_needed,
            token: providerToken,
            fetchImpl,
            signal,
          }).catch(() => ({ ok: false }));
          if (created.ok) {
            createdIssue = {
              number: created.number,
              html_url: created.html_url,
              title: created.title,
            };
            const suffix = `\nIssue #${created.number}: ${created.html_url}`;
            clean.help_needed = `${clean.help_needed}${suffix}`.slice(0, 1000);
          }
        }
      }
      const id = await service.rpc('add_mentor_project', {
        p_actor: actor,
        p_input: clean,
        p_repository: repo,
      });
      return {
        project_id: id,
        ...(createdIssue ? { created_issue: createdIssue } : {}),
        ...(issuePrefillUrl && !createdIssue ? { issue_prefill_url: issuePrefillUrl } : {}),
      };
    }
    case 'provision_slots': {
      const domainId = domain(body.domain_id);
      const count = Number(body.count);
      if (!Number.isInteger(count) || count < 1 || count > 50) {
        throw new WriteHttpError(400, 'Choose between 1 and 50 slots to provision.');
      }
      const roles = await service.rest(
        `user_roles?select=role&user_id=eq.${encodeURIComponent(actor)}&role=eq.admin`,
      );
      if (!Array.isArray(roles) || roles.length === 0) {
        throw new WriteHttpError(403, 'Administrator access required.');
      }
      const teamInfo = await ensureDomainMentorTeam({
        org: config.githubOrg,
        token: config.githubOrgToken,
        domainId,
        fetchImpl,
        signal,
      }).catch(() => ({ ok: false, slug: teamSlugForDomain(domainId) }));

      const provisioned = [];
      for (let slotNumber = 1; slotNumber <= count; slotNumber++) {
        try {
          const repo = await createOrGetSlotRepo({
            org: config.githubOrg,
            token: config.githubOrgToken,
            domainId,
            slotNumber,
            fetchImpl,
            signal,
          });
          const slotId = await service.rpc('provision_domain_slot', {
            p_actor: actor,
            p_domain: domainId,
            p_slot_number: slotNumber,
            p_repo_owner: repo.owner,
            p_repo_name: repo.name,
            p_repo_url: repo.html_url,
            p_github_repo_id: repo.id,
          });
          if (teamInfo.ok) {
            await grantTeamRepoWriteAccess({
              org: config.githubOrg,
              teamSlug: teamInfo.slug,
              owner: repo.owner,
              repo: repo.name,
              token: config.githubOrgToken,
              fetchImpl,
              signal,
            }).catch(() => false);
          }
          provisioned.push({ id: slotId, slot_number: slotNumber, repo_url: repo.html_url });
        } catch (error) {
          if (error instanceof GitHubOrgError) {
            throw new WriteHttpError(error.status, error.message);
          }
          throw error;
        }
      }

      // Sync all currently assigned mentors for this domain so they get write access to new slots.
      const domainMentors = await service.rest(
        `domain_mentors?select=user_id&domain_id=eq.${encodeURIComponent(domainId)}`,
      ).catch(() => []);
      for (const row of Array.isArray(domainMentors) ? domainMentors : []) {
        await syncMentorGitHubAccess({
          config,
          service,
          userId: row.user_id,
          domainId,
          fetchImpl,
          signal,
        }).catch(() => {});
      }

      return { slots: provisioned };
    }
    case 'book_slot_pr': {
      const slotId = uuid(body.slot_id);
      const prNumber = Number(body.pr_number);
      if (!Number.isInteger(prNumber) || prNumber < 1) {
        throw new WriteHttpError(400, 'Choose a valid pull request number.');
      }
      const slotRows = await service.rest(`domain_slots?select=*&id=eq.${encodeURIComponent(slotId)}&limit=1`);
      const slot = Array.isArray(slotRows) ? slotRows[0] : null;
      if (!slot) throw new WriteHttpError(404, 'Slot not found.');
      if (slot.status === 'booked') throw new WriteHttpError(409, 'This slot is already booked.');

      const [roles, mentorRows] = await Promise.all([
        service.rest(`user_roles?select=role&user_id=eq.${encodeURIComponent(actor)}&role=eq.admin`),
        service.rest(
          `domain_mentors?select=domain_id&user_id=eq.${encodeURIComponent(actor)}&domain_id=eq.${encodeURIComponent(slot.domain_id)}`,
        ),
      ]);
      const isAuthorized = (Array.isArray(roles) && roles.length > 0) ||
        (Array.isArray(mentorRows) && mentorRows.length > 0);
      if (!isAuthorized) {
        throw new WriteHttpError(403, 'You are not assigned to review this domain.');
      }

      let pull;
      try {
        pull = await getPullRequest({
          owner: slot.repo_owner,
          repo: slot.repo_name,
          prNumber,
          token: githubToken,
          fetchImpl,
          signal,
        });
        const authorKey = slotAuthorKey(pull?.user?.id, pull?.user?.login);
        if (authorKey) {
          const domainBooked = await service.rest(
            `domain_slots?select=id,repo_name,booked_pr_number,booked_by_github_id,booked_by_login&domain_id=eq.${encodeURIComponent(slot.domain_id)}&status=eq.booked`,
          ).catch(() => []);
          const existing = (Array.isArray(domainBooked) ? domainBooked : []).find((row) =>
            slotAuthorKey(row.booked_by_github_id, row.booked_by_login) === authorKey
          );
          if (existing) {
            throw new WriteHttpError(
              409,
              `@${pull?.user?.login || 'This contributor'} has already booked ${existing.repo_name} (PR #${existing.booked_pr_number}) in the ${slot.domain_id} domain. Only one slot per domain is allowed.`,
            );
          }
        }
        if (!pull.merged_at) {
          if (pull.state !== 'open') {
            throw new WriteHttpError(400, 'This pull request is closed and cannot be merged.');
          }
          await mergePullRequest({
            owner: slot.repo_owner,
            repo: slot.repo_name,
            prNumber,
            commitTitle: `Book ${slot.repo_name} via PR #${prNumber}`,
            token: config.githubOrgToken,
            fetchImpl,
            signal,
          });
          pull = await getPullRequest({
            owner: slot.repo_owner,
            repo: slot.repo_name,
            prNumber,
            token: githubToken,
            fetchImpl,
            signal,
          }).catch(() => ({ ...pull, merged_at: new Date().toISOString() }));
        }
      } catch (error) {
        if (error instanceof GitHubOrgError) throw new WriteHttpError(error.status, error.message);
        throw error;
      }

      return await finalizeSlotBooking({
        config,
        service,
        slot,
        pull,
        actorId: actor,
        mentorId: actor,
        overrides: body.overrides && typeof body.overrides === 'object' ? body.overrides : {},
        fetchImpl,
        signal,
      });
    }
    case 'sync_slots': {
      const domainId = body.domain_id ? domain(body.domain_id) : null;
      const { booked, closedDuplicates } = await reconcileAndCleanupSlots({
        config,
        service,
        domainFilter: domainId,
        actorId: actor,
        fetchImpl,
        signal,
      });
      let templatesUpdated = 0;
      let workflowsUpdated = 0;
      const warnings = [];
      if (config.githubOrgToken) {
        const domainFilterClause = domainId
          ? `&domain_id=eq.${encodeURIComponent(domainId)}`
          : '';
        const [remainingOpen, bookedSlots] = await Promise.all([
          service.rest(`domain_slots?select=repo_owner,repo_name&status=eq.open${domainFilterClause}`).catch(() => []),
          service.rest(`domain_slots?select=repo_owner,repo_name,booked_project_id,booked_pr_number&status=eq.booked${domainFilterClause}`).catch(() => []),
        ]);
        const syncList = [
          ...(Array.isArray(remainingOpen) ? remainingOpen : []).map((s) => ({ ...s, template: true })),
          ...(Array.isArray(bookedSlots) ? bookedSlots : []).map((s) => ({ ...s, template: false })),
        ];
        for (const s of syncList) {
          const synced = await ensureSlotRepoFiles({
            org: s.repo_owner,
            repoName: s.repo_name,
            token: config.githubOrgToken,
            overwrite: true,
            template: s.template,
            fetchImpl,
            signal,
          }).catch(() => ({ templateSynced: false, workflowSynced: false, warning: '' }));
          if (synced.templateSynced) templatesUpdated++;
          if (synced.workflowSynced) workflowsUpdated++;
          if (synced.warning && !warnings.includes(synced.warning)) {
            warnings.push(synced.warning);
          }
          if (!s.template && s.booked_project_id) {
            const rows = await service.rest(
              `projects?select=id,title,description,tech_stack,help_needed,metadata_synced_at,repo_owner,repo_name&id=eq.${encodeURIComponent(s.booked_project_id)}&limit=1`,
            ).catch(() => []);
            const project = Array.isArray(rows) ? rows[0] : null;
            if (project) {
              const repoInspect = await inspectGitHubRepository({
                owner: s.repo_owner,
                repo: s.repo_name,
                token: config.githubOrgToken,
                fetchImpl,
                signal,
              }).catch(() => null);
              if (repoInspect?.raw_repo) {
                await service.rpc('save_repository_metadata', {
                  p_project: project.id,
                  p_repository: repoInspect.raw_repo,
                  p_open_issues: Number(repoInspect.open_issues_exact || 0),
                  p_synced: new Date().toISOString(),
                }).catch(() => {});
                const staleTitle = isGenericCommitTitle(project.title);
                const staleDesc =
                  /^Help needed:\s*Describe where contributors can help/i.test(String(project.description || '').trim()) ||
                  /^Maintained (?:open-source )?camp project booked via slot allocation PR/i.test(String(project.description || '').trim());
                const staleHelp = /^Explore open issues and open a pull request on GitHub\.?$/i.test(
                  String(project.help_needed || '').trim(),
                );
                const patch = {};
                if (staleTitle) {
                  patch.title = repoInspect.readme_title || repoInspect.title;
                }
                if (staleDesc) {
                  patch.description = buildRepoDescriptionFallback({
                    repoInspect,
                    slot: s,
                    pullNumber: s.booked_pr_number,
                    parsedDescription: project.description,
                  });
                  if (repoInspect.tech_stack?.length) {
                    patch.tech_stack = repoInspect.tech_stack;
                  }
                }
                if (staleHelp && repoInspect.help_needed_suggestion) {
                  patch.help_needed = repoInspect.help_needed_suggestion;
                }
                if (Object.keys(patch).length > 0) {
                  await service.rest(`projects?id=eq.${encodeURIComponent(project.id)}`, {
                    method: 'PATCH',
                    headers: { Prefer: 'return=minimal' },
                    body: JSON.stringify(patch),
                  }).catch(() => {});
                }
              }
            }
          }
        }
      }
      return {
        booked,
        closed_duplicates: closedDuplicates,
        templates_updated: templatesUpdated,
        workflows_updated: workflowsUpdated,
        warnings,
      };
    }
    case 'review_project': {
      if (!['approved', 'rejected', 'changes_requested'].includes(body.decision)) {
        throw new WriteHttpError(400, 'Choose a valid review decision.');
      }
      await service.rpc('review_proposal', {
        p_actor: actor,
        p_project: uuid(body.project_id),
        p_decision: body.decision,
        p_feedback: text(
          body.feedback ?? '',
          'Feedback',
          body.decision === 'approved' ? 0 : 1,
          3000,
        ),
      });
      return { success: true };
    }
    case 'update_project': {
      await service.rpc('edit_approved_project', {
        p_actor: actor,
        p_project: uuid(body.project_id),
        p_description: text(body.description, 'Description', 40, 3000),
        p_deployment_url: optionalHttpsUrl(body.deployment_url, 'Deployment URL'),
      });
      return { success: true };
    }
    case 'set_capacity': {
      if (!Number.isInteger(body.capacity) || body.capacity < 0 || body.capacity > 1000) {
        throw new WriteHttpError(400, 'Capacity must be a whole number between 0 and 1,000.');
      }
      await service.rpc('set_domain_capacity', {
        p_actor: actor,
        p_domain: domain(body.domain_id),
        p_capacity: body.capacity,
      });
      return { success: true };
    }
    case 'assign_mentor': {
      const targetUser = uuid(body.user_id);
      const targetDomain = domain(body.domain_id);
      const remove = body.remove === true;
      await service.rpc('assign_domain_mentor', {
        p_actor: actor,
        p_user: targetUser,
        p_domain: targetDomain,
        p_remove: remove,
      });
      if (remove) {
        await removeMentorGitHubAccess({
          config,
          service,
          userId: targetUser,
          domainId: targetDomain,
          fetchImpl,
          signal,
        }).catch(() => {});
        return { success: true, removed: true };
      }
      const githubAccess = await syncMentorGitHubAccess({
        config,
        service,
        userId: targetUser,
        domainId: targetDomain,
        fetchImpl,
        signal,
      });
      return { success: true, github_access: githubAccess };
    }
    case 'sync_mentor_access': {
      const roles = await service.rest(
        `user_roles?select=role&user_id=eq.${encodeURIComponent(actor)}&role=eq.admin`,
      );
      if (!Array.isArray(roles) || roles.length === 0) {
        throw new WriteHttpError(403, 'Administrator access required.');
      }
      const rows = body.user_id && body.domain_id
        ? [{ user_id: uuid(body.user_id), domain_id: domain(body.domain_id) }]
        : await service.rest('domain_mentors?select=user_id,domain_id');
      const results = [];
      for (const row of Array.isArray(rows) ? rows : []) {
        results.push(
          await syncMentorGitHubAccess({
            config,
            service,
            userId: row.user_id,
            domainId: row.domain_id,
            fetchImpl,
            signal,
          }),
        );
      }
      return { success: true, synced: results };
    }
    case 'update_settings': {
      const settings = body.settings;
      if (
        !settings || typeof settings.registration_open !== 'boolean' ||
        typeof settings.starts_at !== 'string' ||
        !Number.isFinite(Date.parse(settings.starts_at)) ||
        (settings.ends_at !== null &&
          (typeof settings.ends_at !== 'string' ||
            !Number.isFinite(Date.parse(settings.ends_at)) ||
            Date.parse(settings.ends_at) <= Date.parse(settings.starts_at)))
      ) {
        throw new WriteHttpError(400, 'Choose valid camp dates and a registration setting.');
      }
      await service.rpc('change_camp_settings', {
        p_actor: actor,
        p_settings: {
          starts_at: settings.starts_at,
          ends_at: settings.ends_at,
          registration_open: settings.registration_open,
        },
      });
      return { success: true };
    }
    case 'score_pull_request': {
      const pullRequestId = uuid(body.pull_request_id);
      const rawScore = Number(body.score);
      if (!Number.isInteger(rawScore) || rawScore < 0 || rawScore > 10) {
        throw new WriteHttpError(400, 'Quality score must be a whole number between 0 and 10.');
      }
      const feedback = text(body.feedback ?? '', 'Feedback', 0, 1000);
      const scored = await service.rpc('score_pull_request', {
        p_actor: actor,
        p_pull_request: pullRequestId,
        p_score: rawScore,
        p_feedback: feedback,
      });
      return { success: true, score: scored };
    }
    case 'save_resource_progress': {
      const plan = resourcePlanId(body.plan_id);
      const status = resourceStatus(body.status);
      const rawProof = text(body.transcript_url ?? '', 'Proof URL', 0, 500);
      const proof = validateResourceProofInput({ status, proofUrl: rawProof });
      if (!proof.ok) {
        throw new WriteHttpError(400, proof.error);
      }
      const progress = await service.rpc('upsert_resource_progress', {
        p_actor: actor,
        p_plan_id: plan,
        p_status: status,
        p_transcript_url: proof.url,
      });
      return { success: true, progress };
    }
    case 'verify_resource_progress': {
      const targetUser = uuid(body.user_id);
      const plan = resourcePlanId(body.plan_id);
      const verified = body.verified !== false;
      const reviewNote = text(body.review_note ?? '', 'Review note', 0, 500);
      const progress = await service.rpc('verify_resource_progress', {
        p_actor: actor,
        p_target_user: targetUser,
        p_plan_id: plan,
        p_verified: verified,
        p_review_note: reviewNote,
      });
      return { success: true, progress };
    }
    case 'save_announcement': {
      const id = body.id ? uuid(body.id) : null;
      const title = text(body.title, 'Announcement title', 3, 140);
      const message = text(body.body, 'Announcement message', 10, 2000);
      const category = announcementCategory(body.category);
      const linkUrl = optionalHttpsUrl(body.link_url ?? '', 'Announcement URL');
      const linkLabel = linkUrl ? text(body.link_label ?? '', 'Link label', 0, 60) : '';
      const pinned = body.pinned === true;
      const isActive = body.is_active !== false;
      const announcement = await service.rpc('upsert_announcement', {
        p_actor: actor,
        p_id: id,
        p_title: title,
        p_body: message,
        p_category: category,
        p_link_url: linkUrl,
        p_link_label: linkLabel,
        p_pinned: pinned,
        p_is_active: isActive,
      });
      return { success: true, announcement };
    }
    case 'delete_announcement': {
      await service.rpc('delete_announcement', {
        p_actor: actor,
        p_id: uuid(body.id),
      });
      return { success: true };
    }
    case 'upsert_cp_problem': {
      const id = body.id ? uuid(body.id) : null;
      const weekNumber = Number(body.week_number);
      if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 10) {
        throw new WriteHttpError(400, 'Week number must be a whole number between 1 and 10.');
      }
      const problemCode = text(body.problem_code, 'Problem code', 1, 24).toUpperCase();
      const title = text(body.title, 'Problem title', 3, 140);
      const difficulty = String(body.difficulty || 'easy').trim().toLowerCase();
      if (!['easy', 'medium', 'hard'].includes(difficulty)) {
        throw new WriteHttpError(400, 'Choose easy, medium, or hard difficulty.');
      }
      const statement = text(body.statement, 'Problem statement', 10, 12000);
      let deadlineAt = null;
      if (body.deadline_at) {
        if (typeof body.deadline_at !== 'string' || !Number.isFinite(Date.parse(body.deadline_at))) {
          throw new WriteHttpError(400, 'Enter a valid deadline timestamp.');
        }
        deadlineAt = new Date(body.deadline_at).toISOString();
      }
      let editorialUnlockAt = null;
      if (body.editorial_unlock_at) {
        if (
          typeof body.editorial_unlock_at !== 'string' ||
          !Number.isFinite(Date.parse(body.editorial_unlock_at))
        ) {
          throw new WriteHttpError(400, 'Enter a valid editorial unlock timestamp.');
        }
        editorialUnlockAt = new Date(body.editorial_unlock_at).toISOString();
      }
      let normalizedTests = null;
      if (body.test_cases !== undefined && body.test_cases !== null) {
        try {
          normalizedTests = normalizeCpTestCases(body.test_cases);
        } catch (err) {
          throw new WriteHttpError(
            400,
            err instanceof Error ? err.message : 'Check your test cases.',
          );
        }
      }
      const topicTags = normalizeTopicTags(body.topic_tags);
      const problem = await service.rpc('upsert_cp_problem', {
        p_actor: actor,
        p_id: id,
        p_week_number: weekNumber,
        p_problem_code: problemCode,
        p_title: title,
        p_difficulty: difficulty,
        p_statement: statement,
        p_input_format: optionalText(body.input_format, 'Input format', 3000).trim(),
        p_output_format: optionalText(body.output_format, 'Output format', 3000).trim(),
        p_constraints_text: optionalText(body.constraints_text, 'Constraints', 2000).trim(),
        p_sample_input: optionalText(body.sample_input, 'Sample input', 4000),
        p_sample_output: optionalText(body.sample_output, 'Sample output', 4000),
        p_additional_requirements: optionalText(
          body.additional_requirements,
          'Additional requirements',
          3000,
        ).trim(),
        p_deadline_at: deadlineAt,
        p_is_published: body.is_published !== false,
        p_topic_tags: topicTags,
        p_editorial_md: optionalText(body.editorial_md, 'Editorial', 20000).trim(),
        p_editorial_published: Boolean(body.editorial_published),
        p_editorial_unlock_at: editorialUnlockAt,
        p_test_cases: normalizedTests,
      });
      return { success: true, problem };
    }
    case 'delete_cp_problem': {
      await service.rpc('delete_cp_problem', {
        p_actor: actor,
        p_id: uuid(body.id),
      });
      return { success: true };
    }
    case 'submit_cp_solution': {
      const problemId = uuid(body.problem_id);
      const language = String(body.language || '').trim().toLowerCase();
      if (!CP_LANGUAGE_IDS.has(language)) {
        throw new WriteHttpError(400, 'Choose a supported programming language.');
      }
      if (
        typeof body.source_code !== 'string' ||
        body.source_code.trim().length < 5 ||
        body.source_code.length > 30000
      ) {
        throw new WriteHttpError(400, 'Source code must contain 5–30000 characters.');
      }
      let screenshotUrls = [];
      if (Array.isArray(body.screenshot_urls) && body.screenshot_urls.length > 0) {
        try {
          screenshotUrls = normalizeCpScreenshotUrls(body.screenshot_urls, config.url, false);
        } catch (err) {
          throw new WriteHttpError(
            400,
            err instanceof Error ? err.message : 'Check your attached screenshots.',
          );
        }
      }
      const submission = await service.rpc('submit_cp_solution', {
        p_actor: actor,
        p_problem_id: problemId,
        p_language: language,
        p_source_code: body.source_code,
        p_program_output: optionalText(body.program_output, 'Program output', 10000),
        p_claimed_time_complexity: text(
          body.claimed_time_complexity ?? '',
          'Time complexity',
          0,
          120,
        ),
        p_claimed_space_complexity: text(
          body.claimed_space_complexity ?? '',
          'Space complexity',
          0,
          120,
        ),
        p_approach_notes: optionalText(body.approach_notes, 'Approach notes', 4000).trim(),
        p_screenshot_urls: screenshotUrls,
      });
      return { success: true, submission };
    }
    case 'grade_cp_submission': {
      const submissionId = uuid(body.submission_id);
      const correctnessScore =
        body.correctness_score === undefined || body.correctness_score === null || body.correctness_score === ''
          ? null
          : cpScore(body.correctness_score, 'Correctness');
      const timeScore = cpScore(body.time_complexity_score, 'Time complexity');
      const spaceScore = cpScore(body.space_complexity_score, 'Space complexity');
      const structureScore = cpScore(body.structure_score, 'Overall structure');
      const status = String(body.status || 'evaluated').trim().toLowerCase();
      if (!['evaluated', 'needs_revision'].includes(status)) {
        throw new WriteHttpError(400, 'Choose evaluated or needs_revision.');
      }
      const feedback = optionalText(body.mentor_feedback ?? '', 'Mentor feedback', 2000).trim();
      const submission = await service.rpc('grade_cp_submission', {
        p_actor: actor,
        p_submission_id: submissionId,
        p_correctness_score: correctnessScore,
        p_time_score: timeScore,
        p_space_score: spaceScore,
        p_structure_score: structureScore,
        p_feedback: feedback,
        p_status: status,
      });
      return { success: true, submission };
    }
    case 'requeue_cp_judge': {
      const submissionId = uuid(body.submission_id);
      const submission = await service.rpc('requeue_cp_judge_submission', {
        p_actor: actor,
        p_submission_id: submissionId,
      });
      return { success: true, submission };
    }
    case 'bulk_finalize_failed_cp': {
      const problemId = body.problem_id ? uuid(body.problem_id) : null;
      const weekNumber =
        body.week_number === undefined || body.week_number === null || body.week_number === ''
          ? null
          : Number(body.week_number);
      if (weekNumber !== null && (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 10)) {
        throw new WriteHttpError(400, 'Week number must be between 1 and 10.');
      }
      const summary = await service.rpc('bulk_finalize_failed_cp_submissions', {
        p_actor: actor,
        p_problem_id: problemId,
        p_week: weekNumber,
      });
      return { success: true, ...summary };
    }
    case 'upsert_cp_editorial_resource': {
      const id = body.id ? uuid(body.id) : null;
      const weekNumber = Number(body.week_number);
      if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 10) {
        throw new WriteHttpError(400, 'Week number must be a whole number between 1 and 10.');
      }
      const title = text(body.title, 'Editorial title', 3, 140);
      const description = optionalText(body.description, 'Editorial summary', 2000).trim();
      const resourceKind = String(body.resource_kind || 'pdf').trim().toLowerCase();
      if (!['pdf', 'doc', 'link'].includes(resourceKind)) {
        throw new WriteHttpError(400, 'Choose pdf, doc, or link as the resource type.');
      }
      let resourceUrl;
      try {
        resourceUrl = normalizeCpEditorialResourceUrl(body.resource_url, false);
      } catch (err) {
        throw new WriteHttpError(
          400,
          err instanceof Error ? err.message : 'Enter a valid https:// PDF or Docs URL.',
        );
      }
      const fileName = optionalText(body.file_name, 'File name', 180).trim();
      let unlockAt = null;
      if (body.unlock_at) {
        if (typeof body.unlock_at !== 'string' || !Number.isFinite(Date.parse(body.unlock_at))) {
          throw new WriteHttpError(400, 'Enter a valid unlock timestamp.');
        }
        unlockAt = new Date(body.unlock_at).toISOString();
      }
      const resource = await service.rpc('upsert_cp_editorial_resource', {
        p_actor: actor,
        p_id: id,
        p_week_number: weekNumber,
        p_title: title,
        p_description: description,
        p_resource_kind: resourceKind,
        p_resource_url: resourceUrl,
        p_file_name: fileName,
        p_is_published: body.is_published !== false,
        p_unlock_at: unlockAt,
      });
      return { success: true, resource };
    }
    case 'delete_cp_editorial_resource': {
      await service.rpc('delete_cp_editorial_resource', {
        p_actor: actor,
        p_id: uuid(body.id),
      });
      return { success: true };
    }
    default:
      throw new WriteHttpError(400, 'Unknown camp operation.');
  }
}
