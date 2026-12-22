import { PixelItem } from '../components/PixelItem';
import { ContributionHeatmap, type HeatmapSeries } from '../components/ContributionHeatmap';
import { MentorRepoSetupPanel } from '../components/MentorRepoSetupPanel';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Award,
  Blocks,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FolderGit2,
  GitPullRequest,
  LayoutDashboard,
  Megaphone,
  Pencil,
  Pickaxe,
  Pin,
  Plus,
  RefreshCw,
  Save,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import {
  Avatar,
  DomainIcon,
  Empty,
  External,
  Loading,
  Modal,
  PageHeading,
  Pagination,
  ProjectRepoStats,
  PrScoreForm,
  QualityScoreBadge,
  ReadError,
  SignInPanel,
  Status,
} from '../components/UI';
import { CampApiError } from '../lib/camp-api';
import {
  drivePreviewImageUrl,
  extractGoogleDriveFileId,
  MICROSOFT_LEARN_PLANS,
  resourceStatusLabel,
} from '../lib/resources';
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  badgesFor,
  formatDate,
  safeExternalUrl,
} from '../lib/rules';
import { useCampRead } from '../lib/use-camp-read';
import {
  type AddMentorProjectResult,
  type AdminResourceSubmission,
  type Announcement,
  type AnnouncementCategory,
  type AnnouncementInput,
  type DashboardResult,
  type Domain,
  type DomainId,
  type InspectedRepoDetails,
  type MentorDashboardAssignment,
  type MentorMergedPr,
  type MentorRepoOpenIssue,
  type MentorRepoOpenPr,
  type MentorTokenRequiredRepo,
  type PortalView,
  type Project,
  type ProposalInput,
  type ReviewDecision,
  type Role,
  type SlotDuplicateConflict,
  teamSlugForDomain,
} from '../types';

function SlotConflictBadge({ conflict }: { conflict?: SlotDuplicateConflict | null }) {
  if (!conflict) return null;
  if (conflict.kind === 'already_booked') {
    return (
      <p className='slot-conflict-flag'>
        Already booked {conflict.primary_repo}
        {conflict.primary_pr_number ? ` (#${conflict.primary_pr_number})` : ''} in this domain
      </p>
    );
  }
  if (conflict.kind === 'duplicate_open') {
    return (
      <p className='slot-conflict-flag'>
        Duplicate slot PR — earliest open PR is {conflict.primary_repo} #{conflict.primary_pr_number}
      </p>
    );
  }
  return (
    <p className='slot-conflict-note'>
      Primary open PR (also applied on {conflict.duplicate_repos?.join(', ')})
    </p>
  );
}

function AdminResourceSubmissionRow({
  item,
  selfId,
  busy,
  onReview,
}: {
  item: AdminResourceSubmission;
  selfId: string;
  busy: boolean;
  onReview: (verified: boolean, note: string) => Promise<void>;
}) {
  const [note, setNote] = useState(item.review_note || '');
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setNote(item.review_note || '');
  }, [item.review_note, item.user_id, item.plan_id]);

  useEffect(() => {
    setPreviewFailed(false);
  }, [item.transcript_url]);

  const planTitle = MICROSOFT_LEARN_PLANS.find((p) => p.id === item.plan_id)?.title || item.plan_id;
  const badge = resourceStatusLabel(item);
  const isSelf = item.user_id === selfId;
  const proofKind = item.proof_kind ||
    (item.transcript_url?.startsWith('https://drive.google.com/')
      ? 'drive'
      : item.transcript_url?.startsWith('https://learn.microsoft.com/')
      ? 'transcript'
      : 'none');
  const driveId = item.drive_file_id || extractGoogleDriveFileId(item.transcript_url);
  const previewUrl = item.drive_preview_url || drivePreviewImageUrl(driveId);

  return (
    <div className='resource-submission-card'>
      <div className='resource-submission-head'>
        <div>
          <strong>
            @{item.username} · {planTitle}
          </strong>
          <p className='sync-note' style={{ marginTop: '0.2rem' }}>
            {proofKind === 'drive' && item.transcript_url
              ? (
                <>
                  Google Drive screenshot ·{' '}
                  <External href={item.transcript_url}>Open Drive screenshot</External>
                </>
              )
              : proofKind === 'transcript' && item.transcript_url
              ? (
                <>
                  Microsoft Learn transcript ·{' '}
                  <External href={item.transcript_url}>Open Microsoft Learn transcript</External>
                </>
              )
              : 'No proof URL submitted yet.'}
          </p>
        </div>
        <Status value={badge.tone} text={badge.label} />
      </div>

      {proofKind === 'drive' && previewUrl && !previewFailed && (
        <a
          href={item.transcript_url}
          target='_blank'
          rel='noreferrer'
          className='resource-proof-preview'
        >
          <img
            className='resource-drive-preview'
            src={previewUrl}
            alt={`Google Drive screenshot proof from @${item.username}`}
            loading='lazy'
            onError={() => setPreviewFailed(true)}
          />
        </a>
      )}
      {proofKind === 'drive' && previewFailed && (
        <p className='sync-note'>
          Image preview unavailable — check Drive sharing settings or open the link directly.
        </p>
      )}
      {item.duplicate_with && item.duplicate_with.length > 0 && (
        <p className='resource-duplicate-flag'>
          Duplicate Drive file also submitted by:{' '}
          {item.duplicate_with.map((u) => `@${u}`).join(', ')}
        </p>
      )}
      {proofKind === 'transcript' && item.transcript_summary?.found && (
        <p className='resource-proof-meta'>
          Learn profile: {item.transcript_summary.user_name || 'Shared user'} ·{' '}
          {item.transcript_summary.total_modules ?? 0} modules ·{' '}
          {item.transcript_summary.total_paths ?? 0} learning paths
          {item.transcript_summary.sample_modules?.length
            ? ` (${item.transcript_summary.sample_modules.slice(0, 3).join(', ')})`
            : ''}
        </p>
      )}
      {proofKind === 'transcript' && item.transcript_summary && !item.transcript_summary.found && (
        <p className='resource-hint resource-hint-warn'>{item.transcript_summary.error}</p>
      )}
      {item.review_note && (
        <p className='resource-review-note'>
          <strong>Current note:</strong> {item.review_note}
        </p>
      )}

      <div className='resource-submission-actions'>
        <input
          type='text'
          aria-label={`Review note for ${item.username} ${item.plan_id}`}
          placeholder='Optional verification note or reason to re-upload...'
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy || isSelf}
        />
        <button
          type='button'
          className={item.verified ? 'button secondary small-button' : 'button primary small-button'}
          disabled={busy || isSelf}
          onClick={() => void onReview(!item.verified, note)}
        >
          {item.verified ? 'Verified' : 'Verify for certificate'}
        </button>
        {!item.verified && (
          <button
            type='button'
            className='button secondary small-button'
            disabled={busy || isSelf}
            onClick={() =>
              void onReview(
                false,
                note.trim() ||
                  'Please re-upload a Google Drive screenshot showing your profile email + plan completion badge, or a public Microsoft Learn transcript URL.',
              )}
          >
            Request fix
          </button>
        )}
      </div>
    </div>
  );
}

function WorkspaceNav() {
  const { role } = useCamp();
  return (
    <nav className='workspace-nav' aria-label='Workspace navigation'>
      <NavLink to='/dashboard'>
        <LayoutDashboard size={17} />Builder’s hub
      </NavLink>
      {role !== 'participant' && (
        <NavLink to='/review'>
          <CheckCircle2 size={17} />Mentor review
        </NavLink>
      )}
      {role === 'admin' && (
        <NavLink to='/admin'>
          <ShieldCheck size={17} />Camp settings
        </NavLink>
      )}
    </nav>
  );
}
function FormError({ message }: { message: string }) {
  return message ? <div className='form-error' role='alert'>{message}</div> : null;
}
function syncSlotsFeedback(res?: Record<string, unknown> | void) {
  const warnings = Array.isArray(res?.warnings)
    ? res.warnings.filter((w): w is string => typeof w === 'string')
    : [];
  if (warnings[0]) return warnings[0];
  const closedCount = Array.isArray(res?.closed_duplicates) ? res.closed_duplicates.length : 0;
  return closedCount > 0
    ? `Slot status synced and ${closedCount} duplicate open slot PR(s) closed.`
    : 'Slot status and PR templates synced with GitHub.';
}
function ProposalForm(
  { project, mentorPersonal = false, onDone, onCancel }: {
    project?: Project;
    mentorPersonal?: boolean;
    onDone: (result?: AddMentorProjectResult) => void;
    onCancel: () => void;
  },
) {
  const {
    data,
    submit,
    addMentorProject,
    inspectRepo,
    hasIssuePermission,
    requestIssueAccess,
    preview,
    user,
    role,
  } = useCamp();
  const capacity = useCampRead('get_home_summary');
  const [busy, setBusy] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [inspectStatus, setInspectStatus] = useState('');
  const [inspectNeedsToken, setInspectNeedsToken] = useState(false);
  const [inspected, setInspected] = useState<InspectedRepoDetails | null>(null);
  const [createIssue, setCreateIssue] = useState(false);
  const [issueTitle, setIssueTitle] = useState('');
  const [error, setError] = useState('');
  const allowedDomains = mentorPersonal && role === 'mentor'
    ? data.domains.filter((d) =>
      data.mentors.some((m) => m.user_id === user?.id && m.domain_id === d.id)
    )
    : data.domains;
  const initialDraftRepo = (() => {
    if (!mentorPersonal || project?.repo_url) return '';
    try {
      const saved = sessionStorage.getItem('oscc-mentor-draft-repo') || '';
      if (saved) sessionStorage.removeItem('oscc-mentor-draft-repo');
      return saved;
    } catch {
      return '';
    }
  })();
  const [input, setInput] = useState<ProposalInput>({
    id: project?.id,
    repo_url: project?.repo_url || initialDraftRepo,
    title: project?.title || '',
    description: project?.description || '',
    domain_id: project?.domain_id || allowedDomains[0]?.id || 'web-dev',
    tech_stack: project?.tech_stack || [],
    help_needed: project?.help_needed || '',
    deployment_url: project?.deployment_url || '',
    thumbnail_url: project?.thumbnail_url || '',
  });
  const change = (key: keyof ProposalInput, value: string | string[]) =>
    setInput((current) => ({ ...current, [key]: value }));

  const runInspect = async (targetUrl: string, overwriteFilled = false) => {
    const cleanUrl = targetUrl.trim();
    if (!/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/?$/i.test(cleanUrl)) {
      if (overwriteFilled) {
        setError('Enter a valid GitHub repository URL like https://github.com/you/repo.');
      }
      return;
    }
    setError('');
    setInspectNeedsToken(false);
    setInspecting(true);
    setInspectStatus('Fetching repository details from GitHub…');
    try {
      const details = await inspectRepo(cleanUrl);
      setInspected(details);
      setInput((current) => ({
        ...current,
        repo_url: details.repo_url || cleanUrl,
        title: overwriteFilled || !current.title.trim() ? details.title : current.title,
        description: overwriteFilled || !current.description.trim()
          ? details.description
          : current.description,
        tech_stack: overwriteFilled || current.tech_stack.length === 0
          ? details.tech_stack
          : current.tech_stack,
        deployment_url: overwriteFilled || !current.deployment_url.trim()
          ? details.deployment_url
          : current.deployment_url,
        thumbnail_url: overwriteFilled || !(current.thumbnail_url || '').trim()
          ? details.thumbnail_url
          : current.thumbnail_url,
        help_needed: overwriteFilled || !current.help_needed.trim()
          ? details.help_needed_suggestion || current.help_needed
          : current.help_needed,
      }));
      setInspectStatus(
        `Loaded details & ${details.open_issues.length} open ${
          details.open_issues.length === 1 ? 'issue' : 'issues'
        } from ${details.owner_login}/${details.repo_name}.`,
      );
    } catch (caught) {
      setInspectStatus('');
      if (
        caught instanceof CampApiError &&
        (caught.code === 'GITHUB_TOKEN_REQUIRED' || caught.status === 403)
      ) {
        setInspectNeedsToken(true);
      }
      if (overwriteFilled) {
        setError(caught instanceof Error ? caught.message : 'Could not fetch repository details.');
      }
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    if (mentorPersonal && initialDraftRepo) {
      void runInspect(initialDraftRepo, false);
    }
    // Run once when reopening after incremental OAuth permission grant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleExistingIssue = (issue: InspectedRepoDetails['open_issues'][number]) => {
    const line = `#${issue.number} ${issue.title} (${issue.html_url})`;
    setInput((current) => {
      const lines = current.help_needed
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const exists = lines.some((l) => l.includes(issue.html_url) || l.startsWith(`#${issue.number} `));
      const nextLines = exists
        ? lines.filter((l) => !l.includes(issue.html_url) && !l.startsWith(`#${issue.number} `))
        : [...lines, line];
      return { ...current, help_needed: nextLines.join('\n').slice(0, 1000) };
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (input.deployment_url && !safeExternalUrl(input.deployment_url)) {
      setError('Deployment links must use HTTPS.');
      return;
    }
    if (input.thumbnail_url && !safeExternalUrl(input.thumbnail_url)) {
      setError('Thumbnail links must use HTTPS.');
      return;
    }
    setBusy(true);
    try {
      if (mentorPersonal) {
        const result = await addMentorProject(input, {
          create_issue: createIssue,
          issue_title: issueTitle.trim() || `Good first contribution: ${input.title.trim()}`,
        });
        onDone(result);
      } else {
        await submit(input);
        onDone();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Submission failed. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  const repoUrlField = (
    <label>
      GitHub repository URL
      <div className={mentorPersonal ? 'repo-fetch-row' : undefined}>
        <input
          required
          type='url'
          maxLength={300}
          value={input.repo_url}
          onChange={(e) => {
            change('repo_url', e.target.value);
            if (mentorPersonal) setInspectStatus('');
          }}
          onBlur={(e) => {
            if (mentorPersonal && !inspected) void runInspect(e.target.value, false);
          }}
          placeholder={`https://github.com/${user?.username || 'you'}/your-project`}
        />
        {mentorPersonal && (
          <button
            type='button'
            className='button secondary small-button'
            disabled={inspecting || !input.repo_url.trim()}
            onClick={() => void runInspect(input.repo_url, true)}
          >
            <RefreshCw size={14} />
            {inspecting ? 'Fetching…' : 'Fetch from GitHub'}
          </button>
        )}
      </div>
      <small>
        {mentorPersonal
          ? 'Paste your public GitHub repo URL to auto-fill title, description, tech stack, thumbnail, and open issues.'
          : 'A public repository owned by your personal GitHub account.'}
      </small>
      {inspectStatus && <small className='inspect-status'>{inspectStatus}</small>}
      {mentorPersonal && inspectNeedsToken && !preview && !hasIssuePermission && (
        <div className='notice' style={{ marginTop: '0.5rem' }}>
          <p>
            Authorize one-time GitHub <code>public_repo</code> access so we can pull metadata,
            open issues, and pull requests from this repository.
          </p>
          <button
            type='button'
            className='button secondary small-button'
            onClick={() => {
              try {
                if (input.repo_url.trim()) {
                  sessionStorage.setItem('oscc-mentor-draft-repo', input.repo_url.trim());
                }
              } catch { /* Ignore storage failures. */ }
              void requestIssueAccess('add-mentor-repo');
            }}
          >
            Authorize GitHub repo access
          </button>
        </div>
      )}
    </label>
  );

  const projectNameField = (
    <label>
      Project name<input
        required
        minLength={3}
        maxLength={100}
        value={input.title}
        onChange={(e) => change('title', e.target.value)}
        placeholder='Give your world a name'
      />
    </label>
  );

  return (
    <form className='stack-form' onSubmit={handleSubmit}>
      <p className='form-intro'>
        {mentorPersonal
          ? 'Link a public repository from your personal GitHub account directly to your section without copying it or using participant slots.'
          : 'Tell us what you want to build and where others can help. Your project stays in your GitHub account.'}
      </p>
      {preview && (
        <div className='notice'>
          Local preview: use a repository URL beginning with https://github.com/{user?.username}/.
          No request is sent to GitHub.
        </div>
      )}
      {mentorPersonal
        ? (
          <>
            {repoUrlField}
            {projectNameField}
          </>
        )
        : (
          <>
            {projectNameField}
            {repoUrlField}
          </>
        )}
      <label>
        Camp domain<select
          value={input.domain_id}
          onChange={(e) => change('domain_id', e.target.value)}
        >
          {(allowedDomains.length ? allowedDomains : data.domains).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}{mentorPersonal
                ? ''
                : ` — ${
                  capacity.data
                    ? Math.max(
                      0,
                      d.capacity -
                        (capacity.data.domains.find((domain) => domain.id === d.id)
                          ?.approved_projects ?? 0),
                    ) + ' slots available'
                    : 'Checking capacity…'
                }`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Thumbnail image URL <span className='optional'>(optional)</span>
        <input
          type='url'
          maxLength={500}
          value={input.thumbnail_url || ''}
          onChange={(e) => change('thumbnail_url', e.target.value)}
          placeholder='https://example.com/project-cover.png'
        />
        <small>Optional HTTPS image shown as your project card thumbnail.</small>
      </label>
      <label>
        What are you building?<textarea
          required
          minLength={40}
          maxLength={3000}
          rows={4}
          value={input.description}
          onChange={(e) => change('description', e.target.value)}
          placeholder='Explain the problem, your idea, and what a useful first version would look like.'
        />
        <small>
          {mentorPersonal
            ? 'At least 40 characters. Published immediately for your section.'
            : 'At least 40 characters. Pending proposals do not reserve a project slot.'}
        </small>
      </label>
      <label>
        Technologies<input
          maxLength={200}
          value={input.tech_stack.join(', ')}
          onChange={(e) =>
            change('tech_stack', e.target.value.split(',').map((s) => s.trimStart()))}
          placeholder='React, TypeScript, PostgreSQL'
        />
        <small>Separate technologies with commas.</small>
      </label>
      {mentorPersonal && inspected && inspected.open_issues.length > 0 && (
        <div className='issue-picker'>
          <strong>Link open GitHub issues from this repository</strong>
          <div className='issue-chip-list'>
            {inspected.open_issues.map((issue) => {
              const selected = input.help_needed.includes(issue.html_url) ||
                input.help_needed.includes(`#${issue.number} `);
              return (
                <button
                  key={issue.number}
                  type='button'
                  className={selected ? 'issue-chip is-selected' : 'issue-chip'}
                  aria-pressed={selected}
                  onClick={() => toggleExistingIssue(issue)}
                >
                  #{issue.number} {issue.title}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <label>
        Where can contributors help?<textarea
          required
          maxLength={1000}
          rows={3}
          value={input.help_needed}
          onChange={(e) => change('help_needed', e.target.value)}
          placeholder='Pick existing issues above, describe tasks, or create a new GitHub issue below…'
        />
      </label>
      {mentorPersonal && (
        <div className='issue-create-box'>
          <label className='checkbox-row'>
            <input
              type='checkbox'
              checked={createIssue}
              onChange={(e) => setCreateIssue(e.target.checked)}
            />
            <span>Also open a GitHub issue on this repository with this description</span>
          </label>
          {createIssue && (
            <div className='issue-create-fields'>
              <label>
                GitHub issue title
                <input
                  maxLength={120}
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder={`Good first contribution: ${input.title || 'Project tasks'}`}
                />
              </label>
              {!preview && !hasIssuePermission && (
                <div className='notice'>
                  <p>
                    Opening an issue directly on your personal repository requires one-time GitHub{' '}
                    <code>public_repo</code> permission (asked only now).
                  </p>
                  <button
                    type='button'
                    className='button secondary small-button'
                    onClick={() => {
                      try {
                        if (input.repo_url.trim()) {
                          sessionStorage.setItem('oscc-mentor-draft-repo', input.repo_url.trim());
                        }
                      } catch { /* Ignore storage failures. */ }
                      void requestIssueAccess();
                    }}
                  >
                    Authorize GitHub issue access
                  </button>
                  <small>
                    {' '}Or submit directly to get a 1-click pre-filled GitHub issue link.
                  </small>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <label>
        Deployment URL <span className='optional'>(optional)</span>
        <input
          type='url'
          maxLength={500}
          value={input.deployment_url}
          onChange={(e) => change('deployment_url', e.target.value)}
          placeholder='https://your-project.example.com'
        />
      </label>
      <FormError message={error} />
      <div className='form-actions'>
        <button type='button' className='button secondary' onClick={onCancel}>Cancel</button>
        <button
          className='button primary'
          disabled={busy || (!mentorPersonal && !data.settings.registration_open)}
          type='submit'
        >
          <Pickaxe size={17} />
          {busy
            ? 'Submitting…'
            : mentorPersonal
            ? 'Link mentor repository'
            : project
            ? 'Resubmit for review'
            : 'Submit for mentor review'}
        </button>
      </div>
    </form>
  );
}
function EditProject({ project, onDone }: { project: Project; onDone: () => void }) {
  const { updateProject, notify } = useCamp();
  const [description, setDescription] = useState(project.description),
    [url, setUrl] = useState(project.deployment_url),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <form
      className='stack-form'
      onSubmit={async (e) => {
        e.preventDefault();
        if (url && !safeExternalUrl(url)) {
          setError('Deployment links must use HTTPS.');
          return;
        }
        setBusy(true);
        try {
          await updateProject(project.id, description, url);
          notify('Project information updated.');
          onDone();
        } catch (caught) {
          setError((caught as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className='form-intro'>
        Repository and domain changes after approval are handled by the camp administrator.
      </p>
      <label>
        Description<textarea
          required
          minLength={40}
          maxLength={3000}
          rows={6}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        Deployment URL<input
          type='url'
          maxLength={500}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <FormError message={error} />
      <button className='button primary' disabled={busy}>
        {busy ? 'Saving…' : 'Save project details'}
      </button>
    </form>
  );
}
function buildHeatmapSeries({
  role,
  portalView,
  dashboard,
}: {
  role: Role;
  portalView: PortalView;
  dashboard: DashboardResult;
}): HeatmapSeries[] {
  const personal = dashboard.daily_contributions || [];
  const mentored = dashboard.mentor_daily_contributions || [];
  const camp = dashboard.camp_daily_contributions || [];

  if (role === 'admin') {
    const series: HeatmapSeries[] = [
      {
        id: 'camp',
        label: 'All camp PRs',
        subtitle: 'Merged pull requests across all approved camp repositories in the last 30 days.',
        items: camp,
      },
      {
        id: 'personal',
        label: 'My personal PRs',
        subtitle: 'Your own verified merged pull requests over the last 30 days.',
        items: personal,
      },
    ];
    if ((dashboard.mentor_assignments || []).length > 0) {
      series.push({
        id: 'mentored',
        label: 'Mentored repos',
        subtitle: 'Merged pull requests across repositories in your assigned mentor domains.',
        items: mentored,
      });
    }
    return series;
  }

  if (role === 'mentor' && portalView === 'mentor') {
    return [
      {
        id: 'mentored',
        label: 'Mentored repos',
        subtitle: 'Merged pull requests across repositories you mentor and your personal mentor repos.',
        items: mentored,
      },
      {
        id: 'personal',
        label: 'My personal PRs',
        subtitle: 'Your own verified merged pull requests over the last 30 days.',
        items: personal,
      },
    ];
  }

  return [
    {
      id: 'personal',
      label: 'My contributions',
      subtitle: 'Your verified merged pull requests across camp repositories in the last 30 days.',
      items: personal,
    },
  ];
}

function MentorAccessPanel({
  assignments,
  preview,
}: {
  assignments: MentorDashboardAssignment[];
  preview: boolean;
}) {
  if (assignments.length === 0) return null;
  return (
    <section className='panel' style={{ marginBottom: '1.5rem' }}>
      <div className='panel-title'>
        <h2>Your mentor team &amp; repository write access</h2>
        <Users size={20} />
      </div>
      <div className='activity-list'>
        {assignments.map((assignment) => {
          const state = assignment.github_access_state || 'not_synced';
          return (
            <div className='activity-item' key={assignment.domain_id}>
              <ShieldCheck size={18} />
              <div>
                <strong>
                  {assignment.domain_name} · Team{' '}
                  <code>@{assignment.github_team_slug || teamSlugForDomain(assignment.domain_id)}</code>
                </strong>
                <p>
                  {state === 'pending'
                    ? 'GitHub invitation sent — accept your org/repo invite to activate write access (auto-updates once accepted).'
                    : state === 'active'
                    ? `Write access active on ${assignment.slots.length} slot repo(s).`
                    : assignment.github_access_error ||
                      'Ask a camp administrator to sync GitHub team write access.'}
                  {assignment.slots.length > 0 && !preview && (
                    <>
                      {' · '}
                      {assignment.slots.map((s) => s.repo_name).join(', ')}
                    </>
                  )}
                </p>
                {state === 'pending' && !preview && (
                  <p>
                    <External href='https://github.com/orgs/open-source-code-camp/invitation'>
                      Accept GitHub organization / team invitation
                    </External>
                  </p>
                )}
              </div>
              <span
                className={`status ${
                  state === 'active'
                    ? 'status-approved'
                    : state === 'pending'
                    ? 'status-pending'
                    : 'status-rejected'
                }`}
              >
                {state === 'active'
                  ? 'Write active'
                  : state === 'pending'
                  ? 'Invite pending'
                  : state}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MentorOpenPrsPanel({
  prs,
  issues,
  tokenRequiredRepos,
  hasIssuePermission,
  onRequestRepoAccess,
  preview,
  slotBusyKey,
  onBookSlotPr,
}: {
  prs: MentorRepoOpenPr[];
  issues: MentorRepoOpenIssue[];
  tokenRequiredRepos: MentorTokenRequiredRepo[];
  hasIssuePermission: boolean;
  onRequestRepoAccess: () => void;
  preview: boolean;
  slotBusyKey: string;
  onBookSlotPr: (slotId: string, prNumber: number, userLogin: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<'all' | 'slot_allocation' | 'regular' | 'issues'>('all');
  const filteredPrs = prs.filter((pr) =>
    tab === 'slot_allocation'
      ? pr.is_slot_allocation
      : tab === 'regular'
      ? !pr.is_slot_allocation
      : true
  );
  return (
    <section className='panel' style={{ marginBottom: '1.5rem' }}>
      <div className='panel-title'>
        <div>
          <h2>Open pull requests &amp; issues across your repos ({prs.length} PRs · {issues.length} issues)</h2>
          <p className='sync-note'>
            Open PRs and issues across domain slot repositories and your personal mentor repositories.
          </p>
        </div>
        <div className='view-toggle' role='group' aria-label='Filter open pull requests and issues'>
          <button
            type='button'
            className={tab === 'all' ? 'active' : ''}
            onClick={() => setTab('all')}
          >
            All PRs ({prs.length})
          </button>
          <button
            type='button'
            className={tab === 'slot_allocation' ? 'active' : ''}
            onClick={() => setTab('slot_allocation')}
          >
            Slot proposals ({prs.filter((p) => p.is_slot_allocation).length})
          </button>
          <button
            type='button'
            className={tab === 'regular' ? 'active' : ''}
            onClick={() => setTab('regular')}
          >
            Repo PRs ({prs.filter((p) => !p.is_slot_allocation).length})
          </button>
          <button
            type='button'
            className={tab === 'issues' ? 'active' : ''}
            onClick={() => setTab('issues')}
          >
            Open issues ({issues.length})
          </button>
        </div>
      </div>
      {tokenRequiredRepos.length > 0 && !preview && (
        <div className='notice' style={{ marginBottom: '1rem' }}>
          <p>
            GitHub access token needed to read open PRs &amp; issues on:{' '}
            <strong>
              {tokenRequiredRepos.map((r) => `${r.repo_owner}/${r.repo_name}`).join(', ')}
            </strong>.
          </p>
          <button
            type='button'
            className='button primary small-button'
            onClick={onRequestRepoAccess}
          >
            {hasIssuePermission ? 'Re-authorize GitHub repo access' : 'Authorize GitHub repo access'}
          </button>
        </div>
      )}
      {tab === 'issues'
        ? issues.length > 0
          ? (
            <div className='activity-list'>
              {issues.map((issue) => (
                <div
                  className='slot-pr-item'
                  key={`${issue.repo_owner}/${issue.repo_name}#issue-${issue.issue_number}`}
                >
                  <div>
                    {!preview && issue.html_url
                      ? (
                        <External href={issue.html_url}>
                          #{issue.issue_number} {issue.title}
                        </External>
                      )
                      : <strong>#{issue.issue_number} {issue.title}</strong>}
                    <p>
                      {issue.repo_owner}/{issue.repo_name} · opened by @{issue.user_login || 'mentor'}
                      {issue.labels.length > 0 ? ` · ${issue.labels.join(', ')}` : ''}
                    </p>
                  </div>
                  <span className='status status-approved'>
                    {issue.repo_kind === 'mentor_personal' ? 'Personal issue' : 'Slot issue'}
                  </span>
                </div>
              ))}
            </div>
          )
          : (
            <Empty title='No open GitHub issues found.'>
              <p>Open issues from your mentored and personal repositories will appear here.</p>
            </Empty>
          )
        : filteredPrs.length > 0
        ? (
          <div className='activity-list'>
            {filteredPrs.map((pr) => {
              const key = `${pr.repo_owner}/${pr.repo_name}#${pr.pr_number}`;
              const bookKey = pr.slot_id ? `${pr.slot_id}:${pr.pr_number}` : key;
              const conflict = pr.duplicate_slot_conflict;
              const blockedDuplicate = conflict?.kind === 'already_booked' ||
                conflict?.kind === 'duplicate_open';
              return (
                <div className='slot-pr-item' key={key}>
                  <div>
                    {!preview && pr.html_url
                      ? <External href={pr.html_url}>#{pr.pr_number} {pr.title}</External>
                      : <strong>#{pr.pr_number} {pr.title}</strong>}
                    <p>
                      {pr.repo_owner}/{pr.repo_name}
                      {pr.slot_number ? ` · Slot #${pr.slot_number}` : ''} · by @{pr.user_login || 'contributor'} ·{' '}
                      {pr.repo_kind === 'mentor_personal'
                        ? 'Personal repo'
                        : pr.is_slot_allocation
                        ? 'slot-allocation PR'
                        : 'Open PR'}
                    </p>
                    <SlotConflictBadge conflict={conflict} />
                  </div>
                  {pr.repo_kind === 'open_slot' && pr.is_slot_allocation && pr.slot_id
                    ? (
                      <button
                        className='button primary small-button'
                        disabled={slotBusyKey === bookKey || blockedDuplicate}
                        onClick={() => void onBookSlotPr(pr.slot_id!, pr.pr_number, pr.user_login)}
                      >
                        <Check size={15} />
                        {slotBusyKey === bookKey
                          ? 'Booking…'
                          : conflict?.kind === 'already_booked'
                          ? 'Already booked slot'
                          : conflict?.kind === 'duplicate_open'
                          ? 'Duplicate slot PR'
                          : 'Accept, Merge & Book Slot'}
                      </button>
                    )
                    : (
                      <span className='status status-pending'>
                        {pr.repo_kind === 'mentor_personal' ? 'Personal repo PR' : 'Open PR'}
                      </span>
                    )}
                </div>
              );
            })}
          </div>
        )
        : (
          <Empty title='No matching open pull requests.'>
            <p>New pull requests opened in your mentored or personal repositories will appear here.</p>
          </Empty>
        )}
    </section>
  );
}

function MentorMergedPrsPanel({
  prs,
  preview,
  onScorePr,
}: {
  prs: MentorMergedPr[];
  preview: boolean;
  onScorePr: (pullRequestId: string, score: number, feedback: string) => Promise<void>;
}) {
  const [tab, setTab] = useState<'unscored' | 'scored' | 'all'>('unscored');
  const unscoredCount = prs.filter((p) => typeof p.quality_score !== 'number').length;
  const scoredCount = prs.length - unscoredCount;
  const filtered = prs.filter((p) =>
    tab === 'unscored'
      ? typeof p.quality_score !== 'number'
      : tab === 'scored'
      ? typeof p.quality_score === 'number'
      : true
  );
  return (
    <section className='panel' style={{ marginBottom: '1.5rem' }}>
      <div className='panel-title'>
        <div>
          <h2>Merged PRs to score ({unscoredCount} pending)</h2>
          <p className='sync-note'>
            Rate each merged pull request (0–10) to combine code quality with contribution rankings.
          </p>
        </div>
        <div className='view-toggle' role='group' aria-label='Filter merged pull requests'>
          <button
            type='button'
            className={tab === 'unscored' ? 'active' : ''}
            onClick={() => setTab('unscored')}
          >
            Needs score ({unscoredCount})
          </button>
          <button
            type='button'
            className={tab === 'scored' ? 'active' : ''}
            onClick={() => setTab('scored')}
          >
            Scored ({scoredCount})
          </button>
          <button
            type='button'
            className={tab === 'all' ? 'active' : ''}
            onClick={() => setTab('all')}
          >
            All ({prs.length})
          </button>
        </div>
      </div>
      {filtered.length > 0
        ? (
          <div className='activity-list'>
            {filtered.map((pr) => (
              <div className='slot-pr-item slot-pr-item-scored' key={pr.id}>
                <div className='activity-item-body'>
                  <div className='activity-item-head'>
                    {!preview && pr.html_url
                      ? <External href={pr.html_url}>#{pr.pr_number} {pr.title}</External>
                      : <strong>#{pr.pr_number} {pr.title}</strong>}
                    <QualityScoreBadge score={pr.quality_score} />
                  </div>
                  <p>
                    <Link to={`/projects/${pr.project_id}`}>{pr.project_title}</Link> ({pr.repo_owner}/
                    {pr.repo_name}) · by{' '}
                    <Link to={`/contributors/${pr.author_login}`}>@{pr.author_login}</Link> ·{' '}
                    {formatDate(pr.merged_at)}
                  </p>
                  {pr.quality_feedback && (
                    <p className='feedback-note'>Saved note: {pr.quality_feedback}</p>
                  )}
                  <PrScoreForm
                    pullRequestId={pr.id}
                    initialScore={pr.quality_score}
                    initialFeedback={pr.quality_feedback || ''}
                    onSave={onScorePr}
                  />
                </div>
              </div>
            ))}
          </div>
        )
        : (
          <Empty
            title={tab === 'unscored'
              ? 'All merged PRs have been scored.'
              : 'No merged pull requests yet.'}
          >
            <p>
              Merged pull requests in your domain and personal repositories appear here for quality
              evaluation.
            </p>
          </Empty>
        )}
    </section>
  );
}

export function Dashboard() {
  const {
    user,
    role,
    portalView,
    setPortalView,
    data: common,
    preview,
    notify,
    simulateMerge,
    bookSlotPr,
    scorePullRequest,
    syncSlots,
    hasIssuePermission,
    requestIssueAccess,
    loading: authLoading,
  } = useCamp();
  const location = useLocation();
  const navigate = useNavigate();
  const [formOpen, setFormOpen] = useState(false);
  const [mentorFormOpen, setMentorFormOpen] = useState(false);
  const [pendingIssueUrl, setPendingIssueUrl] = useState('');
  const [revising, setRevising] = useState<Project>();
  const [editing, setEditing] = useState<Project>();
  const [page, setPage] = useState(1);
  const [reviewDomain, setReviewDomain] = useState('all');
  const [reviewPage, setReviewPage] = useState(1);
  const [slotBusyKey, setSlotBusyKey] = useState('');
  const [mentorTab, setMentorTab] = useState<'overview' | 'setup'>('overview');
  const [setupRepoId, setSetupRepoId] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('open') === 'add-mentor-repo' && user && role !== 'participant') {
      setMentorFormOpen(true);
      navigate(location.pathname, { replace: true });
    }
  }, [location.search, location.pathname, navigate, role, user]);
  const read = useCampRead('get_my_dashboard', { p_page: page }, Boolean(user));
  const isMentorMode = role === 'mentor' && portalView === 'mentor';
  const mentorReviewRead = useCampRead(
    'list_review_proposals',
    { p_domain: reviewDomain === 'all' ? null : reviewDomain, p_page: reviewPage },
    Boolean(user) && isMentorMode,
  );
  const data = {
    ...common,
    projects: read.data?.projects || [],
    reviews: read.data?.reviews || [],
    contributions: read.data?.contributions || [],
  };
  if (authLoading) return <Loading />;
  if (!user) {
    return (
      <div className='container page'>
        <SignInPanel />
      </div>
    );
  }
  if (read.error) {
    return (
      <div className='container page'>
        <WorkspaceNav />
        <ReadError message={read.error} retry={read.reload} />
      </div>
    );
  }
  if (read.loading || !read.data) return <Loading />;
  const mine = data.projects.filter((p) => p.owner_id === user.id || p.github_owner_id === user.github_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const active = mine.find((p) => p.status !== 'rejected' && p.source_type !== 'mentor_personal');
  const summary = read.data.summary;
  const contributions = read.data.contributions;
  const openSlotPrs = read.data.open_slot_prs || [];
  const openContributions = read.data.open_contributions || [];
  const mentorAssignments = read.data.mentor_assignments || [];
  const mentoredProjects = read.data.mentored_projects || [];
  const mentorMergedPrs = read.data.mentor_merged_prs || [];
  const resourceProgress = read.data.resource_progress || [];
  const basicResource = resourceProgress.find((r) => r.plan_id === 'basic');
  const shareProgressUrl = `${window.location.origin}/contributors/${user.username}#resources`;
  const heatmapSeries = buildHeatmapSeries({ role, portalView, dashboard: read.data });

  const renderToggleBar = () =>
    role === 'mentor'
      ? (
        <div className='portal-toggle-bar'>
          <div>
            <strong>
              {portalView === 'mentor' ? 'Mentor workspace' : 'Contributor view'}
            </strong>
            <p className='sync-note'>
              {portalView === 'mentor'
                ? 'Focused on your mentored repositories, personal repos, open PRs, and review queue.'
                : 'Showing your contributor hub, starter quests, and personal PR trail.'}
            </p>
          </div>
          <div className='view-toggle' role='group' aria-label='Switch mentor portal view'>
            <button
              type='button'
              className={portalView === 'mentor' ? 'active' : ''}
              aria-pressed={portalView === 'mentor'}
              onClick={() => setPortalView('mentor')}
            >
              Mentor view
            </button>
            <button
              type='button'
              className={portalView === 'contributor' ? 'active' : ''}
              aria-pressed={portalView === 'contributor'}
              onClick={() => setPortalView('contributor')}
            >
              Contributor view
            </button>
          </div>
        </div>
      )
      : null;

  const handleMentorFormDone = (result?: AddMentorProjectResult) => {
    setMentorFormOpen(false);
    read.reload();
    if (result?.created_issue) {
      setPendingIssueUrl('');
      notify(
        `Mentor repository published and GitHub issue #${result.created_issue.number} created.`,
      );
    } else if (result?.issue_prefill_url) {
      setPendingIssueUrl(result.issue_prefill_url);
      notify('Mentor repository published. Use the banner link to open the GitHub issue.');
    } else {
      setPendingIssueUrl('');
      notify('Mentor repository published to your section.');
    }
  };

  const renderPendingIssueBanner = () =>
    pendingIssueUrl
      ? (
        <div className='notice' style={{ marginBottom: '1rem' }}>
          Repository saved.{' '}
          <External href={pendingIssueUrl}>
            Open pre-filled GitHub issue on your repository
          </External>
        </div>
      )
      : null;

  if (isMentorMode) {
    const personalMentorRepos = [
      ...mine.filter((p) => p.source_type === 'mentor_personal'),
      ...mentoredProjects.filter(
        (p) => p.source_type === 'mentor_personal' && p.owner_id === user.id &&
          !mine.some((m) => m.id === p.id),
      ),
    ];
    const domainProjects = mentoredProjects.filter((p) => p.source_type !== 'mentor_personal');
    const reviewDomains = mentorReviewRead.data?.domains ||
      common.domains.filter((d) => mentorAssignments.some((m) => m.domain_id === d.id));
    const reviewQueue = (mentorReviewRead.data?.projects || []).filter((p) =>
      p.status === 'pending' &&
      reviewDomains.some((d) => d.id === p.domain_id) &&
      (reviewDomain === 'all' || p.domain_id === reviewDomain)
    );
    const reviewSlots = mentorReviewRead.data?.slots || [];
    const fallbackSlotOpenPrs: MentorRepoOpenPr[] = reviewSlots.flatMap((slot) =>
      (slot.open_prs || []).map((pr) => ({
        repo_kind: slot.status === 'booked' ? 'booked_slot' : 'open_slot',
        slot_id: slot.id,
        slot_number: slot.slot_number,
        project_id: slot.booked_project_id || undefined,
        project_title: slot.repo_name,
        domain_id: slot.domain_id,
        repo_owner: slot.repo_owner,
        repo_name: slot.repo_name,
        repo_url: slot.repo_url,
        pr_number: pr.number,
        title: pr.title,
        html_url: pr.html_url,
        created_at: pr.created_at,
        updated_at: pr.updated_at,
        user_login: pr.user_login,
        user_avatar: pr.user_avatar,
        is_slot_allocation: pr.is_slot_allocation,
        duplicate_slot_conflict: pr.duplicate_slot_conflict ?? null,
      }))
    );
    const dashboardMentorOpenPrs = read.data.mentor_open_prs || [];
    const mergedOpenPrs: MentorRepoOpenPr[] = [...dashboardMentorOpenPrs];
    for (const extra of mentorReviewRead.data?.repo_open_prs || fallbackSlotOpenPrs) {
      if (
        !mergedOpenPrs.some(
          (p) =>
            p.repo_owner.toLowerCase() === extra.repo_owner.toLowerCase() &&
            p.repo_name.toLowerCase() === extra.repo_name.toLowerCase() &&
            p.pr_number === extra.pr_number,
        )
      ) {
        mergedOpenPrs.push(extra);
      }
    }

    const dashboardMentorOpenIssues = read.data.mentor_open_issues || [];
    const mergedOpenIssues: MentorRepoOpenIssue[] = [...dashboardMentorOpenIssues];
    for (const extra of mentorReviewRead.data?.repo_open_issues || []) {
      if (
        !mergedOpenIssues.some(
          (i) =>
            i.repo_owner.toLowerCase() === extra.repo_owner.toLowerCase() &&
            i.repo_name.toLowerCase() === extra.repo_name.toLowerCase() &&
            i.issue_number === extra.issue_number,
        )
      ) {
        mergedOpenIssues.push(extra);
      }
    }
    const tokenRequiredRepos: MentorTokenRequiredRepo[] = [
      ...(read.data.mentor_token_required_repos || []),
    ];
    for (const extra of mentorReviewRead.data?.mentor_token_required_repos || []) {
      if (
        !tokenRequiredRepos.some(
          (r) =>
            r.repo_owner.toLowerCase() === extra.repo_owner.toLowerCase() &&
            r.repo_name.toLowerCase() === extra.repo_name.toLowerCase(),
        )
      ) {
        tokenRequiredRepos.push(extra);
      }
    }

    const handleBookFromPortal = async (slotId: string, prNumber: number, userLogin: string) => {
      const busyKey = `${slotId}:${prNumber}`;
      setSlotBusyKey(busyKey);
      try {
        await bookSlotPr(slotId, prNumber);
        read.reload();
        mentorReviewRead.reload();
        notify(`Slot booked for @${userLogin}.`);
      } catch (caught) {
        notify(caught instanceof Error ? caught.message : 'Could not book slot.');
      } finally {
        setSlotBusyKey('');
      }
    };

    return (
      <div className='container page'>
        <WorkspaceNav />
        {renderToggleBar()}
        {renderPendingIssueBanner()}
        <PageHeading
          eyebrow={`Mentor camp · ${user.username}`}
          title='Mentor workspace & repositories.'
          description='Manage the repositories you mentor, your linked personal repos, open pull requests, and proposal reviews.'
        >
          <button
            className='button primary'
            onClick={() => setMentorFormOpen(true)}
          >
            <Plus size={18} />Add mentor repository
          </button>
          <button
            className='button secondary'
            disabled={slotBusyKey === 'sync'}
            onClick={async () => {
              setSlotBusyKey('sync');
              try {
                const syncRes = await syncSlots(
                  reviewDomain === 'all' ? undefined : (reviewDomain as DomainId),
                );
                read.reload();
                mentorReviewRead.reload();
                notify(syncSlotsFeedback(syncRes));
              } catch (caught) {
                notify(caught instanceof Error ? caught.message : 'Sync failed.');
              } finally {
                setSlotBusyKey('');
              }
            }}
          >
            <RefreshCw size={16} />
            {slotBusyKey === 'sync' ? 'Syncing…' : 'Sync GitHub slots'}
          </button>
        </PageHeading>

        <div className='mentor-subtabs-bar'>
          <div className='view-toggle' role='tablist' aria-label='Mentor workspace tabs'>
            <button
              type='button'
              role='tab'
              className={mentorTab === 'overview' ? 'active' : ''}
              aria-selected={mentorTab === 'overview'}
              onClick={() => setMentorTab('overview')}
            >
              Repositories & PRs
            </button>
            <button
              type='button'
              role='tab'
              className={mentorTab === 'setup' ? 'active' : ''}
              aria-selected={mentorTab === 'setup'}
              onClick={() => setMentorTab('setup')}
            >
              Setup repo
            </button>
          </div>
          <span className='sync-note'>
            {mentorTab === 'setup'
              ? 'Configure dynamic per-repo PR labeling on your personal GitHub repository.'
              : 'Track your domain slots, linked personal repos, open PRs, and reviews.'}
          </span>
        </div>

        {mentorTab === 'setup'
          ? (
            <MentorRepoSetupPanel
              personalRepos={personalMentorRepos}
              selectedRepoId={setupRepoId}
              onSelectRepoId={setSetupRepoId}
              onOpenLinkRepo={() => setMentorFormOpen(true)}
              preview={preview}
            />
          )
          : (
            <>
              {mentorAssignments.some((m) => m.domain_id === 'cp-dsa') && (
                <div className='panel cp-arena-callout-banner'>
                  <div>
                    <h2>CP &amp; DSA Coding Arena — Problems &amp; Marking</h2>
                    <p>
                      Publish weekly coding challenges and evaluate participant solutions across
                      Time Complexity (0–10), Space Complexity (0–10), and Overall Structure (0–10).
                    </p>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    <Link to='/cp-dsa?tab=mentor' className='button primary small-button'>
                      Open CP &amp; DSA Studio
                    </Link>
                    <Link to='/cp-dsa?tab=evaluator' className='button secondary small-button'>
                      Open Evaluator Queue
                    </Link>
                  </div>
                </div>
              )}
              <MentorAccessPanel assignments={mentorAssignments} preview={preview} />
              <ContributionHeatmap series={heatmapSeries} />

        <div className='mentor-repos-grid'>
          <section className='panel'>
            <div className='panel-title'>
              <h2>Repositories you mentor</h2>
              <FolderGit2 size={20} />
            </div>
            {mentorAssignments.length === 0 && domainProjects.length === 0
              ? (
                <Empty title='No mentored repositories assigned yet.'>
                  <p>Ask an administrator to assign you to a camp domain team.</p>
                </Empty>
              )
              : (
                <div className='mentor-repo-list'>
                  {mentorAssignments.map((assignment) => (
                    <div key={assignment.domain_id} className='mentor-repo-card'>
                      <div className='owned-project-heading'>
                        <span className={`domain-label ${assignment.domain_id}`}>
                          <DomainIcon id={assignment.domain_id} size={16} />
                          {assignment.domain_name}
                        </span>
                        <span className='sync-note'>
                          {assignment.slots.length} slot {assignment.slots.length === 1 ? 'repo' : 'repos'}
                        </span>
                      </div>
                      {assignment.slots.length === 0
                        ? <p className='sync-note'>No slot repositories provisioned in this domain yet.</p>
                        : assignment.slots.map((slot) => (
                          <div className='slot-pr-item' key={slot.id || slot.repo_name}>
                            <div>
                              <strong>{slot.repo_name}</strong>
                              <p>
                                Slot #{slot.slot_number} ·{' '}
                                {slot.status === 'booked'
                                  ? `Maintainer: @${slot.booked_by_login || 'assigned'}${
                                    slot.booked_project_title ? ` (${slot.booked_project_title})` : ''
                                  }`
                                  : 'Open for slot-allocation PRs'}
                              </p>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                              <span
                                className={`status ${
                                  slot.status === 'booked' ? 'status-approved' : 'status-pending'
                                }`}
                              >
                                {slot.status === 'booked' ? 'Booked' : 'Open slot'}
                              </span>
                              {!preview && (
                                <External href={slot.repo_url}>GitHub</External>
                              )}
                              {slot.booked_project_id && (
                                <Link
                                  to={`/projects/${slot.booked_project_id}`}
                                  className='button secondary small-button'
                                >
                                  View
                                </Link>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
                  {domainProjects.map((project) => (
                    <div key={project.id} className='mentor-repo-card'>
                      <div className='owned-project-heading'>
                        <h3>{project.title}</h3>
                        <span className='status status-approved'>Domain project</span>
                      </div>
                      <span className='repo-reference'>{project.repo_owner}/{project.repo_name}</span>
                      <ProjectRepoStats project={project} />
                      <div className='owned-actions'>
                        <Link to={`/projects/${project.id}`} className='button secondary small-button'>
                          View project
                        </Link>
                        {!preview && <External href={project.repo_url}>GitHub</External>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
          </section>

          <section className='panel'>
            <div className='panel-title'>
              <h2>Your personal mentor repos</h2>
              <Pickaxe size={20} />
            </div>
            {personalMentorRepos.length > 0
              ? (
                <div className='mentor-repo-list'>
                  {personalMentorRepos.map((project) => (
                    <div key={project.id} className='mentor-repo-card'>
                      <div className='owned-project-heading'>
                        <h3>{project.title}</h3>
                        <Status value={project.status} />
                      </div>
                      <p>{project.description}</p>
                      <ProjectRepoStats project={project} />
                      <span className='repo-reference'>{project.repo_owner}/{project.repo_name}</span>
                      <div className='owned-actions'>
                        <Link to={`/projects/${project.id}`} className='button secondary small-button'>
                          View project
                        </Link>
                        <button
                          type='button'
                          className='button secondary small-button'
                          onClick={() => {
                            setSetupRepoId(project.id);
                            setMentorTab('setup');
                          }}
                        >
                          Setup repo
                        </button>
                        <button className='text-link' onClick={() => setEditing(project)}>
                          Edit details
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
              : (
                <Empty title='No personal mentor repository linked yet.'>
                  <p>
                    Use <strong>Add mentor repository</strong> above to link your own GitHub
                    repository directly to your assigned domain without copying code.
                  </p>
                </Empty>
              )}
          </section>
        </div>

        <MentorOpenPrsPanel
          prs={mergedOpenPrs}
          issues={mergedOpenIssues}
          tokenRequiredRepos={tokenRequiredRepos}
          hasIssuePermission={hasIssuePermission}
          onRequestRepoAccess={() => void requestIssueAccess('')}
          preview={preview}
          slotBusyKey={slotBusyKey}
          onBookSlotPr={handleBookFromPortal}
        />

        <MentorMergedPrsPanel
          prs={mentorMergedPrs}
          preview={preview}
          onScorePr={async (pullRequestId, score, feedback) => {
            try {
              await scorePullRequest(pullRequestId, score, feedback);
              notify(`Saved quality score (${score}/10).`);
              read.reload();
            } catch (caught) {
              notify(caught instanceof Error ? caught.message : 'Could not save score.');
            }
          }}
        />

        <section className='panel'>
          <div className='review-heading'>
            <h2>
              Mentor review queue ({mentorReviewRead.data?.total ?? reviewQueue.length})
            </h2>
            <select
              aria-label='Filter review queue by domain'
              value={reviewDomain}
              onChange={(e) => {
                setReviewDomain(e.target.value);
                setReviewPage(1);
              }}
            >
              <option value='all'>All assigned domains</option>
              {reviewDomains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          {mentorReviewRead.error
            ? <ReadError message={mentorReviewRead.error} retry={mentorReviewRead.reload} />
            : reviewQueue.length > 0
            ? (
              <div className='review-list'>
                {reviewQueue.map((p) => (
                  <ReviewCard
                    key={p.id}
                    project={p}
                    domain={reviewDomains.find((d) => d.id === p.domain_id) || common.domains[0]}
                  />
                ))}
              </div>
            )
            : (
              <Empty title='All caught up. Nice building.'>
                <p>New proposals in your assigned domains will appear here.</p>
              </Empty>
            )}
          {mentorReviewRead.data && (
            <Pagination page={reviewPage} total={mentorReviewRead.data.total} onPage={setReviewPage} />
          )}
        </section>
            </>
          )}

        {mentorFormOpen && (
          <Modal
            title='Link your personal GitHub repository'
            onClose={() => setMentorFormOpen(false)}
          >
            <ProposalForm
              mentorPersonal
              onCancel={() => setMentorFormOpen(false)}
              onDone={handleMentorFormDone}
            />
          </Modal>
        )}
        {editing && (
          <Modal title='Update your project' onClose={() => setEditing(undefined)}>
            <EditProject project={editing} onDone={() => setEditing(undefined)} />
          </Modal>
        )}
      </div>
    );
  }

  return (
    <div className='container page'>
      <WorkspaceNav />
      {renderToggleBar()}
      {renderPendingIssueBanner()}
      <PageHeading
        eyebrow={`Welcome to your camp, ${user.username}`}
        title='Let’s build something good.'
        description='Your projects, your contribution trail, and a few milestones along the way.'
      >
        {role !== 'participant' && (
          <button
            className='button secondary'
            onClick={() => setMentorFormOpen(true)}
          >
            <Plus size={18} />Add mentor repository
          </button>
        )}
        {!active && data.settings.registration_open && (
          <button
            className='button primary'
            onClick={() => {
              setRevising(undefined);
              setFormOpen(true);
            }}
          >
            <Plus size={18} />Register a project
          </button>
        )}
      </PageHeading>
      {preview && (
        <div className='preview-workspace'>
          <div>
            <Pickaxe size={20} />
            <span>
              <strong>A sandbox for your next adventure.</strong>{' '}
              Changes stay in this browser. Switch roles in the preview bar to review a proposal.
            </span>
          </div>
          <button
            className='button secondary small-button'
            onClick={() => {
              try {
                simulateMerge();
              } catch (caught) {
                notify((caught as Error).message);
              }
            }}
          >
            <GitPullRequest size={15} />Simulate a merged PR
          </button>
        </div>
      )}
      {!data.settings.registration_open && (
        <div className='notice'>
          New project registrations are closed. You can still browse projects and contribute on
          GitHub.
        </div>
      )}
      <MentorAccessPanel assignments={mentorAssignments} preview={preview} />
      <div className='community-stats'>
        <div>
          <GitPullRequest />
          <strong>{summary?.merged_prs ?? 0}</strong>
          <span>merged pull requests</span>
        </div>
        <div>
          <Blocks />
          <strong>{summary?.projects_count ?? 0}</strong>
          <span>projects contributed to</span>
        </div>
        <div>
          <Award />
          <strong>{badgesFor(summary).filter((b) => b.earned).length}</strong>
          <span>milestones unlocked</span>
        </div>
      </div>
      <ContributionHeatmap series={heatmapSeries} />
      <div className='dashboard-grid'>
        <section className='panel owned-projects'>
          <div className='panel-title'>
            <h2>Your patch of the world</h2>
            <Pickaxe size={20} />
          </div>
          {mine.length
            ? mine.map((project) => (
              <div key={project.id} className='owned-project'>
                <div className='owned-project-heading'>
                  <h3>{project.title}</h3>
                  <Status value={project.status} />
                </div>
                <p>{project.description}</p>
                <ProjectRepoStats project={project} />
                <span className='repo-reference'>{project.repo_owner}/{project.repo_name}</span>
                <div className='owned-actions'>
                  {project.status === 'approved' && (
                    <>
                      <Link
                        to={`/projects/${project.id}`}
                        className='button secondary small-button'
                      >
                        View project
                      </Link>
                      <button className='text-link' onClick={() => setEditing(project)}>
                        Edit project details
                      </button>
                    </>
                  )}
                  {['changes_requested', 'rejected'].includes(project.status) &&
                    (!active || active.id === project.id) && (
                    <button
                      className='button primary small-button'
                      disabled={!data.settings.registration_open}
                      onClick={() => {
                        setRevising(project);
                        setFormOpen(true);
                      }}
                    >
                      Revise and resubmit
                    </button>
                  )}
                  {project.status === 'pending' && (
                    <span className='sync-note'>
                      <Clock size={15} />A domain mentor will review your proposal.
                    </span>
                  )}
                </div>
                {data.reviews.filter((r) => r.project_id === project.id).sort((a, b) =>
                  b.created_at.localeCompare(a.created_at)
                ).map((review) => (
                  <div className='review-feedback' key={review.id}>
                    <strong>Mentor feedback · {formatDate(review.created_at)}</strong>
                    <p>
                      {review.feedback ||
                        'Your project is approved. You’re ready to welcome contributors.'}
                    </p>
                  </div>
                ))}
              </div>
            ))
            : (
              <Empty title='Your idea belongs here.'>
                <p>Propose a project or explore a community project to contribute to.</p>
                {data.settings.registration_open && (
                  <button
                    className='button primary'
                    onClick={() => setFormOpen(true)}
                  >
                    Register a project
                  </button>
                )}
                <Link className='text-link' to='/projects'>Explore community projects</Link>
              </Empty>
            )}
        </section>
        <aside className='panel dashboard-badges'>
          <h2>Your inventory</h2>
          {badgesFor(summary).map((b) => (
            <div className={`inventory-item ${b.earned ? 'earned' : ''}`} key={b.name}>
              <span>
                <PixelItem name={b.icon} size={32} />
              </span>
              <div>
                <strong>{b.name}</strong>
                <p>{b.description}</p>
              </div>
              {b.earned && <Check size={17} />}
            </div>
          ))}
          <Link className='text-link' to='/guide'>Add some Starter Quests to your journey</Link>
        </aside>
      </div>
      {(openSlotPrs.length > 0 || openContributions.length > 0) && (
        <section className='panel'>
          <div className='panel-title'>
            <h2>In-progress on GitHub</h2>
            <GitPullRequest size={20} />
          </div>
          <div className='activity-list'>
            {(() => {
              const domainSlotCounts = new Map<string, number>();
              for (const pr of openSlotPrs) {
                if (!pr.is_slot_allocation) continue;
                domainSlotCounts.set(pr.domain_id, (domainSlotCounts.get(pr.domain_id) || 0) + 1);
              }
              return openSlotPrs.map((pr) => {
                const duplicateInDomain = pr.is_slot_allocation &&
                  (domainSlotCounts.get(pr.domain_id) || 0) > 1;
                return (
                  <div className='activity-item' key={`slot-pr-${pr.slot_id}-${pr.pr_number}`}>
                    <Clock size={18} />
                    <div>
                      {pr.html_url
                        ? <External href={pr.html_url}>{pr.title}</External>
                        : <strong>{pr.title}</strong>}
                      <p>
                        {pr.repo_name} · #{pr.pr_number} ·{' '}
                        {pr.is_slot_allocation ? 'Slot allocation proposal' : 'Open PR'}
                      </p>
                      {duplicateInDomain && (
                        <p className='slot-conflict-flag'>
                          Only one open slot-allocation PR per domain is allowed — close duplicates
                          so your earliest application stays active.
                        </p>
                      )}
                    </div>
                    <span className='status status-pending'>Awaiting mentor merge</span>
                  </div>
                );
              });
            })()}
            {openContributions.map((pr) => (
              <div className='activity-item' key={`open-pr-${pr.project_id}-${pr.pr_number}`}>
                <GitPullRequest size={18} />
                <div>
                  {pr.html_url
                    ? <External href={pr.html_url}>{pr.title}</External>
                    : <strong>{pr.title}</strong>}
                  <p>
                    <Link to={`/projects/${pr.project_id}`}>{pr.project_title}</Link> · #{pr.pr_number}
                  </p>
                </div>
                <span className='status status-pending'>Open PR</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <section className='panel'>
        <div className='panel-title'>
          <h2>Your contribution trail</h2>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            {!preview && (
              <button
                className='button secondary small-button'
                onClick={read.reload}
                disabled={read.refreshing}
              >
                <RefreshCw size={14} />Refresh GitHub progress
              </button>
            )}
            <Link to={`/contributors/${user.username}`} className='text-link'>Public profile</Link>
          </div>
        </div>
        {contributions.length
          ? (
            <div className='activity-list'>
              {contributions.map((c) => (
                <div className='activity-item' key={c.id}>
                  <GitPullRequest size={20} />
                  <div>
                    {!preview && c.html_url
                      ? <External href={c.html_url}>{c.title}</External>
                      : <strong>{c.title}</strong>}
                    <p>
                      <Link to={`/projects/${c.project_id}`}>
                        {c.project_title}
                      </Link>{' '}
                      · {formatDate(c.merged_at)}
                    </p>
                    {c.quality_feedback && (
                      <p className='feedback-note'>Mentor note: {c.quality_feedback}</p>
                    )}
                  </div>
                  <QualityScoreBadge score={c.quality_score} compact />
                </div>
              ))}
            </div>
          )
          : (
            <Empty title='Every builder starts somewhere.'>
              <p>Your verified merged pull requests will appear here after a successful sync.</p>
              <Link to='/projects' className='button secondary'>Find your first contribution</Link>
            </Empty>
          )}
      </section>
      <Pagination page={page} total={read.data.total} onPage={setPage} />
      <section className='panel' style={{ marginTop: '1.5rem' }}>
        <div className='panel-title'>
          <div>
            <h2>Microsoft Learn resources &amp; certificate prerequisite</h2>
            <p className='sync-note'>
              Sign in with GitHub on Microsoft Learn and complete the mandatory Basic plan for your
              certificate.
            </p>
          </div>
          <div className='resource-header-actions'>
            <Link to='/resources' className='button secondary small-button'>
              <BookOpen size={15} /> Open resources tracker
            </Link>
            <button
              type='button'
              className='button primary small-button'
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareProgressUrl);
                  notify('Shareable Microsoft Learn progress link copied.');
                } catch {
                  notify(`Shareable progress URL: ${shareProgressUrl}`);
                }
              }}
            >
              <Share2 size={15} /> Share progress
            </button>
          </div>
        </div>
        <div className='resource-summary-list'>
          {MICROSOFT_LEARN_PLANS.map((plan) => {
            const entry = resourceProgress.find((r) => r.plan_id === plan.id);
            const badge = resourceStatusLabel(entry);
            return (
              <div className='activity-item' key={plan.id}>
                <BookOpen size={18} />
                <div className='activity-item-body'>
                  <div className='activity-item-head'>
                    <strong>
                      {plan.title} {plan.mandatory ? '(Mandatory for Certificate)' : ''}
                    </strong>
                    <Status value={badge.tone} text={badge.label} />
                  </div>
                  <p>
                    <External href={plan.url}>Open plan on Microsoft Learn</External>
                    {entry?.transcript_url?.startsWith('https://drive.google.com/') && (
                      <>
                        {' · '}
                        <External href={entry.transcript_url}>Your Drive screenshot proof</External>
                      </>
                    )}
                    {entry?.transcript_url?.startsWith('https://learn.microsoft.com/') && (
                      <>
                        {' · '}
                        <External href={entry.transcript_url}>Your shared transcript</External>
                      </>
                    )}
                  </p>
                  {entry?.review_note && !entry.verified && (
                    <p className='resource-review-note' role='alert'>
                      <strong>Organizer note:</strong> {entry.review_note}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          {!basicResource?.verified && (
            <p className='fine-print'>
              Certificate status: Complete the Basic Foundation Plan on Microsoft Learn (signed in
              with GitHub) and save your status on <Link to='/resources'>Resources</Link>.
            </p>
          )}
        </div>
      </section>
      {formOpen && (
        <Modal
          title={revising ? 'Give your proposal another pass' : 'Plant the seed for a project'}
          onClose={() => setFormOpen(false)}
        >
          <ProposalForm
            project={revising}
            onCancel={() => setFormOpen(false)}
            onDone={() => {
              setFormOpen(false);
              notify('Project submitted. A domain mentor can now review it.');
            }}
          />
        </Modal>
      )}
      {mentorFormOpen && (
        <Modal
          title='Link your personal GitHub repository'
          onClose={() => setMentorFormOpen(false)}
        >
          <ProposalForm
            mentorPersonal
            onCancel={() => setMentorFormOpen(false)}
            onDone={handleMentorFormDone}
          />
        </Modal>
      )}
      {editing && (
        <Modal title='Update your project' onClose={() => setEditing(undefined)}>
          <EditProject project={editing} onDone={() => setEditing(undefined)} />
        </Modal>
      )}
    </div>
  );
}
function ReviewCard({ project, domain }: { project: Project; domain: Domain }) {
  const { data, review, notify, preview, user } = useCamp();
  const [feedback, setFeedback] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const decide = async (decision: ReviewDecision) => {
    setError('');
    setBusy(true);
    try {
      await review(project.id, decision, feedback);
      notify(
        decision === 'approved'
          ? 'Project approved. Its slot is reserved and it is now public.'
          : 'Review saved. The owner can read your feedback.',
      );
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className='panel review-card'>
      <div className='owned-project-heading'>
        <span className={`domain-label ${domain.id}`}>
          <DomainIcon id={domain.id} size={16} />
          {domain.name}
        </span>
        <span className='sync-note'>{formatDate(project.created_at)}</span>
      </div>
      <h2>{project.title}</h2>
      <div className='owner-line'>
        <Avatar username={project.repo_owner} size='small' />
        {project.repo_owner}/{project.repo_name}
        {!preview && <External href={project.repo_url}>Inspect repository</External>}
      </div>
      <p>{project.description}</p>
      <h4>Contribution opportunities</h4>
      <p>{project.help_needed}</p>
      <ProjectRepoStats project={project} />
      <div className='tags'>{project.tech_stack.map((tag) => <span key={tag}>{tag}</span>)}</div>
      <label>
        Feedback for the project owner<textarea
          maxLength={3000}
          rows={3}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder='Share what looks good and what needs a little work. Required when requesting changes or rejecting.'
        />
      </label>
      <FormError message={error} />
      {user?.id === project.owner_id && (
        <div className='notice'>
          Your own proposal needs a review from another assigned mentor or administrator.
        </div>
      )}
      <div className='review-actions'>
        <span>{domain.approved_projects ?? 0} / {domain.capacity} approved projects</span>
        <button
          className='button danger small-button'
          disabled={busy || user?.id === project.owner_id}
          onClick={() => void decide('rejected')}
        >
          <X size={15} />Reject
        </button>
        <button
          className='button secondary small-button'
          disabled={busy || user?.id === project.owner_id}
          onClick={() => void decide('changes_requested')}
        >
          Request changes
        </button>
        <button
          className='button primary small-button'
          disabled={busy || user?.id === project.owner_id}
          onClick={() => void decide('approved')}
        >
          <Check size={16} />
          {busy ? 'Saving…' : 'Approve project'}
        </button>
      </div>
    </article>
  );
}
export function Review() {
  const { user, role, data: common, loading: authLoading, bookSlotPr, syncSlots, notify, preview } =
    useCamp();
  const [domain, setDomain] = useState('all');
  const [page, setPage] = useState(1);
  const [slotBusyKey, setSlotBusyKey] = useState('');
  const read = useCampRead('list_review_proposals', {
    p_domain: domain === 'all' ? null : domain,
    p_page: page,
  }, Boolean(user) && role !== 'participant');
  const data = {
    ...common,
    projects: read.data?.projects || [],
    domains: read.data?.domains || common.domains,
    slots: read.data?.slots || [],
  };
  if (authLoading) return <Loading />;
  if (!user) {
    return (
      <div className='container page'>
        <SignInPanel />
      </div>
    );
  }
  if (role === 'participant') {
    return (
      <div className='container page'>
        <WorkspaceNav />
        <Empty title='This space is for assigned mentors.'>
          <p>Your camp administrator can assign domain review access.</p>
          <Link to='/dashboard' className='button secondary'>Return to your hub</Link>
        </Empty>
      </div>
    );
  }
  if (read.error) {
    return (
      <div className='container page'>
        <WorkspaceNav />
        <ReadError message={read.error} retry={read.reload} />
      </div>
    );
  }
  if (read.loading || !read.data) return <Loading />;
  const assigned = data.domains.filter((d) =>
    role === 'admin' || data.mentors.some((m) => m.user_id === user.id && m.domain_id === d.id)
  );
  const openSlots = data.slots.filter((s) =>
    s.status === 'open' && assigned.some((d) => d.id === s.domain_id) &&
    (domain === 'all' || s.domain_id === domain)
  );
  const queue = data.projects.filter((p) =>
    p.status === 'pending' && assigned.some((d) => d.id === p.domain_id) &&
    (domain === 'all' || p.domain_id === domain)
  );
  return (
    <div className='container page'>
      <WorkspaceNav />
      <PageHeading
        eyebrow='Help good ideas find their footing'
        title='A little guidance goes a long way.'
        description='Review slot-allocation PRs and proposals in your assigned domains. Merging the first slot-allocation PR books the slot and grants Maintainer access.'
      >
        <button
          className='button secondary'
          disabled={slotBusyKey === 'sync'}
          onClick={async () => {
            setSlotBusyKey('sync');
            try {
              const syncRes = await syncSlots(domain === 'all' ? undefined : (domain as DomainId));
              read.reload();
              notify(syncSlotsFeedback(syncRes));
            } catch (caught) {
              notify(caught instanceof Error ? caught.message : 'Sync failed.');
            } finally {
              setSlotBusyKey('');
            }
          }}
        >
          <RefreshCw size={16} />
          {slotBusyKey === 'sync' ? 'Syncing…' : 'Sync GitHub slots'}
        </button>
      </PageHeading>
      {data.mentors.some((m) => m.user_id === user.id) && (
        <div className='notice'>
          Assigned GitHub mentor team(s):{' '}
          {data.mentors
            .filter((m) => m.user_id === user.id)
            .map((m) =>
              `@${m.github_team_slug || teamSlugForDomain(m.domain_id)} (${m.github_access_state || 'not_synced'})`
            )
            .join(' · ')}
          {data.mentors.some(
            (m) => m.user_id === user.id && m.github_access_state === 'pending',
          ) && !preview && (
            <>
              {' — '}
              <External href='https://github.com/orgs/open-source-code-camp/invitation'>
                Accept your pending GitHub invite
              </External>
            </>
          )}
        </div>
      )}
      <div className='domain-capacities'>
        {assigned.map((d) => (
          <div className={`panel capacity-overview ${d.id}`} key={d.id}>
            <DomainIcon id={d.id} />
            <span>{d.name}</span>
            <strong>{d.approved_projects ?? 0} / {d.capacity}</strong>
            <progress
              value={d.approved_projects ?? 0}
              max={d.capacity || 1}
              aria-label={`${d.name} used capacity`}
            />
          </div>
        ))}
      </div>
      {openSlots.length > 0 && (
        <section className='panel' style={{ marginBottom: '1.5rem' }}>
          <div className='panel-title'>
            <h2>Open slot repositories ({openSlots.length})</h2>
            <GitPullRequest size={20} />
          </div>
          <p className='form-intro'>
            Fork PRs checking <code>[x] slot-allocation</code> (or titled{' '}
            <code>[slot-allocation]</code>) appear below automatically. Accepting a proposal merges
            it on GitHub, makes the author Maintainer, and closes competing{' '}
            <code>slot-allocation</code> PRs.
          </p>
          <div className='review-list'>
            {openSlots.map((slot) => (
              <article className='owned-project' key={slot.id}>
                <div className='owned-project-heading'>
                  <h3>{slot.repo_name} (Slot #{slot.slot_number})</h3>
                  {!preview && <External href={slot.repo_url}>View on GitHub</External>}
                </div>
                {(slot.open_prs || []).length === 0
                  ? <p className='sync-note'>No open PRs on this slot repository yet.</p>
                  : (slot.open_prs || []).map((pr) => {
                    const key = `${slot.id}:${pr.number}`;
                    const conflict = pr.duplicate_slot_conflict;
                    const blockedDuplicate = conflict?.kind === 'already_booked' ||
                      conflict?.kind === 'duplicate_open';
                    return (
                      <div className='slot-pr-item' key={key}>
                        <div>
                          {!preview && pr.html_url
                            ? <External href={pr.html_url}>#{pr.number} {pr.title}</External>
                            : <strong>#{pr.number} {pr.title}</strong>}
                          <p>
                            by @{pr.user_login} ·{' '}
                            {pr.is_slot_allocation ? 'slot-allocation PR' : 'regular PR'}
                          </p>
                          <SlotConflictBadge conflict={conflict} />
                        </div>
                        {pr.is_slot_allocation && (
                          <button
                            className='button primary small-button'
                            disabled={slotBusyKey === key || blockedDuplicate}
                            onClick={async () => {
                              setSlotBusyKey(key);
                              try {
                                await bookSlotPr(slot.id, pr.number);
                                read.reload();
                                notify(`Slot #${slot.slot_number} booked for @${pr.user_login}.`);
                              } catch (caught) {
                                notify(
                                  caught instanceof Error ? caught.message : 'Could not book slot.',
                                );
                              } finally {
                                setSlotBusyKey('');
                              }
                            }}
                          >
                            <Check size={15} />
                            {slotBusyKey === key
                              ? 'Booking…'
                              : conflict?.kind === 'already_booked'
                              ? 'Already booked slot'
                              : conflict?.kind === 'duplicate_open'
                              ? 'Duplicate slot PR'
                              : 'Accept, Merge & Book Slot'}
                          </button>
                        )}
                      </div>
                    );
                  })}
              </article>
            ))}
          </div>
        </section>
      )}
      <div className='review-heading'>
        <h2>
          {read.data.total} {read.data.total === 1 ? 'proposal' : 'proposals'} awaiting review
        </h2>
        <select
          aria-label='Filter review queue by domain'
          value={domain}
          onChange={(e) => {
            setDomain(e.target.value);
            setPage(1);
          }}
        >
          <option value='all'>All assigned domains</option>
          {assigned.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      {queue.length
        ? (
          <div className='review-list'>
            {queue.map((p) => (
              <ReviewCard
                key={p.id}
                project={p}
                domain={assigned.find((d) => d.id === p.domain_id)!}
              />
            ))}
          </div>
        )
        : (
          <Empty title='All caught up. Nice building.'>
            <p>New proposals in your assigned domains will appear here.</p>
          </Empty>
        )}
      <Pagination page={page} total={read.data.total} onPage={setPage} />
    </div>
  );
}
function CapacityForm({ id, approved = 0 }: { id: DomainId; approved?: number }) {
  const { data, setCapacity, notify } = useCamp();
  const d = data.domains.find((domain) => domain.id === id)!;
  const [value, setValue] = useState(d.capacity),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <form
      className='capacity-form'
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await setCapacity(id, value);
          notify(`${d.name} capacity updated.`);
        } catch (caught) {
          setError((caught as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        <span>
          <DomainIcon id={id} size={17} />
          {d.name}
        </span>
        <small>{approved} approved projects</small>
      </label>
      <input
        aria-label={`${d.name} capacity`}
        type='number'
        min={approved}
        max={1000}
        required
        value={value}
        onChange={(e) => setValue(Number(e.target.value))}
      />
      <button className='button secondary small-button' disabled={busy}>
        <Save size={16} />Save
      </button>
      <FormError message={error} />
    </form>
  );
}
function AdminAnnouncementsPanel({
  announcements,
  busy,
  onSave,
  onDelete,
}: {
  announcements: Announcement[];
  busy: boolean;
  onSave: (input: AnnouncementInput) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('update');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [pinned, setPinned] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setCategory('update');
    setLinkUrl('');
    setLinkLabel('');
    setPinned(false);
    setIsActive(true);
    setFormError('');
  };

  const startEdit = (item: Announcement) => {
    setEditingId(item.id);
    setTitle(item.title);
    setBody(item.body);
    setCategory(item.category);
    setLinkUrl(item.link_url || '');
    setLinkLabel(item.link_label || '');
    setPinned(Boolean(item.pinned));
    setIsActive(Boolean(item.is_active));
    setFormError('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    try {
      await onSave({
        ...(editingId ? { id: editingId } : {}),
        title,
        body,
        category,
        link_url: linkUrl,
        link_label: linkLabel,
        pinned,
        is_active: isActive,
      });
      resetForm();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Could not save announcement.');
    }
  };

  const toggleField = async (item: Announcement, patch: Partial<AnnouncementInput>) => {
    setFormError('');
    try {
      await onSave({
        id: item.id,
        title: item.title,
        body: item.body,
        category: item.category,
        link_url: item.link_url,
        link_label: item.link_label,
        pinned: item.pinned,
        is_active: item.is_active,
        ...patch,
      });
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Could not update announcement.');
    }
  };

  return (
    <section className='panel' id='admin-announcements' style={{ marginTop: '1.5rem' }}>
      <div className='panel-title'>
        <h2>Program announcements</h2>
        <Megaphone size={20} />
      </div>
      <p className='form-intro'>
        Publish updates shown on the Spawn Point homepage throughout the camp (kickoffs, weekly
        challenge prompts, and deadline reminders).
      </p>
      <div className='admin-announcements-layout'>
        <form className='stack-form admin-announcement-form' onSubmit={(e) => void handleSubmit(e)}>
          <div className='admin-announcement-row-fields'>
            <label>
              Announcement title
              <input
                required
                minLength={3}
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder='Round 1 problem statement is live'
              />
            </label>
            <label>
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}
              >
                {(Object.keys(ANNOUNCEMENT_CATEGORY_LABELS) as AnnouncementCategory[]).map((key) => (
                  <option key={key} value={key}>
                    {ANNOUNCEMENT_CATEGORY_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Announcement message
            <textarea
              required
              rows={3}
              minLength={10}
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder='Share instructions, timelines, or action links for participants.'
            />
          </label>
          <div className='admin-announcement-row-fields'>
            <label>
              Optional action link URL
              <input
                type='url'
                maxLength={500}
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder='https://...'
              />
            </label>
            <label>
              Optional link button label
              <input
                maxLength={60}
                value={linkLabel}
                onChange={(e) => setLinkLabel(e.target.value)}
                placeholder='View details'
              />
            </label>
          </div>
          <div className='admin-announcement-checks'>
            <label className='checkbox-label'>
              <input
                type='checkbox'
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              Pin announcement to top
            </label>
            <label className='checkbox-label'>
              <input
                type='checkbox'
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Show on Spawn point
            </label>
          </div>
          <FormError message={formError} />
          <div className='admin-announcement-submit'>
            <button className='button primary' disabled={busy} type='submit'>
              <Plus size={16} />
              {busy
                ? 'Saving…'
                : editingId
                ? 'Save announcement changes'
                : 'Publish announcement'}
            </button>
            {editingId && (
              <button type='button' className='button secondary' onClick={resetForm} disabled={busy}>
                Cancel edit
              </button>
            )}
          </div>
        </form>
        <div className='admin-announcement-list'>
          {announcements.length > 0
            ? announcements.map((item) => {
              const safeHref = item.link_url && safeExternalUrl(item.link_url) ? item.link_url : '';
              return (
                <div
                  key={item.id}
                  className={`admin-announcement-item${item.is_active ? '' : ' is-hidden'}`}
                >
                  <div className='admin-announcement-meta'>
                    <span className={`announcement-category cat-${item.category}`}>
                      {ANNOUNCEMENT_CATEGORY_LABELS[item.category] || 'Update'}
                    </span>
                    {item.pinned && (
                      <span className='announcement-pinned-pill'>
                        <Pin size={12} /> Pinned
                      </span>
                    )}
                    <span className={`status ${item.is_active ? 'status-approved' : 'status-pending'}`}>
                      {item.is_active ? 'Visible' : 'Hidden'}
                    </span>
                    <small>
                      {formatDate(item.created_at)}
                      {item.author_username ? ` · @${item.author_username}` : ''}
                    </small>
                  </div>
                  <strong>{item.title}</strong>
                  <p>{item.body}</p>
                  {safeHref && (
                    <p className='fine-print'>
                      Link: <External href={safeHref}>{item.link_label || safeHref}</External>
                    </p>
                  )}
                  <div className='admin-announcement-actions'>
                    <button
                      type='button'
                      className='button secondary small-button'
                      disabled={busy}
                      onClick={() => void toggleField(item, { pinned: !item.pinned })}
                    >
                      <Pin size={14} /> {item.pinned ? 'Unpin' : 'Pin'}
                    </button>
                    <button
                      type='button'
                      className='button secondary small-button'
                      disabled={busy}
                      onClick={() => void toggleField(item, { is_active: !item.is_active })}
                    >
                      {item.is_active ? 'Hide from home' : 'Show on home'}
                    </button>
                    <button
                      type='button'
                      className='button secondary small-button'
                      disabled={busy}
                      onClick={() => startEdit(item)}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                    <button
                      type='button'
                      className='button secondary small-button danger-button'
                      disabled={busy}
                      aria-label={`Delete announcement ${item.title}`}
                      onClick={() => {
                        if (editingId === item.id) resetForm();
                        void onDelete(item.id).catch((caught) =>
                          setFormError(
                            caught instanceof Error
                              ? caught.message
                              : 'Could not delete announcement.',
                          )
                        );
                      }}
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                </div>
              );
            })
            : <p className='fine-print'>No announcements created yet. Publish one using the form.</p>}
        </div>
      </div>
    </section>
  );
}
export function Admin() {
  const {
    user,
    role,
    data: common,
    loading: authLoading,
    updateSettings,
    assignMentor,
    syncMentorAccess,
    verifyResourceProgress,
    provisionSlots,
    saveAnnouncement,
    deleteAnnouncement,
    notify,
  } = useCamp();
  const [start, setStart] = useState(''),
    [end, setEnd] = useState<string | null>(null),
    [registration, setRegistration] = useState<boolean | null>(null),
    [settingsError, setSettingsError] = useState(''),
    [busy, setBusy] = useState(false);
  const [mentor, setMentor] = useState(''),
    [domain, setDomain] = useState<DomainId>('web-dev'),
    [mentorError, setMentorError] = useState('');
  const [slotDomain, setSlotDomain] = useState<DomainId>('web-dev'),
    [slotCount, setSlotCount] = useState(3),
    [slotError, setSlotError] = useState('');
  const [profileQuery, setProfileQuery] = useState(''),
    [profileSearch, setProfileSearch] = useState(''),
    [auditPage, setAuditPage] = useState(1);
  const read = useCampRead('get_admin_overview', {
    p_profile_query: profileSearch,
    p_page: auditPage,
  }, Boolean(user) && role === 'admin');
  const data = { ...common, ...(read.data || {}) };
  if (authLoading) return <Loading />;
  if (!user) {
    return (
      <div className='container page'>
        <SignInPanel />
      </div>
    );
  }
  if (role !== 'admin') {
    return (
      <div className='container page'>
        <WorkspaceNav />
        <Empty title='Camp administrators only.'>
          <Link to='/dashboard' className='button secondary'>Return to your hub</Link>
        </Empty>
      </div>
    );
  }
  if (read.error) {
    return (
      <div className='container page'>
        <WorkspaceNav />
        <ReadError message={read.error} retry={read.reload} />
      </div>
    );
  }
  if (!read.data) return <Loading />;
  const startValue = start ||
    (data.settings.starts_at ? new Date(data.settings.starts_at).toISOString().slice(0, 16) : '');
  const endValue = end ??
    (data.settings.ends_at ? new Date(data.settings.ends_at).toISOString().slice(0, 16) : '');
  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsError('');
    const starts_at = new Date(`${startValue}Z`).toISOString();
    const ends_at = endValue ? new Date(`${endValue}Z`).toISOString() : null;
    if (ends_at && ends_at <= starts_at) {
      setSettingsError('The end of camp must be later than the start.');
      return;
    }
    setBusy(true);
    try {
      await updateSettings({
        starts_at,
        ends_at,
        registration_open: registration ?? data.settings.registration_open,
      });
      notify('Camp settings saved.');
    } catch (caught) {
      setSettingsError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className='container page'>
      <WorkspaceNav />
      <PageHeading
        eyebrow='Keep the camp running smoothly'
        title='The world settings.'
        description='Manage registration, domain capacities, and mentor assignments. Administrative changes are recorded in the audit log.'
      >
        <Link to='/cp-dsa?tab=mentor' className='button secondary small-button'>
          CP &amp; DSA Studio
        </Link>
      </PageHeading>
      <div className='admin-grid'>
        <section className='panel'>
          <div className='panel-title'>
            <h2>Project capacities</h2>
            <Blocks size={20} />
          </div>
          {data.domains.map((d) => (
            <CapacityForm key={`${d.id}-${d.capacity}`} id={d.id} approved={d.approved_projects} />
          ))}
        </section>
        <section className='panel'>
          <div className='panel-title'>
            <h2>Camp period & registration</h2>
            <Clock size={20} />
          </div>
          <form className='stack-form' onSubmit={(e) => void saveSettings(e)}>
            <label>
              Camp starts (UTC)<input
                required
                type='datetime-local'
                value={startValue}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              Camp ends (UTC, optional)<input
                type='datetime-local'
                value={endValue}
                onChange={(e) => setEnd(e.target.value)}
              />
              <small>Only merges in this period and after project approval count.</small>
            </label>
            <label className='checkbox-label'>
              <input
                type='checkbox'
                checked={registration ?? data.settings.registration_open}
                onChange={(e) => setRegistration(e.target.checked)}
              />Accept new project submissions
            </label>
            <FormError message={settingsError} />
            <button className='button primary' disabled={busy}>
              <Save size={16} />
              {busy ? 'Saving…' : 'Save camp settings'}
            </button>
          </form>
        </section>
        <section className='panel'>
          <div className='panel-title'>
            <h2>Domain mentors</h2>
            <Users size={20} />
          </div>
          <form
            className='stack-form'
            onSubmit={async (e) => {
              e.preventDefault();
              setMentorError('');
              setBusy(true);
              try {
                const res = await assignMentor(mentor, domain);
                const gh = (res as { github_access?: { state?: string; team_slug?: string; repos_synced?: number; error?: string } } | void)?.github_access;
                read.reload();
                if (gh?.state === 'pending') {
                  notify(`Mentor assigned and invited to @${gh.team_slug} (${gh.repos_synced ?? 0} repo(s) write access).`);
                } else if (gh?.state === 'active') {
                  notify(`Mentor assigned with active write access in @${gh.team_slug} (${gh.repos_synced ?? 0} repo(s)).`);
                } else if (gh?.error) {
                  notify(`Mentor saved in camp, but GitHub sync needs attention: ${gh.error}`);
                } else {
                  notify('Mentor assignment saved.');
                }
              } catch (caught) {
                setMentorError((caught as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Find a registered builder<input
                type='search'
                aria-label='Search registered builders'
                value={profileQuery}
                onChange={(e) => setProfileQuery(e.target.value)}
                placeholder='GitHub username'
              />
            </label>
            <button
              type='button'
              className='button secondary small-button'
              onClick={() => {
                setProfileSearch(profileQuery);
                setMentor('');
              }}
            >
              Search builders
            </button>
            <p className='fine-print'>
              Showing {data.profiles.length} of {read.data.total_profiles} matching accounts.
            </p>
            <label>
              Registered builder<select
                required
                value={mentor}
                onChange={(e) => setMentor(e.target.value)}
              >
                <option value=''>Select a builder</option>
                {data.profiles.map((p) => <option key={p.id} value={p.id}>@{p.username}</option>)}
              </select>
            </label>
            <label>
              Domain<select value={domain} onChange={(e) => setDomain(e.target.value as DomainId)}>
                {data.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <FormError message={mentorError} />
            <button className='button secondary' disabled={busy}>
              <Plus size={16} />Assign mentor
            </button>
          </form>
          <div className='assignment-list'>
            {data.mentors.map((m) => (
              <div key={`${m.user_id}-${m.domain_id}`}>
                <span>
                  <strong>
                    @{(data.mentor_profiles || data.profiles).find((p) => p.id === m.user_id)
                      ?.username ||
                      'Registered mentor'}
                  </strong>
                  <small>
                    {data.domains.find((d) => d.id === m.domain_id)?.name} ·{' '}
                    <code>@{m.github_team_slug || teamSlugForDomain(m.domain_id)}</code> ·{' '}
                    {m.github_access_state || 'not_synced'} ({m.github_access_repos ?? 0} repo(s))
                    {m.github_access_error ? ` — ${m.github_access_error}` : ''}
                  </small>
                </span>
                <button
                  className='icon-button'
                  disabled={busy}
                  aria-label={`Remove mentor from ${m.domain_id}`}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await assignMentor(m.user_id, m.domain_id, true);
                      read.reload();
                      notify('Mentor assignment and GitHub access removed.');
                    } catch (caught) {
                      notify((caught as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <X size={17} />
                </button>
              </div>
            ))}
          </div>
          {data.mentors.length > 0 && (
            <button
              type='button'
              className='button secondary small-button'
              style={{ marginTop: '0.75rem' }}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await syncMentorAccess();
                  read.reload();
                  notify('Synced GitHub team & write access for all assigned mentors.');
                } catch (caught) {
                  notify((caught as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <RefreshCw size={14} />Sync GitHub team access
            </button>
          )}
        </section>
        <section className='panel'>
          <div className='panel-title'>
            <h2>Org slot repositories</h2>
            <Blocks size={20} />
          </div>
          <p className='form-intro'>
            Provision <code>&lt;domain&gt;-slot-1..N</code> repositories in the camp GitHub
            organization with the <code>slot-allocation</code> label.
          </p>
          <form
            className='stack-form'
            onSubmit={async (e) => {
              e.preventDefault();
              setSlotError('');
              setBusy(true);
              try {
                await provisionSlots(slotDomain, slotCount);
                read.reload();
                notify(`Provisioned ${slotCount} slot(s) for ${slotDomain}.`);
              } catch (caught) {
                setSlotError((caught as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Domain<select
                value={slotDomain}
                onChange={(e) => setSlotDomain(e.target.value as DomainId)}
              >
                {data.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label>
              Number of slots<input
                type='number'
                min={1}
                max={50}
                required
                value={slotCount}
                onChange={(e) => setSlotCount(Number(e.target.value))}
              />
            </label>
            <FormError message={slotError} />
            <button className='button secondary' disabled={busy}>
              <Plus size={16} />
              {busy ? 'Provisioning…' : 'Provision org slots'}
            </button>
          </form>
          <div className='assignment-list'>
            {(data.slots || []).map((slot) => (
              <div key={slot.id}>
                <span>
                  <strong>{slot.repo_name}</strong>
                  <small>
                    {slot.status === 'booked'
                      ? `Booked by @${slot.booked_by_login} (PR #${slot.booked_pr_number})`
                      : 'Open for slot-allocation PRs'}
                  </small>
                </span>
                <span className={`status status-${slot.status === 'booked' ? 'approved' : 'pending'}`}>
                  {slot.status}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className='panel'>
          <div className='panel-title'>
            <h2>GitHub synchronization</h2>
            <GitPullRequest size={20} />
          </div>
          <p className='form-intro'>
            Checks run every 30 minutes. Organizers can also run the Sync contributions workflow
            manually in the camp’s GitHub Actions.
          </p>
          <div className='sync-project-list'>
            {data.projects.filter((p) => p.status === 'approved').map((p) => (
              <div key={p.id}>
                <strong>{p.title}</strong>
                <ProjectRepoStats project={p} />
                <span>
                  {p.last_sync_error
                    ? <span className='error-text'>{p.last_sync_error}</span>
                    : p.last_synced_at
                    ? new Date(p.last_synced_at).toLocaleString()
                    : 'Awaiting first sync'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className='panel'>
        <div className='panel-title'>
          <h2>Recent synchronization runs</h2>
          <button className='text-link' onClick={read.reload}>Refresh monitoring</button>
        </div>
        {read.data.sync_runs.length
          ? (
            <div className='activity-list'>
              {read.data.sync_runs.map((run) => (
                <div className='activity-item' key={run.id}>
                  <span
                    className={`status ${
                      run.status === 'success'
                        ? 'status-approved'
                        : run.status === 'running'
                        ? 'status-pending'
                        : 'status-rejected'
                    }`}
                  >
                    {run.status}
                  </span>
                  <div>
                    <strong>{new Date(run.started_at).toLocaleString()}</strong>
                    <p>
                      {run.projects_checked} projects checked · {run.failed_projects} need retry
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )
          : (
            <p>
              No sync runs yet. Run the Sync contributions workflow after configuring its secrets.
            </p>
          )}
      </section>
      <AdminAnnouncementsPanel
        announcements={read.data.announcements || []}
        busy={busy}
        onSave={async (input) => {
          setBusy(true);
          try {
            await saveAnnouncement(input);
            read.reload();
            notify(input.id ? 'Announcement updated.' : 'Announcement published to Spawn Point.');
          } finally {
            setBusy(false);
          }
        }}
        onDelete={async (id) => {
          setBusy(true);
          try {
            await deleteAnnouncement(id);
            read.reload();
            notify('Announcement deleted.');
          } finally {
            setBusy(false);
          }
        }}
      />
      <section className='panel' style={{ marginTop: '1.5rem' }}>
        <div className='panel-title'>
          <h2>Microsoft Learn &amp; certificate verification</h2>
          <Award size={20} />
        </div>
        <p className='form-intro'>
          Review participants’ Google Drive screenshots (profile popup email + completion badge)
          or Microsoft Learn transcripts before verifying certificate eligibility.
        </p>
        {(read.data.resource_submissions || []).length > 0
          ? (
            <div className='activity-list'>
              {(read.data.resource_submissions || []).map((item) => (
                <AdminResourceSubmissionRow
                  key={`${item.user_id}-${item.plan_id}`}
                  item={item}
                  selfId={user.id}
                  busy={busy}
                  onReview={async (verified, note) => {
                    setBusy(true);
                    const planTitle =
                      MICROSOFT_LEARN_PLANS.find((p) => p.id === item.plan_id)?.title || item.plan_id;
                    try {
                      await verifyResourceProgress(item.user_id, item.plan_id, verified, note);
                      notify(
                        verified
                          ? `Verified ${planTitle} for @${item.username}.`
                          : note
                          ? `Requested proof update from @${item.username}.`
                          : `Verification removed for @${item.username}.`,
                      );
                      read.reload();
                    } catch (caught) {
                      notify(
                        caught instanceof Error ? caught.message : 'Verification failed.',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              ))}
            </div>
          )
          : <p>No participants have submitted Microsoft Learn progress yet.</p>}
      </section>
      <section className='panel'>
        <h2>Administrative activity</h2>
        {read.data.audit_logs.length
          ? (
            <div className='activity-list'>
              {read.data.audit_logs.map((record) => (
                <div className='activity-item' key={record.id}>
                  <ShieldCheck size={18} />
                  <div>
                    <strong>{record.action.replaceAll('.', ' ').replaceAll('_', ' ')}</strong>
                    <p>
                      {record.actor_username || 'Camp organizer'} ·{' '}
                      {new Date(record.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )
          : <p>No administrative actions recorded yet.</p>}
        <Pagination page={auditPage} total={read.data.total_audit_logs} onPage={setAuditPage} />
      </section>
    </div>
  );
}
