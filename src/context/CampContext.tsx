import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import type {
  CampData,
  CampSettings,
  DomainId,
  Profile,
  ProposalInput,
  ReviewDecision,
  Role,
} from '../types';
import { DEMO_KEY, domains, initialDemo, loadDemo } from '../lib/demo';
import { isLive, supabase } from '../lib/supabase';
import { parseRepository, slotsUsed } from '../lib/rules';

const previewUser: Profile = {
  id: 'demo-self',
  github_id: 900100,
  username: 'you',
  display_name: 'Your builder',
  avatar_url: '',
  bio: 'Ready to build something together.',
};
const emptyData: CampData = {
  domains,
  projects: [],
  profiles: [],
  reviews: [],
  contributions: [],
  mentors: [],
  roles: [],
  settings: {
    id: true,
    name: 'Open Source Code Camp',
    starts_at: '',
    ends_at: null,
    registration_open: false,
  },
};
interface CampContextValue {
  data: CampData;
  user: Profile | null;
  role: Role;
  loading: boolean;
  error: string;
  toast: string;
  preview: boolean;
  notify: (message: string) => void;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  enterPreview: (role?: Role) => void;
  changePreviewRole: (role: Role) => void;
  resetPreview: () => void;
  simulateMerge: () => void;
  submit: (input: ProposalInput) => Promise<void>;
  review: (id: string, decision: ReviewDecision, feedback: string) => Promise<void>;
  updateProject: (id: string, description: string, deployment_url: string) => Promise<void>;
  setCapacity: (domain: DomainId, capacity: number) => Promise<void>;
  assignMentor: (userId: string, domain: DomainId, remove?: boolean) => Promise<void>;
  updateSettings: (settings: Partial<CampSettings>) => Promise<void>;
}
const Context = createContext<CampContextValue | null>(null);
export function CampProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<CampData>(() => isLive ? emptyData : loadDemo());
  const [session, setSession] = useState<Session | null>(null);
  const [previewRole, setPreviewRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(isLive);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const sequence = useRef(0);
  const notify = useCallback((message: string) => setToast(message), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 5500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data: result, error: authError }) => {
      if (active) {
        setSession(result.session);
        if (authError) setError(authError.message);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) setSession(next);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  const refresh = useCallback(async () => {
    if (!supabase) return;
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const tables = [
        'domains',
        'projects',
        'profiles',
        'project_reviews',
        'pull_requests',
        'domain_mentors',
        'user_roles',
        'camp_settings',
      ] as const;
      const results = await Promise.all(tables.map(async (table) => {
        const rows: Record<string, unknown>[] = [];
        for (let offset = 0;; offset += 500) {
          const { data: page, error: readError } = await supabase!.from(table).select('*').order(
            table === 'camp_settings'
              ? 'id'
              : table === 'domain_mentors' || table === 'user_roles'
              ? 'user_id'
              : 'id',
          ).range(offset, offset + 499);
          if (readError) {
            throw new Error(`Could not load ${table.replaceAll('_', ' ')}. ${readError.message}`);
          }
          rows.push(...(page ?? []));
          if (!page || page.length < 500) break;
        }
        return rows;
      }));
      if (request !== sequence.current) return;
      const [d, projects, profiles, reviews, contributions, mentors, roles, settings] = results;
      if (!settings[0] || d.length !== 3) {
        throw new Error(
          'Camp setup is incomplete. Apply the database migration before opening registration.',
        );
      }
      setData(
        {
          domains: d,
          projects,
          profiles,
          reviews,
          contributions,
          mentors,
          roles,
          settings: settings[0],
        } as unknown as CampData,
      );
    } catch (caught) {
      if (request === sequence.current) {
        setError(
          caught instanceof Error ? caught.message : 'Could not connect to camp. Please retry.',
        );
      }
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh, session?.user.id]);
  const role: Role = isLive
    ? data.roles.some((r) => r.user_id === session?.user.id && r.role === 'admin')
      ? 'admin'
      : data.mentors.some((m) => m.user_id === session?.user.id)
      ? 'mentor'
      : 'participant'
    : previewRole ?? 'participant';
  const user = isLive
    ? data.profiles.find((p) => p.id === session?.user.id) ?? null
    : previewRole
    ? previewRole === 'mentor'
      ? data.profiles.find((p) => p.id === 'demo-user-4') ?? previewUser
      : previewRole === 'admin'
      ? { ...previewUser, id: 'demo-admin', username: 'camp-admin', display_name: 'Camp admin' }
      : previewUser
    : null;
  const savePreview = (next: CampData) => {
    setData(next);
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(next));
    } catch {
      notify('Preview changes are in memory. Browser storage is unavailable.');
    }
  };
  const api = async (action: string, payload: object) => {
    if (!supabase) throw new Error('Live service is not configured.');
    const { error: apiError } = await supabase.functions.invoke('camp-api', {
      body: { action, ...payload },
    });
    if (apiError) {
      let message = apiError.message;
      if ('context' in apiError && apiError.context instanceof Response) {
        try {
          const body = await apiError.context.json();
          message = body.error || message;
        } catch { /* Keep the original service error. */ }
      }
      throw new Error(message);
    }
    await refresh();
  };
  const requireUser = () => {
    if (!user) throw new Error('Sign in to continue.');
    return user;
  };
  const requireAdmin = () => {
    requireUser();
    if (role !== 'admin') throw new Error('Only camp administrators can make this change.');
  };
  const submit = async (input: ProposalInput) => {
    const actor = requireUser();
    const repository = parseRepository(input.repo_url);
    if (!input.title.trim() || input.description.trim().length < 40) {
      throw new Error('Add a project name and a description of at least 40 characters.');
    }
    if (isLive) {
      await api('submit_project', { input });
      return;
    }
    if (!data.settings.registration_open) {
      throw new Error('Project registration is currently closed.');
    }
    if (repository.owner.toLowerCase() !== actor.username.toLowerCase()) {
      throw new Error(
        `In this local preview, use https://github.com/${actor.username}/your-project. Live mode verifies ownership with GitHub.`,
      );
    }
    const next = structuredClone(data);
    if (
      next.projects.some((p) =>
        p.owner_id === actor.id && p.status !== 'rejected' && p.id !== input.id
      )
    ) {
      throw new Error(
        'You can have one active project. You can still contribute to any other project.',
      );
    }
    if (
      next.projects.some((p) =>
        p.repo_url.toLowerCase() === repository.url.toLowerCase() && p.id !== input.id
      )
    ) throw new Error('That repository has already been submitted.');
    const existing = input.id
      ? next.projects.find((p) =>
        p.id === input.id && p.owner_id === actor.id &&
        ['changes_requested', 'rejected'].includes(p.status)
      )
      : null;
    if (input.id && !existing) throw new Error('This proposal cannot be resubmitted.');
    const project = {
      ...input,
      title: input.title.trim(),
      description: input.description.trim(),
      tech_stack: [...new Set(input.tech_stack.map((s) => s.trim()).filter(Boolean))],
      id: existing?.id ?? crypto.randomUUID(),
      owner_id: actor.id,
      github_repo_id: existing?.github_repo_id ?? Math.floor(Date.now() / 1000),
      github_owner_id: actor.github_id,
      repo_owner: repository.owner,
      repo_name: repository.name,
      repo_url: repository.url,
      status: 'pending' as const,
      created_at: existing?.created_at ?? new Date().toISOString(),
      approved_at: null,
      last_synced_at: null,
      last_sync_error: null,
    };
    if (existing) next.projects = next.projects.map((p) => p.id === existing.id ? project : p);
    else next.projects.push(project);
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
  };
  const review = async (id: string, decision: ReviewDecision, feedback: string) => {
    const actor = requireUser();
    if (isLive) {
      await api('review_project', { project_id: id, decision, feedback });
      return;
    }
    const next = structuredClone(data);
    const project = next.projects.find((p) => p.id === id);
    if (!project || project.status !== 'pending') {
      throw new Error('This proposal is no longer awaiting review.');
    }
    if (
      role !== 'admin' &&
      !(role === 'mentor' &&
        next.mentors.some((m) => m.user_id === actor.id && m.domain_id === project.domain_id))
    ) throw new Error('You are not assigned to review this domain.');
    if (project.owner_id === actor.id) {
      throw new Error('Another mentor or administrator must review your own proposal.');
    }
    if (decision !== 'approved' && !feedback.trim()) {
      throw new Error('Add feedback so the owner knows what to do next.');
    }
    if (
      decision === 'approved' &&
      slotsUsed(next.projects, project.domain_id) >=
        next.domains.find((d) => d.id === project.domain_id)!.capacity
    ) throw new Error('This domain is full. No slot was reserved.');
    project.status = decision;
    if (decision === 'approved') project.approved_at = new Date().toISOString();
    next.reviews.push({
      id: crypto.randomUUID(),
      project_id: id,
      reviewer_id: actor.id,
      decision,
      feedback: feedback.trim(),
      created_at: new Date().toISOString(),
    });
    savePreview(next);
  };
  const updateProject = async (id: string, description: string, deployment_url: string) => {
    const actor = requireUser();
    if (isLive) {
      await api('update_project', { project_id: id, description, deployment_url });
      return;
    }
    const next = structuredClone(data);
    const project = next.projects.find((p) =>
      p.id === id && p.owner_id === actor.id && p.status === 'approved'
    );
    if (!project) throw new Error('Only the owner can edit an approved project.');
    project.description = description;
    project.deployment_url = deployment_url;
    savePreview(next);
  };
  const setCapacity = async (domain_id: DomainId, capacity: number) => {
    requireAdmin();
    if (isLive) {
      await api('set_capacity', { domain_id, capacity });
      return;
    }
    if (
      !Number.isInteger(capacity) || capacity < slotsUsed(data.projects, domain_id) ||
      capacity > 1000
    ) {
      throw new Error(
        'Capacity must be a whole number, at least the approved project count and at most 1,000.',
      );
    }
    const next = structuredClone(data);
    next.domains.find((d) => d.id === domain_id)!.capacity = capacity;
    savePreview(next);
  };
  const assignMentor = async (user_id: string, domain_id: DomainId, remove = false) => {
    requireAdmin();
    if (isLive) {
      await api('assign_mentor', { user_id, domain_id, remove });
      return;
    }
    const next = structuredClone(data);
    next.mentors = next.mentors.filter((m) =>
      !(m.user_id === user_id && m.domain_id === domain_id)
    );
    if (!remove) {
      next.mentors.push({ user_id, domain_id });
      if (!next.roles.some((r) => r.user_id === user_id && r.role === 'mentor')) {
        next.roles.push({ user_id, role: 'mentor' });
      }
    }
    savePreview(next);
  };
  const updateSettings = async (settings: Partial<CampSettings>) => {
    requireAdmin();
    if (isLive) {
      await api('update_settings', { settings });
      return;
    }
    const next = structuredClone(data);
    next.settings = { ...next.settings, ...settings, id: true };
    savePreview(next);
  };
  const signIn = async () => {
    if (!supabase) return;
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'github',
      options: { redirectTo: `${location.origin}/auth/callback` },
    });
    if (authError) throw authError;
  };
  const signOut = async () => {
    if (supabase) {
      const { error: authError } = await supabase.auth.signOut();
      if (authError) throw authError;
      setSession(null);
      setData(emptyData);
    } else setPreviewRole(null);
  };
  const simulateMerge = () => {
    if (isLive) return;
    const actor = requireUser();
    const next = structuredClone(data);
    const project = next.projects.find((p) => p.status === 'approved' && p.owner_id !== actor.id) ??
      next.projects.find((p) => p.status === 'approved');
    if (!project) throw new Error('Approve a preview project first.');
    next.contributions.push({
      id: crypto.randomUUID(),
      project_id: project.id,
      github_repo_id: project.github_repo_id,
      pr_number: 10000 + next.contributions.length,
      github_user_id: actor.github_id,
      author_login: actor.username,
      author_avatar: '',
      title: 'Preview contribution: improve the getting-started guide',
      html_url: '',
      merged_at: new Date().toISOString(),
    });
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
    notify('Preview merge added. Your stats and badges have updated.');
  };
  return (
    <Context.Provider
      value={{
        data,
        user,
        role,
        loading,
        error,
        toast,
        preview: !isLive,
        notify,
        refresh,
        signIn,
        signOut,
        enterPreview: (value = 'participant') => {
          if (!isLive) setPreviewRole(value);
        },
        changePreviewRole: (value) => {
          if (!isLive) setPreviewRole(value);
        },
        resetPreview: () => {
          if (!isLive) {
            savePreview(initialDemo());
            notify('Local preview reset.');
          }
        },
        simulateMerge,
        submit,
        review,
        updateProject,
        setCapacity,
        assignMentor,
        updateSettings,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useCamp() {
  const value = useContext(Context);
  if (!value) throw new Error('CampProvider is missing.');
  return value;
}
