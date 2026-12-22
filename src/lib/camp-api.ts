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
  'get_cp_arena',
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

const TESTING_TOKEN_KEY = 'oscc-testing-access-token';
const testingLockListeners = new Set<() => void>();

export function onTestingLocked(listener: () => void): () => void {
  testingLockListeners.add(listener);
  return () => {
    testingLockListeners.delete(listener);
  };
}

function getStoredTestingToken(): string {
  try {
    return localStorage.getItem(TESTING_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredTestingToken(token: string) {
  try {
    if (token) localStorage.setItem(TESTING_TOKEN_KEY, token);
    else localStorage.removeItem(TESTING_TOKEN_KEY);
  } catch {
    /* Ignore storage access errors. */
  }
}

function withTestingTokenHeader(headers: Record<string, string> = {}): Record<string, string> {
  const token = getStoredTestingToken();
  if (!token) return headers;
  return { ...headers, 'X-Camp-Access-Token': token };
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
  if (response.status === 401 && code === 'TESTING_LOCKED') {
    setStoredTestingToken('');
    for (const notifyLocked of testingLockListeners) notifyLocked();
  }
  return new CampApiError(response.status, message, code);
}

export interface TestingAccessStatus {
  stage: 'testing' | 'hosted';
  unlocked: boolean;
  configured: boolean;
  access_token?: string;
}

export async function fetchTestingAccessStatus(signal?: AbortSignal): Promise<TestingAccessStatus> {
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/access`, {
    method: 'GET',
    credentials: 'include',
    headers: withTestingTokenHeader(),
    signal,
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not verify site access status.');
  }
  return response.json() as Promise<TestingAccessStatus>;
}

export async function waitForBackendHealth(options: {
  signal?: AbortSignal;
  onRetry?: (attempt: number) => void;
  maxWaitMs?: number;
  delayMs?: number;
  timeoutMs?: number;
} = {}): Promise<{ ok: boolean; stage?: 'testing' | 'hosted' }> {
  const {
    signal,
    onRetry,
    maxWaitMs = 55_000,
    delayMs = 2_500,
    timeoutMs = 8_000,
  } = options;
  const base = resolveApiBase();
  const startedAt = Date.now();
  let attempt = 0;

  while (true) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    attempt += 1;

    const attemptController = new AbortController();
    const timer = setTimeout(() => attemptController.abort(), timeoutMs);
    const onParentAbort = () => attemptController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const response = await fetch(`${base}/health`, {
        method: 'GET',
        cache: 'no-store',
        signal: attemptController.signal,
      });
      if (response.ok) {
        const body = await response.json().catch(() => ({}));
        return { ok: Boolean(body?.ok ?? true), stage: body?.stage };
      }
      if (response.status < 500 && response.status !== 429) {
        throw await parseError(response, 'Backend health check failed.');
      }
    } catch (caught) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (caught instanceof CampApiError) throw caught;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }

    if (Date.now() - startedAt >= maxWaitMs) {
      throw new CampApiError(503, 'The backend server is taking too long to respond. Please retry.');
    }

    onRetry?.(attempt);
    await new Promise<void>((resolve, reject) => {
      const waitTimer = setTimeout(() => {
        signal?.removeEventListener('abort', abortWait);
        resolve();
      }, delayMs);
      const abortWait = () => {
        clearTimeout(waitTimer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal?.addEventListener('abort', abortWait, { once: true });
    });
  }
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
  const data = (await response.json()) as TestingAccessStatus;
  if (data.access_token) setStoredTestingToken(data.access_token);
  return data;
}

export async function lockTestingSite(): Promise<TestingAccessStatus> {
  setStoredTestingToken('');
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
  const headers: Record<string, string> = withTestingTokenHeader();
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
  const headers: Record<string, string> = withTestingTokenHeader();
  if (options.accessToken && (!publicRead || name === 'get_project_details' || name === 'get_cp_arena')) {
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
    headers: withTestingTokenHeader(),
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
    headers: withTestingTokenHeader({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(githubProviderToken ? { 'X-GitHub-Provider-Token': githubProviderToken } : {}),
    }),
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
    headers: withTestingTokenHeader({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    }),
    body: JSON.stringify({ action, ...payload }),
  });
  if (!response.ok) {
    throw await parseError(response, 'The camp could not save this change. Please retry.');
  }
  return response.json().catch(() => ({}));
}


export interface CpScreenshotUploadResult {
  url: string;
  path: string;
  mime_type: string;
  bytes: number;
}

export async function uploadCpScreenshotFile(
  contentBase64: string,
  filename: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<CpScreenshotUploadResult> {
  if (!accessToken) {
    throw new CampApiError(401, 'Sign in with GitHub to upload screenshots.', '42501');
  }
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/upload-cp-screenshot`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...withTestingTokenHeader(),
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      content_base64: contentBase64,
      filename,
    }),
    signal,
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not upload screenshot.');
  }
  return response.json() as Promise<CpScreenshotUploadResult>;
}

export async function fetchImportedCpProblem(
  platform: 'auto' | 'leetcode' | 'codeforces',
  ref: string,
  accessToken: string,
  signal?: AbortSignal,
) {
  if (!accessToken) {
    throw new CampApiError(401, 'Sign in with GitHub to fetch problems.', '42501');
  }
  const base = resolveApiBase();
  const response = await fetch(`${base}/camp/import-cp-problem`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      ...withTestingTokenHeader(),
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ platform, ref }),
    signal,
  });
  if (!response.ok) {
    throw await parseError(response, 'Could not fetch problem from LeetCode/Codeforces.');
  }
  return response.json() as Promise<import('../types').CpImportedProblem>;
}
