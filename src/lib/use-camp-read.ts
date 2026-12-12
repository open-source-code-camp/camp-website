import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCamp } from '../context/CampContext';
import type { ReadResults } from '../types';
import { CampApiError, fetchCampRead } from './camp-api';
import { previewRead } from './preview-reads';
import {
  buildReadCacheKey,
  FOCUS_COOLDOWN_MS,
  getCachedRead,
  setCachedRead,
  subscribeRead,
  tryLocalReadFilter,
} from './read-cache';
import { configurationError } from './supabase';

export function useCampRead<N extends keyof ReadResults>(
  name: N,
  args: Record<string, unknown> = {},
  enabled = true,
) {
  const camp = useCamp();
  const argsKey = JSON.stringify(args);
  const requestKey = JSON.stringify([name, argsKey, camp.user?.id, camp.issueToken || '']);
  const [state, setState] = useState<
    { key: string; data: ReadResults[N] | null; loading: boolean; error: string }
  >({ key: '', data: null, loading: false, error: '' });
  const [attempt, setAttempt] = useState(0);
  const lastAttemptRef = useRef(0);
  const lastLoadedAtRef = useRef(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const local = useMemo(() => {
    if (!camp.preview || !enabled) return null;
    return previewRead(name, JSON.parse(argsKey), camp.data, camp.user, camp.role);
  }, [camp.preview, camp.data, camp.user?.id, camp.role, argsKey, name, enabled]);

  useEffect(() => {
    if (camp.preview) return;
    const focus = () => {
      if (
        document.visibilityState !== 'hidden' &&
        Date.now() - lastLoadedAtRef.current >= FOCUS_COOLDOWN_MS
      ) {
        reload();
      }
    };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [camp.preview, reload]);

  useEffect(() => {
    if (camp.preview) return;
    if (!enabled || camp.loading) {
      setState({ key: requestKey, data: null, loading: false, error: '' });
      return;
    }
    if (configurationError) {
      setState({
        key: requestKey,
        data: null,
        loading: false,
        error: configurationError,
      });
      return;
    }

    const force = attempt !== lastAttemptRef.current;
    lastAttemptRef.current = attempt;
    const parsedArgs = JSON.parse(argsKey) as Record<string, unknown>;
    const cacheKey = buildReadCacheKey(name, argsKey, camp.user?.id);

    if (!force) {
      const localMatch = tryLocalReadFilter(name, parsedArgs);
      if (localMatch) {
        lastLoadedAtRef.current = localMatch.storedAt;
        setState({ key: requestKey, data: localMatch.data, loading: false, error: '' });
        return;
      }
      const cached = getCachedRead<N>(cacheKey);
      if (cached.status === 'fresh' && cached.data !== null) {
        lastLoadedAtRef.current = cached.storedAt;
        setState({ key: requestKey, data: cached.data, loading: false, error: '' });
        return;
      }
      if (cached.status === 'stale' && cached.data !== null) {
        lastLoadedAtRef.current = cached.storedAt;
        setState({ key: requestKey, data: cached.data, loading: true, error: '' });
      }
    }

    let active = true;
    setState((previous) => ({
      key: requestKey,
      data: previous.key === requestKey ? previous.data : null,
      loading: true,
      error: '',
    }));

    const subscription = subscribeRead(
      cacheKey,
      async (signal, gen) => {
        const result = await fetchCampRead(name, parsedArgs, {
          accessToken: camp.accessToken,
          githubProviderToken: camp.issueToken,
          signal,
          force,
        });
        setCachedRead(name, parsedArgs, cacheKey, result, gen);
        return result;
      },
      force,
    );

    void subscription.promise.then(
      (data) => {
        if (!active) return;
        lastLoadedAtRef.current = Date.now();
        setState({
          key: requestKey,
          data,
          loading: false,
          error: '',
        });
      },
      (caught) => {
        if (!active) return;
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
        const message = caught instanceof CampApiError
          ? caught.code === '42501' || caught.status === 401 || caught.status === 403
            ? 'You do not have access to this page. Sign in with the correct camp account.'
            : 'Could not load this section. Please retry.'
          : 'Could not reach the camp. Check your connection and retry.';
        setState((previous) => ({
          key: requestKey,
          data: previous.key === requestKey ? previous.data : null,
          loading: false,
          error: message,
        }));
      },
    );

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [
    name,
    argsKey,
    requestKey,
    enabled,
    camp.preview,
    camp.loading,
    camp.revision,
    camp.accessToken,
    attempt,
  ]);

  const current = state.key === requestKey;
  return {
    data: camp.preview ? local : current && enabled ? state.data : null,
    loading: camp.preview
      ? false
      : enabled && (camp.loading || !current || (state.loading && !state.data)),
    refreshing: !camp.preview && current && state.loading,
    error: camp.preview || !current || !enabled ? '' : state.error,
    reload,
  };
}
