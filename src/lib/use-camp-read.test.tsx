import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  fetchCampRead: vi.fn(),
  camp: {
    preview: false,
    loading: false,
    revision: 0,
    user: { id: 'actor' },
    accessToken: 'token-123',
    role: 'participant',
    data: {},
  },
}));

vi.mock('../context/CampContext', () => ({ useCamp: () => mocks.camp }));
vi.mock('./supabase', () => ({ supabase: null, configurationError: '' }));
vi.mock('./camp-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./camp-api')>();
  return {
    ...actual,
    fetchCampRead: mocks.fetchCampRead,
  };
});

import { invalidateCampCache } from './read-cache';
import { useCampRead } from './use-camp-read';

beforeEach(() => {
  mocks.fetchCampRead.mockReset();
  invalidateCampCache('all');
});

function pending() {
  let resolve!: (value: unknown) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  let signal!: AbortSignal;
  mocks.fetchCampRead.mockImplementationOnce(
    (_name: string, _args: unknown, options: { signal: AbortSignal }) => {
      signal = options.signal;
      return promise;
    },
  );
  return { resolve, reject, getSignal: () => signal };
}

it('aborts obsolete reads and ignores their late responses', async () => {
  const first = pending(), second = pending();
  const { result, rerender } = renderHook(
    ({ search }) => useCampRead('list_projects', { p_search: search }),
    { initialProps: { search: 'old' } },
  );
  rerender({ search: 'new' });
  expect(first.getSignal().aborted).toBe(true);
  await act(async () =>
    second.resolve({ items: [], total: 2, page: 1, page_size: 25, all_projects: 2 })
  );
  expect(result.current.data?.total).toBe(2);
  await act(async () =>
    first.resolve({ items: [], total: 99, page: 1, page_size: 25, all_projects: 99 })
  );
  expect(result.current.data?.total).toBe(2);
});

it('keeps the current section visible on refresh, and retries a failed read', async () => {
  const first = pending(), second = pending(), third = pending();
  const { result } = renderHook(() => useCampRead('list_projects'));
  await act(async () =>
    first.resolve({ items: [], total: 3, page: 1, page_size: 25, all_projects: 3 })
  );
  act(() => result.current.reload());
  expect(result.current.data?.total).toBe(3);
  expect(result.current.loading).toBe(false);
  await act(async () => second.reject(new Error('network')));
  expect(result.current.error).toContain('retry');
  act(() => result.current.reload());
  await act(async () =>
    third.resolve({ items: [], total: 4, page: 1, page_size: 25, all_projects: 4 })
  );
  expect(result.current.error).toBe('');
  expect(result.current.data?.total).toBe(4);
});

it('does not fetch private reads until their access guard is enabled', async () => {
  const { CampApiError } = await import('./camp-api');
  const request = pending();
  const { result, rerender } = renderHook(
    ({ enabled }) => useCampRead('get_my_dashboard', {}, enabled),
    { initialProps: { enabled: false } },
  );
  expect(mocks.fetchCampRead).not.toHaveBeenCalled();
  rerender({ enabled: true });
  await waitFor(() =>
    expect(mocks.fetchCampRead).toHaveBeenCalledWith(
      'get_my_dashboard',
      {},
      expect.objectContaining({ accessToken: 'token-123' }),
    )
  );
  await act(async () => request.reject(new CampApiError(403, 'Denied', '42501')));
  expect(result.current.error).toContain('do not have access');
});

it('serves cached reads and local search filters without extra network requests', async () => {
  const first = pending();
  const { result, rerender } = renderHook(
    ({ search, domain }: { search: string; domain: string | null }) =>
      useCampRead('list_projects', { p_domain: domain, p_search: search, p_technology: null, p_page: 1 }),
    { initialProps: { search: '', domain: null as string | null } },
  );

  await act(async () =>
    first.resolve({
      items: [
        {
          id: 'p1',
          domain_id: 'web-dev',
          title: 'Camp Portal',
          description: 'Frontend dashboard for builders',
          tech_stack: ['React'],
          help_needed: 'UI',
        },
        {
          id: 'p2',
          domain_id: 'ai-ml',
          title: 'Leaf Lens',
          description: 'Plant model',
          tech_stack: ['Python'],
          help_needed: 'Tests',
        },
      ],
      total: 2,
      page: 1,
      page_size: 25,
      all_projects: 2,
      technologies: ['Python', 'React'],
    })
  );

  expect(mocks.fetchCampRead).toHaveBeenCalledTimes(1);
  rerender({ search: 'leaf', domain: null });
  expect(result.current.data?.items.map((p) => p.id)).toEqual(['p2']);
  expect(mocks.fetchCampRead).toHaveBeenCalledTimes(1);
});

it('coalesces simultaneous identical reads into one backend call', async () => {
  const first = pending();
  const h1 = renderHook(() => useCampRead('get_home_summary'));
  const h2 = renderHook(() => useCampRead('get_home_summary'));
  expect(mocks.fetchCampRead).toHaveBeenCalledTimes(1);
  await act(async () => first.resolve({ domains: [], stats: { approved_projects: 5 } }));
  expect(h1.result.current.data?.stats.approved_projects).toBe(5);
  expect(h2.result.current.data?.stats.approved_projects).toBe(5);
});

it('resolves backend API base URLs with or without a trailing /api path', async () => {
  const { resolveApiBase } = await import('./camp-api');
  expect(resolveApiBase('')).toBe('/api');
  expect(resolveApiBase('https://api.example.com')).toBe('https://api.example.com/api');
  expect(resolveApiBase('https://api.example.com/api/')).toBe('https://api.example.com/api');
});
