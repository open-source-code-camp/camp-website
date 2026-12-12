import { parseRepository, safeExternalUrl } from './validation.mjs';

export class WriteHttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MAX_WRITE_BODY_BYTES = 20_000;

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
    throw new WriteHttpError(400, 'Choose a valid project or user.');
  }
  return value;
}

function domain(value) {
  if (!['web-dev', 'game-dev', 'ai-ml'].includes(String(value))) {
    throw new WriteHttpError(400, 'Choose a camp domain.');
  }
  return String(value);
}

function deployment(value) {
  if (!value) return '';
  const result = text(value, 'Deployment URL', 1, 500);
  if (!safeExternalUrl(result)) throw new WriteHttpError(400, 'Deployment links must use HTTPS.');
  return result;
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

export async function handleCampWrite({
  config,
  bearer,
  rawBody,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!bearer) throw new WriteHttpError(401, 'Sign in with GitHub to continue.');
  if (!config.serviceRoleKey) {
    throw new WriteHttpError(
      503,
      'The camp write service is missing SUPABASE_SERVICE_ROLE_KEY.',
    );
  }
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

  const serviceHeaders = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    'Content-Type': 'application/json',
  };

  async function serviceRpc(name, parameters) {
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
          'This repository is already registered, or you already have an active project.',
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
          'The selected project, domain, or registered user no longer exists.',
        );
      }
      if (code === 'P0001') {
        throw new WriteHttpError(message.startsWith('Too many') ? 429 : 400, message);
      }
      console.error('Camp operation failed', name, code || response.status);
      throw new WriteHttpError(500, 'The camp could not save this change. Please retry.');
    }
    return data;
  }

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
  const profileRes = await fetchImpl(
    `${config.url}/rest/v1/profiles?select=github_id&id=eq.${encodeURIComponent(actor)}&limit=1`,
    {
      method: 'GET',
      headers: serviceHeaders,
      signal: signal ?? AbortSignal.timeout(10_000),
    },
  );
  const profiles = await readJsonSafe(profileRes);
  const profile = Array.isArray(profiles) ? profiles[0] ?? null : profiles;
  if (!profileRes.ok || !profile || String(profile.github_id) !== githubId) {
    throw new WriteHttpError(
      403,
      'Your GitHub profile is not ready. Contact the camp administrator.',
    );
  }

  await serviceRpc('check_api_rate_limit', { p_actor: actor });

  switch (body.action) {
    case 'submit_project': {
      const input = body.input;
      if (!input || typeof input !== 'object') {
        throw new WriteHttpError(400, 'Add your project details.');
      }
      let repository;
      try {
        repository = parseRepository(text(input.repo_url, 'Repository URL', 1, 300));
      } catch (error) {
        throw new WriteHttpError(400, error instanceof Error ? error.message : 'Invalid repository URL.');
      }
      if (!Array.isArray(input.tech_stack) || input.tech_stack.length > 10) {
        throw new WriteHttpError(400, 'Add up to ten technologies.');
      }
      const clean = {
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
        deployment_url: deployment(input.deployment_url),
      };

      const response = await fetchImpl(
        `https://api.github.com/repos/${repository.owner}/${repository.name}`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'OpenSourceCodeCamp',
            ...(config.githubReadToken ? { Authorization: `Bearer ${config.githubReadToken}` } : {}),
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
      const id = await serviceRpc('submit_proposal', {
        p_actor: actor,
        p_input: clean,
        p_repository: repo,
      });
      return { project_id: id };
    }
    case 'review_project': {
      if (!['approved', 'rejected', 'changes_requested'].includes(body.decision)) {
        throw new WriteHttpError(400, 'Choose a valid review decision.');
      }
      await serviceRpc('review_proposal', {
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
      await serviceRpc('edit_approved_project', {
        p_actor: actor,
        p_project: uuid(body.project_id),
        p_description: text(body.description, 'Description', 40, 3000),
        p_deployment_url: deployment(body.deployment_url),
      });
      return { success: true };
    }
    case 'set_capacity': {
      if (!Number.isInteger(body.capacity) || body.capacity < 0 || body.capacity > 1000) {
        throw new WriteHttpError(400, 'Capacity must be a whole number between 0 and 1,000.');
      }
      await serviceRpc('set_domain_capacity', {
        p_actor: actor,
        p_domain: domain(body.domain_id),
        p_capacity: body.capacity,
      });
      return { success: true };
    }
    case 'assign_mentor': {
      await serviceRpc('assign_domain_mentor', {
        p_actor: actor,
        p_user: uuid(body.user_id),
        p_domain: domain(body.domain_id),
        p_remove: body.remove === true,
      });
      return { success: true };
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
      await serviceRpc('change_camp_settings', {
        p_actor: actor,
        p_settings: {
          starts_at: settings.starts_at,
          ends_at: settings.ends_at,
          registration_open: settings.registration_open,
        },
      });
      return { success: true };
    }
    default:
      throw new WriteHttpError(400, 'Unknown camp operation.');
  }
}
