import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { parseRepository, safeExternalUrl } from '../_shared/validation.ts';

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const url = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedOrigins =
  (Deno.env.get('FRONTEND_URLS') || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(
    (value) => value.trim(),
  );
const text = (value: unknown, name: string, min: number, max: number) => {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new HttpError(400, `${name} must contain ${min}–${max} characters.`);
  }
  return value.trim();
};
const uuid = (value: unknown) => {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) throw new HttpError(400, 'Choose a valid project or user.');
  return value;
};
const domain = (value: unknown) => {
  if (!['web-dev', 'game-dev', 'ai-ml'].includes(String(value))) {
    throw new HttpError(400, 'Choose a camp domain.');
  }
  return String(value);
};
const deployment = (value: unknown) => {
  if (!value) return '';
  const result = text(value, 'Deployment URL', 1, 500);
  if (!safeExternalUrl(result)) throw new HttpError(400, 'Deployment links must use HTTPS.');
  return result;
};
async function rpc(name: string, parameters: object) {
  const { data, error } = await admin.rpc(name, parameters);
  if (error) {
    if (error.code === '23505') {
      throw new HttpError(
        409,
        'This repository is already registered, or you already have an active project.',
      );
    }
    if (
      error.code === '23514' || error.code === '23502' || error.code === '22P02' ||
      error.code === '22007'
    ) throw new HttpError(400, 'Check the project fields, capacity, and camp dates.');
    if (error.code === '23503') {
      throw new HttpError(
        400,
        'The selected project, domain, or registered user no longer exists.',
      );
    }
    if (error.code === 'P0001') {
      throw new HttpError(error.message.startsWith('Too many') ? 429 : 400, error.message);
    }
    console.error('Camp operation failed', name, error.code);
    throw new HttpError(500, 'The camp could not save this change. Please retry.');
  }
  return data;
}
Deno.serve(async (request) => {
  const origin = request.headers.get('origin');
  const cors: Record<string, string> = {
    'Content-Type': 'application/json',
    'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  if (origin && allowedOrigins.includes(origin)) cors['Access-Control-Allow-Origin'] = origin;
  const respond = (data: object, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: cors });
  if (origin && !allowedOrigins.includes(origin)) {
    return respond({ error: 'This origin is not configured for the camp.' }, 403);
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return respond({ error: 'Use POST for camp operations.' }, 405);
  try {
    const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!bearer) throw new HttpError(401, 'Sign in with GitHub to continue.');
    const { data: auth, error: authError } = await admin.auth.getUser(bearer);
    if (authError || !auth.user) {
      throw new HttpError(401, 'Your session expired. Sign in with GitHub again.');
    }
    const identity = auth.user.identities?.find((item) => item.provider === 'github');
    const githubId = String(identity?.identity_data?.sub ?? '');
    if (!/^\d+$/.test(githubId)) {
      throw new HttpError(403, 'Connect a verified GitHub identity to continue.');
    }
    const actor = auth.user.id;
    const { data: profile } = await admin.from('profiles').select('github_id').eq('id', actor)
      .single();
    if (!profile || String(profile.github_id) !== githubId) {
      throw new HttpError(403, 'Your GitHub profile is not ready. Contact the camp administrator.');
    }
    await rpc('check_api_rate_limit', { p_actor: actor });
    const raw = await request.text();
    if (raw.length > 20000) throw new HttpError(413, 'This request is too large.');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'Send a valid JSON request.');
    }
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Send a valid camp operation.');
    switch (body.action) {
      case 'submit_project': {
        const input = body.input;
        if (!input || typeof input !== 'object') {
          throw new HttpError(400, 'Add your project details.');
        }
        let repository;
        try {
          repository = parseRepository(text(input.repo_url, 'Repository URL', 1, 300));
        } catch (error) {
          throw new HttpError(400, (error as Error).message);
        }
        if (!Array.isArray(input.tech_stack) || input.tech_stack.length > 10) {
          throw new HttpError(400, 'Add up to ten technologies.');
        }
        const clean = {
          id: input.id ? uuid(input.id) : undefined,
          title: text(input.title, 'Project name', 3, 100),
          description: text(input.description, 'Description', 40, 3000),
          domain_id: domain(input.domain_id),
          tech_stack: [
            ...new Set(
              input.tech_stack.filter((s: unknown) => typeof s === 'string' && s.trim()).map((
                s: string,
              ) => text(s, 'Technology', 1, 30)),
            ),
          ],
          help_needed: text(input.help_needed, 'Contribution opportunities', 1, 1000),
          deployment_url: deployment(input.deployment_url),
        };
        const token = Deno.env.get('GITHUB_READ_TOKEN');
        const response = await fetch(
          `https://api.github.com/repos/${repository.owner}/${repository.name}`,
          {
            headers: {
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28',
              'User-Agent': 'OpenSourceCodeCamp',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            signal: AbortSignal.timeout(10000),
          },
        );
        if (response.status === 404) {
          throw new HttpError(
            400,
            'Repository not found. Make sure it is public and the URL is correct.',
          );
        }
        if (response.status === 403 || response.status === 429) {
          throw new HttpError(
            503,
            'GitHub verification is temporarily rate limited. Please try again later.',
          );
        }
        if (!response.ok) {
          throw new HttpError(503, 'GitHub verification is unavailable. Please retry shortly.');
        }
        const repo = await response.json();
        if (
          repo.private || repo.archived || repo.disabled || repo.owner?.type !== 'User' ||
          String(repo.owner.id) !== githubId
        ) {
          throw new HttpError(
            400,
            'Use an active public repository owned by your personal GitHub account.',
          );
        }
        const id = await rpc('submit_proposal', {
          p_actor: actor,
          p_input: clean,
          p_repository: repo,
        });
        return respond({ project_id: id });
      }
      case 'review_project': {
        if (!['approved', 'rejected', 'changes_requested'].includes(body.decision)) {
          throw new HttpError(400, 'Choose a valid review decision.');
        }
        await rpc('review_proposal', {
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
        break;
      }
      case 'update_project':
        await rpc('edit_approved_project', {
          p_actor: actor,
          p_project: uuid(body.project_id),
          p_description: text(body.description, 'Description', 40, 3000),
          p_deployment_url: deployment(body.deployment_url),
        });
        break;
      case 'set_capacity':
        if (!Number.isInteger(body.capacity) || body.capacity < 0 || body.capacity > 1000) {
          throw new HttpError(400, 'Capacity must be a whole number between 0 and 1,000.');
        }
        await rpc('set_domain_capacity', {
          p_actor: actor,
          p_domain: domain(body.domain_id),
          p_capacity: body.capacity,
        });
        break;
      case 'assign_mentor':
        await rpc('assign_domain_mentor', {
          p_actor: actor,
          p_user: uuid(body.user_id),
          p_domain: domain(body.domain_id),
          p_remove: body.remove === true,
        });
        break;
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
        ) throw new HttpError(400, 'Choose valid camp dates and a registration setting.');
        await rpc('change_camp_settings', {
          p_actor: actor,
          p_settings: {
            starts_at: settings.starts_at,
            ends_at: settings.ends_at,
            registration_open: settings.registration_open,
          },
        });
        break;
      }
      default:
        throw new HttpError(400, 'Unknown camp operation.');
    }
    return respond({ success: true });
  } catch (error) {
    if (error instanceof HttpError) return respond({ error: error.message }, error.status);
    console.error('Unexpected camp API error', error instanceof Error ? error.name : 'Unknown');
    return respond({ error: 'The camp could not complete this request. Please try again.' }, 500);
  }
});
