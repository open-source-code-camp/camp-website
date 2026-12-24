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
import {
  type AddMentorProjectOptions,
  type AddMentorProjectResult,
  type AnnouncementInput,
  type CampData,
  type CampSettings,
  type CpEditorialResourceInput,
  type CpGradeInput,
  type CpImportedProblem,
  type CpImportPlatform,
  type CpLanguage,
  type CpProblemInput,
  type CpSampleRunResult,
  type CpSubmissionInput,
  type DomainId,
  type InspectedRepoDetails,
  type PortalView,
  type Profile,
  type ProposalInput,
  type ResourcePlanId,
  type ResourceProgressStatus,
  type ReviewDecision,
  type Role,
  teamSlugForDomain,
} from '../types';
import { DEMO_KEY, domains, initialDemo, loadDemo } from '../lib/demo';
import {
  fetchCampBootstrap,
  fetchImportedCpProblem,
  inspectGitHubRepo,
  invokeCampWrite,
  runCpSampleTests,
  uploadCpEditorialFile,
  uploadCpScreenshotFile,
} from '../lib/camp-api';
import { invalidateCampCache } from '../lib/read-cache';
import { configurationError, isLive, supabase } from '../lib/supabase';
import {
  computeCorrectnessScore,
  CP_LANGUAGES,
  MAX_CP_EDITORIAL_BYTES,
  MAX_CP_SCREENSHOT_BYTES,
  normalizeCpEditorialResourceUrl,
  normalizeCpTestCases,
  normalizeTopicTags,
  parseRepository,
  safeExternalUrl,
  slotsUsed,
} from '../lib/rules';
import { validateResourceProofInput } from '../lib/resources';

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
  revision: number;
  user: Profile | null;
  accessToken?: string;
  issueToken: string;
  role: Role;
  portalView: PortalView;
  setPortalView: (view: PortalView) => void;
  loading: boolean;
  error: string;
  toast: string;
  preview: boolean;
  notify: (message: string) => void;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  requestIssueAccess: (openModal?: string) => Promise<void>;
  hasIssuePermission: boolean;
  signOut: () => Promise<void>;
  inspectRepo: (repoUrl: string) => Promise<InspectedRepoDetails>;
  enterPreview: (role?: Role) => void;
  changePreviewRole: (role: Role) => void;
  resetPreview: () => void;
  simulateMerge: () => void;
  submit: (input: ProposalInput) => Promise<void>;
  addMentorProject: (
    input: ProposalInput,
    options?: AddMentorProjectOptions,
  ) => Promise<AddMentorProjectResult>;
  provisionSlots: (domain: DomainId, count: number) => Promise<void>;
  bookSlotPr: (slotId: string, prNumber: number) => Promise<void>;
  syncSlots: (domain?: DomainId) => Promise<Record<string, unknown> | void>;
  review: (id: string, decision: ReviewDecision, feedback: string) => Promise<void>;
  scorePullRequest: (pullRequestId: string, score: number, feedback?: string) => Promise<void>;
  saveResourceProgress: (
    planId: ResourcePlanId,
    status: ResourceProgressStatus,
    transcriptUrl?: string,
  ) => Promise<void>;
  verifyResourceProgress: (
    userId: string,
    planId: ResourcePlanId,
    verified?: boolean,
    reviewNote?: string,
  ) => Promise<void>;
  updateProject: (id: string, description: string, deployment_url: string) => Promise<void>;
  setCapacity: (domain: DomainId, capacity: number) => Promise<void>;
  assignMentor: (
    userId: string,
    domain: DomainId,
    remove?: boolean,
  ) => Promise<Record<string, unknown> | void>;
  syncMentorAccess: (userId?: string, domain?: DomainId) => Promise<void>;
  updateSettings: (settings: Partial<CampSettings>) => Promise<void>;
  saveAnnouncement: (input: AnnouncementInput) => Promise<void>;
  deleteAnnouncement: (id: string) => Promise<void>;
  uploadCpScreenshot: (file: File) => Promise<string>;
  uploadCpEditorialPdf: (file: File) => Promise<{ url: string; file_name: string }>;
  importCpProblem: (platform: CpImportPlatform, ref: string) => Promise<CpImportedProblem>;
  saveCpProblem: (input: CpProblemInput) => Promise<void>;
  deleteCpProblem: (id: string) => Promise<void>;
  saveCpEditorialResource: (input: CpEditorialResourceInput) => Promise<void>;
  deleteCpEditorialResource: (id: string) => Promise<void>;
  runCpSamples: (
    problemId: string,
    language: CpLanguage,
    sourceCode: string,
  ) => Promise<CpSampleRunResult>;
  submitCpSolution: (input: CpSubmissionInput) => Promise<void>;
  gradeCpSubmission: (input: CpGradeInput) => Promise<void>;
  requeueCpJudge: (submissionId: string) => Promise<void>;
  bulkFinalizeFailedCp: (problemId?: string | null, weekNumber?: number | null) => Promise<number>;
}
const Context = createContext<CampContextValue | null>(null);
export function CampProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<CampData>(() => isLive ? emptyData : loadDemo());
  const [session, setSession] = useState<Session | null>(null);
  const [previewRole, setPreviewRole] = useState<Role | null>(null);
  const [mentorViewOverride, setMentorViewOverride] = useState<PortalView | null>(null);
  const [loading, setLoading] = useState(isLive && Boolean(supabase));
  const [authReady, setAuthReady] = useState(!supabase);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(configurationError);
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
        setAuthReady(true);
        if (authError) setError(authError.message);
      }
    }, () => {
      if (active) {
        setAuthReady(true);
        setError('Could not restore your sign-in. Please retry.');
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) {
        setSession(next);
        setAuthReady(true);
        if (next?.provider_token) {
          try {
            if (sessionStorage.getItem('oscc-gh-issue-scope') === '1') {
              sessionStorage.setItem('oscc-gh-issue-token', next.provider_token);
              setIssueToken(next.provider_token);
            }
          } catch { /* Ignore storage failures. */ }
        }
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);
  const refresh = useCallback(async () => {
    if (!isLive) {
      if (configurationError) setError(configurationError);
      setLoading(false);
      return;
    }
    if (!authReady) return;
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const bootstrap = await fetchCampBootstrap(session?.access_token);
      if (request !== sequence.current) return;
      if (!bootstrap.settings || bootstrap.domains?.length !== 3) {
        throw new Error(
          'Camp setup is incomplete. Apply all database migrations before opening registration.',
        );
      }
      if (session?.user.id && !bootstrap.profile) {
        throw new Error(
          'Your GitHub profile is not ready. Ask the camp administrator to check identity provisioning.',
        );
      }
      setData({
        ...emptyData,
        domains: bootstrap.domains,
        settings: bootstrap.settings,
        profiles: bootstrap.profile ? [bootstrap.profile] : [],
        roles: bootstrap.roles || [],
        mentors: bootstrap.mentors || [],
      });
      setRevision((value) => value + 1);
    } catch (caught) {
      if (request === sequence.current) {
        setError(
          caught instanceof Error ? caught.message : 'Could not connect to camp. Please retry.',
        );
      }
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, [authReady, session?.access_token, session?.user.id]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const role: Role = isLive
    ? data.roles.some((r) => r.user_id === session?.user.id && r.role === 'admin')
      ? 'admin'
      : data.mentors.some((m) => m.user_id === session?.user.id)
      ? 'mentor'
      : 'participant'
    : previewRole ?? 'participant';
  const portalView: PortalView = role === 'mentor' ? (mentorViewOverride ?? 'mentor') : 'contributor';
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
    if (!isLive) throw new Error('Live service is not configured.');
    const result = await invokeCampWrite(action, payload, session?.access_token);
    invalidateCampCache('all');
    await refresh();
    return result;
  };
  const requireUser = () => {
    if (!user) throw new Error('Sign in to continue.');
    return user;
  };
  const requireAdmin = () => {
    const actor = requireUser();
    if (role !== 'admin') throw new Error('Only camp administrators can make this change.');
    return actor;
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
        p.owner_id === actor.id &&
        p.status !== 'rejected' &&
        p.source_type !== 'mentor_personal' &&
        p.id !== input.id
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
      thumbnail_url: input.thumbnail_url || '',
      source_type: 'org_slot' as const,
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
  const [issueToken, setIssueToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem('oscc-gh-issue-scope') === '1'
        ? sessionStorage.getItem('oscc-gh-issue-token') || ''
        : '';
    } catch {
      return '';
    }
  });
  const hasIssuePermission = !isLive || Boolean(issueToken);

  const inspectRepo = async (repoUrl: string): Promise<InspectedRepoDetails> => {
    const repository = parseRepository(repoUrl);
    if (isLive) {
      return inspectGitHubRepo(repository.url, session?.access_token, issueToken);
    }
    const niceTitle = repository.name
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      repo_url: repository.url,
      owner_login: repository.owner,
      owner_id: user?.github_id || 0,
      repo_name: repository.name,
      private: false,
      archived: false,
      disabled: false,
      title: niceTitle,
      description:
        `${niceTitle} is an open-source project by @${repository.owner} with starter tasks ready for camp contributors.`,
      tech_stack: ['TypeScript', 'React', 'Open Source'],
      deployment_url: '',
      thumbnail_url: `https://opengraph.githubassets.com/1/${repository.owner}/${repository.name}`,
      open_issues: [
        {
          number: 1,
          title: 'Add beginner tests and setup docs',
          html_url: `${repository.url}/issues/1`,
          labels: ['good first issue'],
        },
        {
          number: 2,
          title: 'Improve accessibility and keyboard shortcuts',
          html_url: `${repository.url}/issues/2`,
          labels: ['help wanted'],
        },
      ],
      help_needed_suggestion:
        `#1 Add beginner tests and setup docs (${repository.url}/issues/1)`,
    };
  };

  const addMentorProject = async (
    input: ProposalInput,
    options: AddMentorProjectOptions = {},
  ): Promise<AddMentorProjectResult> => {
    const actor = requireUser();
    const repository = parseRepository(input.repo_url);
    if (!input.title.trim() || input.description.trim().length < 40) {
      throw new Error('Add a project name and a description of at least 40 characters.');
    }
    if (isLive) {
      const result = await api('add_mentor_project', {
        input,
        create_issue: Boolean(options.create_issue),
        issue_title: options.issue_title || '',
        github_provider_token: options.create_issue ? issueToken : '',
      });
      return result as AddMentorProjectResult;
    }
    if (
      role !== 'admin' &&
      !(role === 'mentor' &&
        data.mentors.some((m) => m.user_id === actor.id && m.domain_id === input.domain_id))
    ) {
      throw new Error('Only assigned mentors for this domain can add mentor repositories.');
    }
    if (repository.owner.toLowerCase() !== actor.username.toLowerCase()) {
      throw new Error(
        `In local preview, use https://github.com/${actor.username}/your-project.`,
      );
    }
    const next = structuredClone(data);
    if (next.projects.some((p) => p.repo_url.toLowerCase() === repository.url.toLowerCase())) {
      throw new Error('That repository is already listed.');
    }
    next.projects.push({
      ...input,
      title: input.title.trim(),
      description: input.description.trim(),
      tech_stack: [...new Set(input.tech_stack.map((s) => s.trim()).filter(Boolean))],
      thumbnail_url: input.thumbnail_url || '',
      source_type: 'mentor_personal',
      mentor_id: actor.id,
      id: crypto.randomUUID(),
      owner_id: actor.id,
      github_repo_id: Math.floor(Date.now() / 1000),
      github_owner_id: actor.github_id,
      repo_owner: repository.owner,
      repo_name: repository.name,
      repo_url: repository.url,
      status: 'approved',
      created_at: new Date().toISOString(),
      approved_at: new Date().toISOString(),
      last_synced_at: null,
      last_sync_error: null,
    });
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
    const fakeIssue = options.create_issue
      ? {
        number: 101,
        title: options.issue_title?.trim() || `Good first contribution: ${input.title.trim()}`,
        html_url: `${repository.url}/issues/101`,
      }
      : undefined;
    return {
      project_id: next.projects.at(-1)?.id,
      ...(fakeIssue ? { created_issue: fakeIssue } : {}),
    };
  };
  const provisionSlots = async (domain_id: DomainId, count: number) => {
    requireAdmin();
    if (isLive) {
      await api('provision_slots', { domain_id, count });
      return;
    }
    const next = structuredClone(data);
    next.slots = next.slots || [];
    for (let slotNumber = 1; slotNumber <= count; slotNumber++) {
      if (next.slots.some((s) => s.domain_id === domain_id && s.slot_number === slotNumber)) {
        continue;
      }
      next.slots.push({
        id: crypto.randomUUID(),
        domain_id,
        slot_number: slotNumber,
        repo_owner: 'open-source-code-camp',
        repo_name: `${domain_id}-slot-${slotNumber}`,
        repo_url: `https://github.com/open-source-code-camp/${domain_id}-slot-${slotNumber}`,
        github_repo_id: Math.floor(Date.now() / 1000) + slotNumber,
        status: 'open',
        booked_project_id: null,
        booked_by_user_id: null,
        booked_by_github_id: null,
        booked_by_login: '',
        booked_pr_number: null,
        booked_at: null,
        maintainer_granted_at: null,
        open_prs: [],
      });
    }
    savePreview(next);
  };
  const bookSlotPr = async (slot_id: string, pr_number: number) => {
    const actor = requireUser();
    if (isLive) {
      await api('book_slot_pr', { slot_id, pr_number });
      return;
    }
    const next = structuredClone(data);
    const slot = (next.slots || []).find((s) => s.id === slot_id);
    if (!slot || slot.status === 'booked') throw new Error('This slot is already booked.');
    const pr = (slot.open_prs || []).find((p) => p.number === pr_number);
    if (!pr) throw new Error('Pull request not found on this slot.');
    const winner = next.profiles.find((p) => p.username === pr.user_login);
    const winnerGithubId = pr.user_id ?? winner?.github_id ?? null;
    const existingDomainSlot = (next.slots || []).find((s) =>
      s.domain_id === slot.domain_id &&
      s.status === 'booked' &&
      ((winnerGithubId && s.booked_by_github_id === winnerGithubId) ||
        s.booked_by_login.toLowerCase() === pr.user_login.toLowerCase())
    );
    if (existingDomainSlot) {
      throw new Error(
        `@${pr.user_login} has already booked ${existingDomainSlot.repo_name} (PR #${existingDomainSlot.booked_pr_number}) in this domain.`,
      );
    }
    const projectId = crypto.randomUUID();
    next.projects.push({
      id: projectId,
      owner_id: winner?.id ?? null,
      github_repo_id: slot.github_repo_id ?? Math.floor(Date.now() / 1000),
      github_owner_id: winner?.github_id ?? 900999,
      repo_owner: slot.repo_owner,
      repo_name: slot.repo_name,
      repo_url: slot.repo_url,
      title: pr.parsed?.title || pr.title,
      description: pr.parsed?.description ||
        'Maintained open-source camp project booked via slot allocation PR.',
      domain_id: slot.domain_id,
      tech_stack: pr.parsed?.tech_stack || [],
      help_needed: pr.parsed?.help_needed || 'Explore open issues on GitHub.',
      deployment_url: '',
      thumbnail_url: pr.parsed?.thumbnail_url || '',
      source_type: 'org_slot',
      slot_id: slot.id,
      slot_number: slot.slot_number,
      mentor_id: actor.id,
      status: 'approved',
      created_at: new Date().toISOString(),
      approved_at: new Date().toISOString(),
      last_synced_at: null,
      last_sync_error: null,
    });
    slot.status = 'booked';
    slot.booked_project_id = projectId;
    slot.booked_by_user_id = winner?.id ?? null;
    slot.booked_by_github_id = winnerGithubId ?? 900999;
    slot.booked_by_login = pr.user_login;
    slot.booked_pr_number = pr.number;
    slot.booked_at = new Date().toISOString();
    slot.maintainer_granted_at = new Date().toISOString();
    slot.open_prs = (slot.open_prs || []).filter((item) => !item.is_slot_allocation);
    for (const other of next.slots || []) {
      if (other.domain_id !== slot.domain_id || other.id === slot.id || other.status !== 'open') continue;
      other.open_prs = (other.open_prs || []).filter((item) =>
        !(item.is_slot_allocation && item.user_login.toLowerCase() === pr.user_login.toLowerCase())
      );
    }
    savePreview(next);
  };
  const syncSlots = async (domain_id?: DomainId) => {
    requireUser();
    if (isLive) {
      return await api('sync_slots', domain_id ? { domain_id } : {});
    }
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
    if (decision === 'approved') {
      project.approved_at = new Date().toISOString();
      project.mentor_id = project.mentor_id || actor.id;
    }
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
  const scorePullRequest = async (pullRequestId: string, score: number, feedback = '') => {
    const actor = requireUser();
    if (!Number.isInteger(score) || score < 0 || score > 10) {
      throw new Error('Quality score must be a whole number between 0 and 10.');
    }
    if (isLive) {
      await api('score_pull_request', {
        pull_request_id: pullRequestId,
        score,
        feedback,
      });
      return;
    }
    const next = structuredClone(data);
    const pr = next.contributions.find((c) => c.id === pullRequestId);
    if (!pr) throw new Error('Pull request not found.');
    const project = next.projects.find((p) => p.id === pr.project_id);
    const allowed = role === 'admin' ||
      (project &&
        (next.mentors.some((m) => m.user_id === actor.id && m.domain_id === project.domain_id) ||
          project.mentor_id === actor.id ||
          (project.owner_id === actor.id && project.source_type === 'mentor_personal')));
    if (!allowed) throw new Error('Assigned domain mentor or administrator access required.');
    if (pr.github_user_id === actor.github_id) {
      throw new Error('Mentors cannot score their own pull requests.');
    }
    pr.quality_score = score;
    pr.quality_feedback = feedback.trim();
    pr.quality_scored_at = new Date().toISOString();
    pr.quality_scored_by = actor.id;
    savePreview(next);
  };
  const saveResourceProgress = async (
    planId: ResourcePlanId,
    status: ResourceProgressStatus,
    transcriptUrl = '',
  ) => {
    const actor = requireUser();
    const parsed = validateResourceProofInput({ status, proofUrl: transcriptUrl });
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const cleanUrl = parsed.url;
    if (isLive) {
      await api('save_resource_progress', {
        plan_id: planId,
        status,
        transcript_url: cleanUrl,
      });
      return;
    }
    const next = structuredClone(data);
    next.resource_progress = next.resource_progress || [];
    const existing = next.resource_progress.find((r) =>
      r.user_id === actor.id && r.plan_id === planId
    );
    const nowIso = new Date().toISOString();
    if (existing) {
      const keepVerified = existing.verified && status === 'completed' &&
        existing.transcript_url === cleanUrl;
      existing.status = status;
      existing.transcript_url = cleanUrl;
      existing.has_proof = Boolean(cleanUrl);
      existing.verified = keepVerified;
      if (!keepVerified) existing.verified_at = null;
      existing.review_note = '';
      existing.updated_at = nowIso;
    } else {
      next.resource_progress.push({
        id: crypto.randomUUID(),
        user_id: actor.id,
        plan_id: planId,
        status,
        transcript_url: cleanUrl,
        has_proof: Boolean(cleanUrl),
        verified: false,
        verified_at: null,
        review_note: '',
        updated_at: nowIso,
      });
    }
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
  };
  const verifyResourceProgress = async (
    userId: string,
    planId: ResourcePlanId,
    verified = true,
    reviewNote = '',
  ) => {
    const actor = requireUser();
    if (role === 'participant') {
      throw new Error('Mentor or administrator access required.');
    }
    if (actor.id === userId) {
      throw new Error('You cannot verify your own resource completion.');
    }
    const cleanNote = reviewNote.trim().slice(0, 500);
    if (isLive) {
      await api('verify_resource_progress', {
        user_id: userId,
        plan_id: planId,
        verified,
        review_note: cleanNote,
      });
      return;
    }
    const next = structuredClone(data);
    next.resource_progress = next.resource_progress || [];
    const existing = next.resource_progress.find((r) =>
      r.user_id === userId && r.plan_id === planId
    );
    const nowIso = new Date().toISOString();
    if (existing) {
      if (verified) existing.status = 'completed';
      else if (cleanNote) existing.status = 'in_progress';
      existing.verified = verified;
      existing.verified_at = verified ? nowIso : null;
      existing.review_note = cleanNote;
      existing.updated_at = nowIso;
    } else {
      next.resource_progress.push({
        id: crypto.randomUUID(),
        user_id: userId,
        plan_id: planId,
        status: verified ? 'completed' : 'in_progress',
        transcript_url: '',
        has_proof: false,
        verified,
        verified_at: verified ? nowIso : null,
        review_note: cleanNote,
        updated_at: nowIso,
      });
    }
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
      return await api('assign_mentor', { user_id, domain_id, remove });
    }
    const next = structuredClone(data);
    next.mentors = next.mentors.filter((m) =>
      !(m.user_id === user_id && m.domain_id === domain_id)
    );
    if (!remove) {
      next.mentors.push({
        user_id,
        domain_id,
        github_team_slug: teamSlugForDomain(domain_id),
        github_access_state: 'active',
        github_access_repos: (next.slots || []).filter((s) => s.domain_id === domain_id).length,
      });
      if (!next.roles.some((r) => r.user_id === user_id && r.role === 'mentor')) {
        next.roles.push({ user_id, role: 'mentor' });
      }
    }
    savePreview(next);
  };
  const syncMentorAccess = async (user_id?: string, domain_id?: DomainId) => {
    requireAdmin();
    if (isLive) {
      await api('sync_mentor_access', {
        ...(user_id ? { user_id } : {}),
        ...(domain_id ? { domain_id } : {}),
      });
    }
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
  const saveAnnouncement = async (input: AnnouncementInput) => {
    const actor = requireAdmin();
    const cleanTitle = input.title.trim();
    const cleanBody = input.body.trim();
    const cleanUrl = (input.link_url || '').trim();
    const cleanLabel = cleanUrl ? (input.link_label || '').trim().slice(0, 60) : '';
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      throw new Error('Announcement title must contain 3–140 characters.');
    }
    if (cleanBody.length < 10 || cleanBody.length > 2000) {
      throw new Error('Announcement message must contain 10–2000 characters.');
    }
    if (!['update', 'important', 'round', 'deadline'].includes(input.category)) {
      throw new Error('Choose a valid announcement category.');
    }
    if (cleanUrl && !safeExternalUrl(cleanUrl)) {
      throw new Error('Announcement URL must use HTTPS.');
    }
    if (isLive) {
      await api('save_announcement', {
        ...(input.id ? { id: input.id } : {}),
        title: cleanTitle,
        body: cleanBody,
        category: input.category,
        link_url: cleanUrl,
        link_label: cleanLabel,
        pinned: Boolean(input.pinned),
        is_active: input.is_active !== false,
      });
      return;
    }
    const next = structuredClone(data);
    next.announcements = next.announcements || [];
    const nowIso = new Date().toISOString();
    const existing = input.id ? next.announcements.find((a) => a.id === input.id) : undefined;
    if (existing) {
      existing.title = cleanTitle;
      existing.body = cleanBody;
      existing.category = input.category;
      existing.link_url = cleanUrl;
      existing.link_label = cleanLabel;
      existing.pinned = Boolean(input.pinned);
      existing.is_active = input.is_active !== false;
      existing.updated_at = nowIso;
    } else {
      next.announcements.unshift({
        id: crypto.randomUUID(),
        title: cleanTitle,
        body: cleanBody,
        category: input.category,
        link_url: cleanUrl,
        link_label: cleanLabel,
        pinned: Boolean(input.pinned),
        is_active: input.is_active !== false,
        author_username: actor.username,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    savePreview(next);
  };
  const deleteAnnouncement = async (id: string) => {
    requireAdmin();
    if (isLive) {
      await api('delete_announcement', { id });
      return;
    }
    const next = structuredClone(data);
    const list = next.announcements || [];
    const filtered = list.filter((a) => a.id !== id);
    if (filtered.length === list.length) {
      throw new Error('Announcement not found.');
    }
    next.announcements = filtered;
    savePreview(next);
  };
  const requireCpMentorOrAdmin = () => {
    const actor = requireUser();
    const allowed = role === 'admin' ||
      data.mentors.some((m) => m.user_id === actor.id && m.domain_id === 'cp-dsa');
    if (!allowed) throw new Error('CP & DSA mentor or administrator access required.');
    return actor;
  };
  const uploadCpScreenshot = async (file: File): Promise<string> => {
    requireUser();
    if (!file || file.size === 0 || file.size > MAX_CP_SCREENSHOT_BYTES) {
      throw new Error('Screenshot image must be 3 MB or smaller.');
    }
    const mimeOk = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      /\.(png|jpe?g|webp)$/i.test(file.name);
    if (!mimeOk) {
      throw new Error('Only PNG, JPEG, or WebP images are supported.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.readAsDataURL(file);
    });
    if (isLive) {
      const uploaded = await uploadCpScreenshotFile(
        dataUrl,
        file.name,
        session?.access_token || '',
      );
      return uploaded.url;
    }
    return dataUrl;
  };
  const importCpProblem = async (
    platform: CpImportPlatform,
    ref: string,
  ): Promise<CpImportedProblem> => {
    requireCpMentorOrAdmin();
    const cleanRef = ref.trim();
    if (!cleanRef) {
      throw new Error('Enter a LeetCode number/slug or Codeforces problem code (e.g. 1 or 4A).');
    }
    if (isLive) {
      return fetchImportedCpProblem(platform, cleanRef, session?.access_token || '');
    }
    const isCf = platform === 'codeforces' ||
      /codeforces\.com/i.test(cleanRef) ||
      (platform === 'auto' && /^(?:cf[-\s]*)?\d{1,6}\s*[/\-\s]?\s*[a-z]\d?$/i.test(cleanRef));
    if (isCf) {
      const m = cleanRef.match(/(\d{1,6})\D*([a-z]\d?)/i);
      const contest = m?.[1] || '4';
      const index = (m?.[2] || 'A').toUpperCase();
      const sourceUrl = `https://codeforces.com/problemset/problem/${contest}/${index}`;
      return {
        platform: 'codeforces',
        problem_code: `CF-${contest}${index}`,
        title: contest === '4' && index === 'A' ? 'Watermelon' : `Codeforces ${contest}${index}`,
        difficulty: contest === '4' ? 'easy' : 'medium',
        statement:
          `Sample preview import for Codeforces ${contest}${index}. Determine if a weight w can be divided into two positive even integer parts.\n\nSource: ${sourceUrl}`,
        input_format: 'Single integer w (1 <= w <= 100).',
        output_format: 'Print YES or NO.',
        constraints_text: `Codeforces ${contest}${index} · Rating 800 · Tags: brute force, math · Time: 1 second`,
        sample_input: '8',
        sample_output: 'YES',
        source_url: sourceUrl,
        tags: ['brute force', 'math'],
        partial: false,
        warning: '',
      };
    }
    const numMatch = cleanRef.match(/\d+/);
    const num = numMatch?.[0] || '1';
    const isTwoSum = num === '1' || /two-sum/i.test(cleanRef);
    const slug = isTwoSum ? 'two-sum' : cleanRef.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const sourceUrl = `https://leetcode.com/problems/${slug}/`;
    return {
      platform: 'leetcode',
      problem_code: `LC-${num}`,
      title: isTwoSum ? 'Two Sum' : `LeetCode Problem #${num}`,
      difficulty: isTwoSum ? 'easy' : 'medium',
      statement: isTwoSum
        ? `Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.\n\nExample 1:\nInput: nums = [2,7,11,15], target = 9\nOutput: [0,1]\n\nSource: ${sourceUrl}`
        : `Sample preview statement imported for LeetCode #${num}.\n\nSource: ${sourceUrl}`,
      input_format: '',
      output_format: '',
      constraints_text: '• 2 <= nums.length <= 10^4\n• -10^9 <= nums[i] <= 10^9\n\nTopics: Array, Hash Table',
      sample_input: 'nums = [2,7,11,15], target = 9',
      sample_output: '[0,1]',
      source_url: sourceUrl,
      tags: ['Array', 'Hash Table'],
      partial: false,
      warning: '',
    };
  };
  const saveCpProblem = async (input: CpProblemInput) => {
    const actor = requireCpMentorOrAdmin();
    const weekNumber = Number(input.week_number);
    if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 10) {
      throw new Error('Week number must be a whole number between 1 and 10.');
    }
    const cleanCode = input.problem_code.trim().toUpperCase();
    const cleanTitle = input.title.trim();
    const cleanStmt = input.statement.trim();
    if (cleanCode.length < 1 || cleanCode.length > 24) {
      throw new Error('Problem code must contain 1–24 characters.');
    }
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      throw new Error('Problem title must contain 3–140 characters.');
    }
    if (!['easy', 'medium', 'hard'].includes(input.difficulty)) {
      throw new Error('Choose easy, medium, or hard difficulty.');
    }
    if (cleanStmt.length < 10 || cleanStmt.length > 12000) {
      throw new Error('Problem statement must contain 10–12000 characters.');
    }
    const deadlineAt = input.deadline_at?.trim()
      ? new Date(input.deadline_at).toISOString()
      : null;
    if (input.deadline_at?.trim() && !Number.isFinite(Date.parse(input.deadline_at))) {
      throw new Error('Enter a valid deadline timestamp.');
    }
    const editorialUnlockAt = input.editorial_unlock_at?.trim()
      ? new Date(input.editorial_unlock_at).toISOString()
      : null;
    if (input.editorial_unlock_at?.trim() && !Number.isFinite(Date.parse(input.editorial_unlock_at))) {
      throw new Error('Enter a valid editorial unlock timestamp.');
    }
    const topicTags = normalizeTopicTags(input.topic_tags);
    const normalizedTests = input.test_cases !== undefined
      ? normalizeCpTestCases(input.test_cases)
      : undefined;
    const firstSample = normalizedTests?.find((t) => !t.is_hidden);
    const sampleIn = input.sample_input !== undefined ? input.sample_input : (firstSample?.stdin ?? '');
    const sampleOut = input.sample_output !== undefined
      ? input.sample_output
      : (firstSample?.expected_output ?? '');
    if (isLive) {
      await api('upsert_cp_problem', {
        ...(input.id ? { id: input.id } : {}),
        week_number: weekNumber,
        problem_code: cleanCode,
        title: cleanTitle,
        difficulty: input.difficulty,
        topic_tags: topicTags,
        statement: cleanStmt,
        input_format: (input.input_format || '').trim(),
        output_format: (input.output_format || '').trim(),
        constraints_text: (input.constraints_text || '').trim(),
        sample_input: sampleIn,
        sample_output: sampleOut,
        additional_requirements: (input.additional_requirements || '').trim(),
        deadline_at: deadlineAt,
        is_published: input.is_published !== false,
        editorial_md: (input.editorial_md || '').trim(),
        editorial_published: Boolean(input.editorial_published),
        editorial_unlock_at: editorialUnlockAt,
        ...(normalizedTests !== undefined ? { test_cases: normalizedTests } : {}),
      });
      return;
    }
    const next = structuredClone(data);
    next.cp_problems = next.cp_problems || [];
    if (
      next.cp_problems.some(
        (p) =>
          p.week_number === weekNumber &&
          p.problem_code.toUpperCase() === cleanCode &&
          p.id !== input.id,
      )
    ) {
      throw new Error(`Week ${weekNumber} already has a problem labeled ${cleanCode}.`);
    }
    const nowIso = new Date().toISOString();
    const existing = input.id ? next.cp_problems.find((p) => p.id === input.id) : undefined;
    if (existing) {
      existing.week_number = weekNumber;
      existing.problem_code = cleanCode;
      existing.title = cleanTitle;
      existing.difficulty = input.difficulty;
      existing.topic_tags = topicTags;
      existing.statement = cleanStmt;
      existing.input_format = (input.input_format || '').trim();
      existing.output_format = (input.output_format || '').trim();
      existing.constraints_text = (input.constraints_text || '').trim();
      existing.sample_input = sampleIn;
      existing.sample_output = sampleOut;
      existing.additional_requirements = (input.additional_requirements || '').trim();
      existing.deadline_at = deadlineAt;
      existing.is_published = input.is_published !== false;
      existing.editorial_md = (input.editorial_md || '').trim();
      existing.editorial_published = Boolean(input.editorial_published);
      existing.editorial_unlock_at = editorialUnlockAt;
      if (normalizedTests !== undefined) existing.test_cases = normalizedTests;
      existing.updated_at = nowIso;
    } else {
      next.cp_problems.push({
        id: crypto.randomUUID(),
        week_number: weekNumber,
        problem_code: cleanCode,
        title: cleanTitle,
        difficulty: input.difficulty,
        topic_tags: topicTags,
        statement: cleanStmt,
        input_format: (input.input_format || '').trim(),
        output_format: (input.output_format || '').trim(),
        constraints_text: (input.constraints_text || '').trim(),
        sample_input: sampleIn,
        sample_output: sampleOut,
        additional_requirements: (input.additional_requirements || '').trim(),
        deadline_at: deadlineAt,
        is_published: input.is_published !== false,
        editorial_md: (input.editorial_md || '').trim(),
        editorial_published: Boolean(input.editorial_published),
        editorial_unlock_at: editorialUnlockAt,
        test_cases: normalizedTests || [],
        created_by: actor.id,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
  };
  const deleteCpProblem = async (id: string) => {
    requireCpMentorOrAdmin();
    if (isLive) {
      await api('delete_cp_problem', { id });
      return;
    }
    const next = structuredClone(data);
    const list = next.cp_problems || [];
    const filtered = list.filter((p) => p.id !== id);
    if (filtered.length === list.length) throw new Error('Problem not found.');
    next.cp_problems = filtered;
    next.cp_submissions = (next.cp_submissions || []).filter((s) => s.problem_id !== id);
    savePreview(next);
  };
  const runCpSamples = async (
    problemId: string,
    language: CpLanguage,
    sourceCode: string,
  ): Promise<CpSampleRunResult> => {
    requireUser();
    if (!CP_LANGUAGES.some((item) => item.id === language)) {
      throw new Error('Choose a supported programming language.');
    }
    if (sourceCode.trim().length < 5 || sourceCode.length > 30000) {
      throw new Error('Source code must contain 5–30000 characters.');
    }
    if (isLive) {
      return runCpSampleTests(
        { problem_id: problemId, language, source_code: sourceCode },
        session?.access_token || '',
      );
    }
    const problem = (data.cp_problems || []).find((p) => p.id === problemId && p.is_published);
    if (!problem) throw new Error('This coding problem is not available.');
    const samples = (problem.test_cases || []).filter((t) => !t.is_hidden);
    const list = samples.length > 0
      ? samples
      : problem.sample_input || problem.sample_output
      ? [{ ordinal: 1, stdin: problem.sample_input, expected_output: problem.sample_output, is_hidden: false }]
      : [];
    if (list.length === 0) {
      throw new Error('This problem does not have visible sample test cases yet.');
    }
    return {
      verdict: 'accepted',
      passed_tests: list.length,
      total_tests: list.length,
      correctness_score: 10,
      runtime_ms: 19,
      memory_kb: 2450,
      message: `All ${list.length} sample tests passed (preview simulation).`,
      sample_results: list.map((t, idx) => ({
        ordinal: t.ordinal || idx + 1,
        is_hidden: false,
        verdict: 'accepted',
        passed: true,
        runtime_ms: 19,
        memory_kb: 2450,
        stdin: t.stdin,
        expected_output: t.expected_output,
        actual_output: t.expected_output,
        error: '',
      })),
    };
  };
  const submitCpSolution = async (input: CpSubmissionInput) => {
    const actor = requireUser();
    if (!CP_LANGUAGES.some((item) => item.id === input.language)) {
      throw new Error('Choose a supported programming language.');
    }
    if (input.source_code.trim().length < 5 || input.source_code.length > 30000) {
      throw new Error('Source code must contain 5–30000 characters.');
    }
    if (isLive) {
      await api('submit_cp_solution', {
        problem_id: input.problem_id,
        language: input.language,
        source_code: input.source_code,
        claimed_time_complexity: (input.claimed_time_complexity || '').trim(),
        claimed_space_complexity: (input.claimed_space_complexity || '').trim(),
        approach_notes: (input.approach_notes || '').trim(),
      });
      return;
    }
    const next = structuredClone(data);
    next.cp_submissions = next.cp_submissions || [];
    const problem = (next.cp_problems || []).find(
      (p) => p.id === input.problem_id && p.is_published,
    );
    if (!problem) throw new Error('This coding problem is not available for submission.');
    const existing = next.cp_submissions.find(
      (s) => s.problem_id === input.problem_id && s.user_id === actor.id,
    );
    if (existing?.status === 'evaluated') {
      throw new Error('This submission has already been evaluated by a mentor.');
    }
    const totalTests = (problem.test_cases || []).length;
    const hiddenCount = (problem.test_cases || []).filter((t) => t.is_hidden).length;
    const previewVerdict = totalTests > 0 ? 'accepted' : 'no_tests';
    const previewCorrectness = computeCorrectnessScore(totalTests, totalTests, previewVerdict);
    const nowIso = new Date().toISOString();
    if (existing) {
      existing.language = input.language;
      existing.source_code = input.source_code;
      existing.claimed_time_complexity = (input.claimed_time_complexity || '').trim();
      existing.claimed_space_complexity = (input.claimed_space_complexity || '').trim();
      existing.approach_notes = (input.approach_notes || '').trim();
      existing.correctness_score = previewCorrectness;
      existing.judge_verdict = previewVerdict;
      existing.passed_tests = totalTests;
      existing.total_tests = totalTests;
      existing.runtime_ms = totalTests > 0 ? 24 : null;
      existing.memory_kb = totalTests > 0 ? 2560 : null;
      existing.judge_message = totalTests > 0
        ? `All ${totalTests} tests passed (${hiddenCount} hidden).`
        : 'No automated test cases attached yet.';
      existing.judge_queued_at = nowIso;
      existing.judge_completed_at = totalTests > 0 ? nowIso : null;
      existing.status = 'submitted';
      existing.updated_at = nowIso;
    } else {
      next.cp_submissions.push({
        id: crypto.randomUUID(),
        problem_id: input.problem_id,
        user_id: actor.id,
        language: input.language,
        source_code: input.source_code,
        claimed_time_complexity: (input.claimed_time_complexity || '').trim(),
        claimed_space_complexity: (input.claimed_space_complexity || '').trim(),
        approach_notes: (input.approach_notes || '').trim(),
        correctness_score: previewCorrectness,
        time_complexity_score: null,
        space_complexity_score: null,
        structure_score: null,
        total_score: 0,
        judge_verdict: previewVerdict,
        passed_tests: totalTests,
        total_tests: totalTests,
        runtime_ms: totalTests > 0 ? 24 : null,
        memory_kb: totalTests > 0 ? 2560 : null,
        judge_message: totalTests > 0
          ? `All ${totalTests} tests passed (${hiddenCount} hidden).`
          : 'No automated test cases attached yet.',
        judge_queued_at: nowIso,
        judge_completed_at: totalTests > 0 ? nowIso : null,
        mentor_feedback: '',
        status: 'submitted',
        evaluated_by: null,
        evaluated_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
  };
  const gradeCpSubmission = async (input: CpGradeInput) => {
    const actor = requireCpMentorOrAdmin();
    const checkScore = (val: number, label: string) => {
      if (!Number.isInteger(val) || val < 0 || val > 10) {
        throw new Error(`${label} marks must be an integer between 0 and 10.`);
      }
      return val;
    };
    const c = input.correctness_score !== undefined && input.correctness_score !== null
      ? checkScore(Number(input.correctness_score), 'Correctness')
      : undefined;
    const t = checkScore(Number(input.time_complexity_score), 'Time complexity');
    const sp = checkScore(Number(input.space_complexity_score), 'Space complexity');
    const st = checkScore(Number(input.structure_score), 'Overall structure');
    const status = input.status || 'evaluated';
    if (!['evaluated', 'needs_revision'].includes(status)) {
      throw new Error('Choose evaluated or needs_revision.');
    }
    if (isLive) {
      await api('grade_cp_submission', {
        submission_id: input.submission_id,
        ...(c !== undefined ? { correctness_score: c } : {}),
        time_complexity_score: t,
        space_complexity_score: sp,
        structure_score: st,
        mentor_feedback: (input.mentor_feedback || '').trim(),
        status,
      });
      return;
    }
    const next = structuredClone(data);
    const sub = (next.cp_submissions || []).find((s) => s.id === input.submission_id);
    if (!sub) throw new Error('Submission not found.');
    const resolvedCorrectness = c ?? sub.correctness_score ?? 0;
    const nowIso = new Date().toISOString();
    sub.correctness_score = resolvedCorrectness;
    sub.time_complexity_score = t;
    sub.space_complexity_score = sp;
    sub.structure_score = st;
    sub.total_score = resolvedCorrectness + t + sp + st;
    sub.mentor_feedback = (input.mentor_feedback || '').trim();
    sub.status = status;
    sub.evaluated_by = actor.id;
    sub.evaluated_at = nowIso;
    sub.updated_at = nowIso;
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
  };
  const requeueCpJudge = async (submissionId: string) => {
    requireCpMentorOrAdmin();
    if (isLive) {
      await api('requeue_cp_judge', { submission_id: submissionId });
      return;
    }
    const next = structuredClone(data);
    const sub = (next.cp_submissions || []).find((s) => s.id === submissionId);
    if (!sub) throw new Error('Submission not found.');
    const prob = (next.cp_problems || []).find((p) => p.id === sub.problem_id);
    const count = (prob?.test_cases || []).length;
    if (count === 0) {
      throw new Error('Add at least one test case to this problem before running the auto-judge.');
    }
    const nowIso = new Date().toISOString();
    sub.judge_verdict = 'accepted';
    sub.passed_tests = count;
    sub.total_tests = count;
    sub.correctness_score = 10;
    sub.runtime_ms = 23;
    sub.memory_kb = 2500;
    sub.judge_message = `All ${count} tests passed.`;
    sub.judge_completed_at = nowIso;
    savePreview(next);
  };
  const bulkFinalizeFailedCp = async (
    problemId: string | null = null,
    weekNumber: number | null = null,
  ): Promise<number> => {
    const actor = requireCpMentorOrAdmin();
    if (isLive) {
      const summary = await api('bulk_finalize_failed_cp', {
        ...(problemId ? { problem_id: problemId } : {}),
        ...(weekNumber ? { week_number: weekNumber } : {}),
      });
      return Number(summary?.finalized_count ?? 0);
    }
    const next = structuredClone(data);
    const problemMap = new Map((next.cp_problems || []).map((p) => [p.id, p]));
    const failedVerdicts = new Set(['wrong_answer', 'tle', 'mle', 'runtime_error', 'compile_error']);
    const nowIso = new Date().toISOString();
    let count = 0;
    for (const sub of next.cp_submissions || []) {
      const prob = problemMap.get(sub.problem_id);
      if (!prob) continue;
      if (sub.status === 'evaluated' || sub.user_id === actor.id) continue;
      if (!failedVerdicts.has(sub.judge_verdict || '')) continue;
      if (problemId && sub.problem_id !== problemId) continue;
      if (weekNumber && prob.week_number !== weekNumber) continue;
      sub.correctness_score = sub.correctness_score ?? 0;
      sub.time_complexity_score = 0;
      sub.space_complexity_score = 0;
      sub.structure_score = 0;
      sub.total_score = sub.correctness_score;
      if (!sub.mentor_feedback.trim()) {
        sub.mentor_feedback = 'Auto-finalized: submission did not pass all automated test cases.';
      }
      sub.status = 'evaluated';
      sub.evaluated_by = actor.id;
      sub.evaluated_at = nowIso;
      sub.updated_at = nowIso;
      count += 1;
    }
    savePreview(next);
    return count;
  };
  const uploadCpEditorialPdf = async (
    file: File,
  ): Promise<{ url: string; file_name: string }> => {
    requireCpMentorOrAdmin();
    if (!file || file.size === 0 || file.size > MAX_CP_EDITORIAL_BYTES) {
      throw new Error('Editorial PDF must be 15 MB or smaller.');
    }
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      throw new Error('Select a PDF (.pdf) file to upload directly, or paste a Google Docs URL.');
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the selected PDF file.'));
      reader.readAsDataURL(file);
    });
    if (isLive) {
      const uploaded = await uploadCpEditorialFile(
        dataUrl,
        file.name,
        session?.access_token || '',
      );
      return { url: uploaded.url, file_name: uploaded.file_name };
    }
    return { url: dataUrl, file_name: file.name || 'editorial.pdf' };
  };
  const saveCpEditorialResource = async (input: CpEditorialResourceInput) => {
    const actor = requireCpMentorOrAdmin();
    const weekNumber = Number(input.week_number);
    if (!Number.isInteger(weekNumber) || weekNumber < 1 || weekNumber > 10) {
      throw new Error('Week number must be a whole number between 1 and 10.');
    }
    const cleanTitle = (input.title || '').trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      throw new Error('Editorial title must contain 3–140 characters.');
    }
    const cleanUrl = normalizeCpEditorialResourceUrl(input.resource_url, !isLive);
    let unlockAt: string | null = null;
    if (input.unlock_at) {
      if (!Number.isFinite(Date.parse(input.unlock_at))) {
        throw new Error('Enter a valid unlock date and time.');
      }
      unlockAt = new Date(input.unlock_at).toISOString();
    }
    if (isLive) {
      await api('upsert_cp_editorial_resource', {
        id: input.id || null,
        week_number: weekNumber,
        title: cleanTitle,
        description: (input.description || '').trim(),
        resource_kind: input.resource_kind || 'pdf',
        resource_url: cleanUrl,
        file_name: (input.file_name || '').trim(),
        is_published: input.is_published !== false,
        unlock_at: unlockAt,
      });
      return;
    }
    const next = structuredClone(data);
    next.cp_editorial_resources = next.cp_editorial_resources || [];
    const nowIso = new Date().toISOString();
    const existing = input.id ? next.cp_editorial_resources.find((r) => r.id === input.id) : undefined;
    if (existing) {
      existing.week_number = weekNumber;
      existing.title = cleanTitle;
      existing.description = (input.description || '').trim();
      existing.resource_kind = input.resource_kind || 'pdf';
      existing.resource_url = cleanUrl;
      existing.file_name = (input.file_name || '').trim();
      existing.is_published = input.is_published !== false;
      existing.unlock_at = unlockAt;
      existing.updated_at = nowIso;
    } else {
      next.cp_editorial_resources.push({
        id: crypto.randomUUID(),
        week_number: weekNumber,
        title: cleanTitle,
        description: (input.description || '').trim(),
        resource_kind: input.resource_kind || 'pdf',
        resource_url: cleanUrl,
        file_name: (input.file_name || '').trim(),
        is_published: input.is_published !== false,
        unlock_at: unlockAt,
        created_by: actor.id,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    if (!next.profiles.some((p) => p.id === actor.id)) next.profiles.push(actor);
    savePreview(next);
  };
  const deleteCpEditorialResource = async (id: string) => {
    requireCpMentorOrAdmin();
    if (isLive) {
      await api('delete_cp_editorial_resource', { id });
      return;
    }
    const next = structuredClone(data);
    const list = next.cp_editorial_resources || [];
    const filtered = list.filter((r) => r.id !== id);
    if (filtered.length === list.length) throw new Error('Editorial resource not found.');
    next.cp_editorial_resources = filtered;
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
  const requestIssueAccess = async (openModal = 'add-mentor-repo') => {
    if (!supabase) return;
    try {
      sessionStorage.setItem('oscc-gh-issue-scope', '1');
    } catch { /* Ignore storage failures. */ }
    const suffix = openModal ? `&open=${encodeURIComponent(openModal)}` : '';
    const { error: authError } = await supabase.auth.signInWithOAuth({
      provider: 'github',
      options: {
        scopes: 'public_repo',
        redirectTo: `${location.origin}/auth/callback?issue_scope=1${suffix}`,
      },
    });
    if (authError) throw authError;
  };
  const signOut = async () => {
    invalidateCampCache('private');
    setIssueToken('');
    try {
      sessionStorage.removeItem('oscc-gh-issue-token');
      sessionStorage.removeItem('oscc-gh-issue-scope');
    } catch { /* Ignore storage failures. */ }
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
        revision,
        user,
        accessToken: session?.access_token,
        issueToken,
        role,
        portalView,
        setPortalView: (view) => setMentorViewOverride(view),
        loading,
        error,
        toast,
        preview: !isLive,
        notify,
        refresh,
        signIn,
        requestIssueAccess,
        hasIssuePermission,
        signOut,
        inspectRepo,
        enterPreview: (value = 'participant') => {
          if (!isLive) {
            setMentorViewOverride(null);
            setPreviewRole(value);
          }
        },
        changePreviewRole: (value) => {
          if (!isLive) {
            setMentorViewOverride(null);
            setPreviewRole(value);
          }
        },
        resetPreview: () => {
          if (!isLive) {
            savePreview(initialDemo());
            notify('Local preview reset.');
          }
        },
        simulateMerge,
        submit,
        addMentorProject,
        provisionSlots,
        bookSlotPr,
        syncSlots,
        review,
        scorePullRequest,
        saveResourceProgress,
        verifyResourceProgress,
        updateProject,
        setCapacity,
        assignMentor,
        syncMentorAccess,
        updateSettings,
        saveAnnouncement,
        deleteAnnouncement,
        uploadCpScreenshot,
        uploadCpEditorialPdf,
        importCpProblem,
        saveCpProblem,
        deleteCpProblem,
        saveCpEditorialResource,
        deleteCpEditorialResource,
        runCpSamples,
        submitCpSolution,
        gradeCpSubmission,
        requeueCpJudge,
        bulkFinalizeFailedCp,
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
