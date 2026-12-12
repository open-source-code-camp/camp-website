import type {
  CampSettings,
  Domain,
  InspectedRepoDetails,
  MentorAssignment,
  Profile,
  ReadResults,
  UserRole,
} from '../types';

export interface CampBootstrapResult {
  domains: Domain[];
  settings: CampSettings;
  profile: Profile | null;
  roles: UserRole[];
  mentors: MentorAssignment[];
}

export class CampApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PUBLIC_READS = new Set<keyof ReadResults>([
  'get_home_summary',
  'list_projects',
  'get_project_details',
  'get_leaderboard',
  'get_contributor',
]);

export function isPublicRead(name: keyof ReadResults): boolean {
  return PUBLIC_READS.has(name);
}

export function resolveApiBase(rawBase = import.meta.env.VITE_API_BASE_URL as string | undefined): string {
  const value = (rawBase || '').trim();
  if (!value) return '/api';
  if (value.startsWith('/')) return value.replace(/\/+$/, '') || '/api';
  const parsed = new URL(value);
  if (
    parsed.protocol !== 'https:' &&
    !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))
  ) {
    throw new Error('VITE_API_BASE_URL must use HTTPS or localhost.');
  }
  const clean = value.replace(/\/+$/, '');
  return parsed.pathname === '/' || parsed.pathname === '' ? `${clean}/api` : clean;
}

async function parseError(response: Response, fallback: string): Promise<CampApiError> {
  let message = fallback;
  let code = '';
  try {
    const body = await response.json();
    if (typeof body?.error === 'string' && body.error) message = body.error;
    if (typeof body?.code === 'string') code = body.code;
  } catch {
    /* Keep fallback message when response body is not JSON. */
  }
  return new CampApiError(response.status, message, code);
}

export interface TestingAccessStatus {
  stage: 'testing' | 'hosted';
  unlocked: boolean;
  configured: boolean;
}

export async function fetchTestingAccessStatus(signal?: AbortSignal): Promise<TestingAccessStatus> {
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/access`, {
    method: 'GET',
    credentials: 'include',
    signal,
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not verify site access status.');
  }
  return response.json() as Promise<TestingAccessStatus>;
}

export async function unlockTestingSite(passcode: string): Promise<TestingAccessStatus> {
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/access`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not unlock testing site.');
  }
  return response.json() as Promise<TestingAccessStatus>;
}

export async function lockTestingSite(): Promise<TestingAccessStatus> {
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/access`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not lock testing site.');
  }
  return response.json() as Promise<TestingAccessStatus>;
}

export async function fetchCampBootstrap(
  accessToken?: string,
  signal?: AbortSignal,
): Promise<CampBootstrapResult> {
  const base = resolveApiBase();
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await fetch(`${base}/camp/bootstrap`, {
    method: 'GET',
    credentials: 'include',
    headers,
    signal,
  });
  if (!response.ok) {
    throw await parseError(
      response,
      'Could not load camp configuration or your account. Check the backend setup and retry.',
    );
  }
  return response.json() as Promise<CampBootstrapResult>;
}

export async function fetchCampRead<N extends keyof ReadResults>(
  name: N,
  args: Record<string, unknown>,
  options: {
    accessToken?: string;
    githubProviderToken?: string;
    signal?: AbortSignal;
    force?: boolean;
  } = {},
): Promise<ReadResults[N]> {
  const base = resolveApiBase();
  const publicRead = isPublicRead(name);
  const headers: Record<string, string> = {};
  if (options.accessToken && (!publicRead || name === 'get_project_details')) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  if (!publicRead && options.githubProviderToken) {
    headers['X-GitHub-Provider-Token'] = options.githubProviderToken;
  }

  let response: Response;
  if (publicRead) {
    const query = new URLSearchParams({ args: JSON.stringify(args ?? {}) });
    if (options.force) query.set('fresh', '1');
    response = await fetch(`${base}/camp/read/${encodeURIComponent(name)}?${query.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers,
      signal: options.signal,
    });
  } else {
    headers['Content-Type'] = 'application/json';
    const suffix = options.force ? '?fresh=1' : '';
    response = await fetch(`${base}/camp/read/${encodeURIComponent(name)}${suffix}`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ args: args ?? {} }),
      signal: options.signal,
    });
  }

  if (!response.ok) {
    throw await parseError(response, 'Could not load this section. Please retry.');
  }
  return response.json() as Promise<ReadResults[N]>;
}

export interface DiagnosticProbe {
  ok: boolean;
  status: number;
  latencyMs?: number;
  error?: string;
  domainsCount?: number;
  hasStats?: boolean;
  githubEnabled?: boolean;
  configured?: boolean;
}

export interface CampDiagnosticsResult {
  ok: boolean;
  checkedAt: string;
  backend: {
    ok: boolean;
    cache: Record<string, number>;
    config: {
      hasUrl: boolean;
      hasAnonKey: boolean;
      hasServiceRoleKey: boolean;
      hasGithubReadToken: boolean;
    };
  };
  checks: {
    supabaseRest: DiagnosticProbe;
    supabaseRpc: DiagnosticProbe;
    supabaseAuth: DiagnosticProbe;
    supabaseServiceRole: DiagnosticProbe;
  };
}

export async function fetchCampDiagnostics(
  signal?: AbortSignal,
): Promise<{ status: number; data: CampDiagnosticsResult }> {
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/diagnostics`, {
    method: 'GET',
    credentials: 'include',
    signal,
  });
  const data = await response.json() as CampDiagnosticsResult;
  return { status: response.status, data };
}

export async function inspectGitHubRepo(
  repoUrl: string,
  accessToken?: string,
  githubProviderToken?: string,
  signal?: AbortSignal,
): Promise<InspectedRepoDetails> {
  if (!accessToken) throw new Error('Sign in with GitHub to inspect repositories.');
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/inspect-repo`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(githubProviderToken ? { 'X-GitHub-Provider-Token': githubProviderToken } : {}),
    },
    body: JSON.stringify({ repo_url: repoUrl }),
    signal,
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not fetch details from GitHub for that URL.');
  }
  return response.json() as Promise<InspectedRepoDetails>;
}

export async function invokeCampWrite(
  action: string,
  payload: object,
  accessToken?: string,
): Promise<Record<string, unknown>> {
  if (!accessToken) throw new Error('Sign in to continue.');
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/write`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ action, ...payload }),
  });
  if (!response.ok) {
    throw await parseError(response, 'The camp could not save this change. Please retry.');
  }
  return response.json().catch(() => ({}));
}

