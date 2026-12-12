import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { PageHeading } from '../components/UI';
import { useCamp } from '../context/CampContext';
import {
  type CampDiagnosticsResult,
  fetchCampDiagnostics,
  resolveApiBase,
} from '../lib/camp-api';
import { configurationError, isLive, supabase } from '../lib/supabase';

interface ClientCheckState {
  loading: boolean;
  backendHealth?: { ok: boolean; status: number; latencyMs: number; error?: string };
  backendDiagnostics?: {
    status: number;
    data?: CampDiagnosticsResult;
    error?: string;
  };
  frontendSupabaseAuth?: {
    ok: boolean;
    status: number;
    latencyMs: number;
    sessionPresent: boolean;
    githubEnabled?: boolean;
    error?: string;
  };
}

function Badge({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`status ${ok ? 'status-approved' : 'status-rejected'}`}>{label}</span>;
}

export function Diagnostics() {
  const { preview } = useCamp();
  const [state, setState] = useState<ClientCheckState>({ loading: true });

  const runChecks = useCallback(async () => {
    setState({ loading: true });
    const apiBase = resolveApiBase();

    const healthPromise = (async () => {
      const start = Date.now();
      try {
        const res = await fetch(`${apiBase}/health`);
        return { ok: res.ok, status: res.status, latencyMs: Date.now() - start };
      } catch (caught) {
        return {
          ok: false,
          status: 0,
          latencyMs: Date.now() - start,
          error: caught instanceof Error ? caught.message : 'Cannot reach Node backend.',
        };
      }
    })();

    const diagnosticsPromise = (async () => {
      try {
        return await fetchCampDiagnostics();
      } catch (caught) {
        return {
          status: 0,
          error: caught instanceof Error ? caught.message : 'Cannot reach diagnostics endpoint.',
        };
      }
    })();

    const supabaseAuthPromise = (async () => {
      if (!isLive || !supabase) {
        return {
          ok: false,
          status: 0,
          latencyMs: 0,
          sessionPresent: false,
          error: configurationError || 'App is in preview mode (Supabase client disabled).',
        };
      }
      const start = Date.now();
      try {
        const sessionRes = await supabase.auth.getSession();
        const url = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
        const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '');
        const authRes = await fetch(`${url}/auth/v1/settings`, {
          headers: { apikey: anonKey },
        });
        const body = await authRes.json().catch(() => null);
        return {
          ok: authRes.ok && !sessionRes.error,
          status: authRes.status,
          latencyMs: Date.now() - start,
          sessionPresent: Boolean(sessionRes.data.session),
          githubEnabled: Boolean(body?.external?.github),
          error: sessionRes.error?.message || (!authRes.ok ? 'Supabase Auth check failed.' : undefined),
        };
      } catch (caught) {
        return {
          ok: false,
          status: 0,
          latencyMs: Date.now() - start,
          sessionPresent: false,
          error: caught instanceof Error ? caught.message : 'Cannot reach Supabase Auth.',
        };
      }
    })();

    const [backendHealth, backendDiagnostics, frontendSupabaseAuth] = await Promise.all([
      healthPromise,
      diagnosticsPromise,
      supabaseAuthPromise,
    ]);

    setState({
      loading: false,
      backendHealth,
      backendDiagnostics,
      frontendSupabaseAuth,
    });
  }, []);

  useEffect(() => {
    void runChecks();
  }, [runChecks]);

  const diag = state.backendDiagnostics?.data;

  return (
    <div className='container page'>
      <PageHeading
        eyebrow='Connectivity checks'
        title='Backend & Supabase diagnostics.'
        description='Verifies browser-to-Node backend reachability, Node-to-Supabase database/RPC/auth checks, and browser-to-Supabase Auth.'
      >
        <button className='button secondary' onClick={() => void runChecks()} disabled={state.loading}>
          <RefreshCw size={16} />
          {state.loading ? 'Checking…' : 'Re-run checks'}
        </button>
      </PageHeading>

      {preview && (
        <div className='notice'>
          Frontend is currently running in <strong>preview</strong> mode (`VITE_APP_MODE=preview`).
          Browser Supabase Auth checks require `VITE_APP_MODE=live`, while backend checks still test
          your Node server at `{resolveApiBase()}`.
        </div>
      )}

      <div className='admin-grid'>
        <section className='panel'>
          <div className='panel-title'>
            <h2>1. Frontend → Node Backend</h2>
            <Badge
              ok={Boolean(state.backendHealth?.ok)}
              label={state.backendHealth?.ok ? 'Connected' : 'Failed'}
            />
          </div>
          <p>
            API base: <code>{resolveApiBase()}</code>
          </p>
          {state.backendHealth && (
            <p>
              <code>/api/health</code>: HTTP {state.backendHealth.status || '—'} ·{' '}
              {state.backendHealth.latencyMs}ms
              {state.backendHealth.error ? ` · ${state.backendHealth.error}` : ''}
            </p>
          )}
          {state.backendDiagnostics?.error && (
            <p className='form-error'>{state.backendDiagnostics.error}</p>
          )}
          {diag && (
            <ul>
              <li>SUPABASE_URL set: {diag.backend.config.hasUrl ? 'Yes' : 'No'}</li>
              <li>SUPABASE_ANON_KEY set: {diag.backend.config.hasAnonKey ? 'Yes' : 'No'}</li>
              <li>
                SUPABASE_SERVICE_ROLE_KEY set:{' '}
                {diag.backend.config.hasServiceRoleKey ? 'Yes' : 'No'}
              </li>
              <li>GITHUB_READ_TOKEN set: {diag.backend.config.hasGithubReadToken ? 'Yes' : 'Optional/No'}</li>
              <li>
                Cache entries: {diag.backend.cache.entries ?? 0} · hits: {diag.backend.cache.hits ?? 0}
              </li>
            </ul>
          )}
        </section>

        <section className='panel'>
          <div className='panel-title'>
            <h2>2. Frontend → Supabase Auth</h2>
            <Badge
              ok={Boolean(state.frontendSupabaseAuth?.ok)}
              label={state.frontendSupabaseAuth?.ok ? 'Connected' : 'Not ready'}
            />
          </div>
          {state.frontendSupabaseAuth && (
            <ul>
              <li>App mode: {isLive ? 'live' : 'preview'}</li>
              <li>HTTP status: {state.frontendSupabaseAuth.status || '—'}</li>
              <li>Latency: {state.frontendSupabaseAuth.latencyMs}ms</li>
              <li>
                GitHub provider enabled:{' '}
                {state.frontendSupabaseAuth.githubEnabled === undefined
                  ? '—'
                  : state.frontendSupabaseAuth.githubEnabled
                  ? 'Yes'
                  : 'No'}
              </li>
              <li>Active user session: {state.frontendSupabaseAuth.sessionPresent ? 'Yes' : 'No'}</li>
              {state.frontendSupabaseAuth.error && (
                <li className='form-error'>{state.frontendSupabaseAuth.error}</li>
              )}
            </ul>
          )}
        </section>

        <section className='panel'>
          <div className='panel-title'>
            <h2>3. Node Backend → Supabase</h2>
            <Badge ok={Boolean(diag?.ok)} label={diag?.ok ? 'All passed' : 'Check needed'} />
          </div>
          {diag
            ? (
              <ul>
                <li>
                  REST (<code>domains</code>): {diag.checks.supabaseRest.ok ? 'OK' : 'FAIL'} (HTTP{' '}
                  {diag.checks.supabaseRest.status}, {diag.checks.supabaseRest.latencyMs}ms
                  {diag.checks.supabaseRest.domainsCount !== undefined
                    ? `, ${diag.checks.supabaseRest.domainsCount} domains`
                    : ''}
                  {diag.checks.supabaseRest.error ? `, ${diag.checks.supabaseRest.error}` : ''})
                </li>
                <li>
                  RPC (<code>get_home_summary</code>):{' '}
                  {diag.checks.supabaseRpc.ok ? 'OK' : 'FAIL'} (HTTP{' '}
                  {diag.checks.supabaseRpc.status}, {diag.checks.supabaseRpc.latencyMs}ms
                  {diag.checks.supabaseRpc.error ? `, ${diag.checks.supabaseRpc.error}` : ''})
                </li>
                <li>
                  Auth settings: {diag.checks.supabaseAuth.ok ? 'OK' : 'FAIL'} (HTTP{' '}
                  {diag.checks.supabaseAuth.status}, {diag.checks.supabaseAuth.latencyMs}ms, GitHub{' '}
                  {diag.checks.supabaseAuth.githubEnabled ? 'enabled' : 'disabled'}
                  {diag.checks.supabaseAuth.error ? `, ${diag.checks.supabaseAuth.error}` : ''})
                </li>
                <li>
                  Service role key: {diag.checks.supabaseServiceRole.ok ? 'OK' : 'FAIL'} (
                  {diag.checks.supabaseServiceRole.configured ? 'configured' : 'missing'}
                  {diag.checks.supabaseServiceRole.status
                    ? `, HTTP ${diag.checks.supabaseServiceRole.status}`
                    : ''}
                  {diag.checks.supabaseServiceRole.error
                    ? `, ${diag.checks.supabaseServiceRole.error}`
                    : ''}
                  )
                </li>
              </ul>
            )
            : <p>{state.loading ? 'Running checks…' : 'Backend diagnostics unavailable.'}</p>}
        </section>
      </div>
    </div>
  );
}
