import { PixelItem } from '../components/PixelItem';
import { type FormEvent, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  Award,
  Blocks,
  Check,
  CheckCircle2,
  Clock,
  GitPullRequest,
  LayoutDashboard,
  Pickaxe,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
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
  ReadError,
  SignInPanel,
  Status,
} from '../components/UI';
import { badgesFor, formatDate, safeExternalUrl } from '../lib/rules';
import { useCampRead } from '../lib/use-camp-read';
import type { Domain, DomainId, Project, ProposalInput, ReviewDecision } from '../types';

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
function ProposalForm(
  { project, mentorPersonal = false, onDone, onCancel }: {
    project?: Project;
    mentorPersonal?: boolean;
    onDone: () => void;
    onCancel: () => void;
  },
) {
  const { data, submit, addMentorProject, preview, user, role } = useCamp();
  const capacity = useCampRead('get_home_summary');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allowedDomains = mentorPersonal && role === 'mentor'
    ? data.domains.filter((d) =>
      data.mentors.some((m) => m.user_id === user?.id && m.domain_id === d.id)
    )
    : data.domains;
  const [input, setInput] = useState<ProposalInput>({
    id: project?.id,
    repo_url: project?.repo_url || '',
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
      if (mentorPersonal) await addMentorProject(input);
      else await submit(input);
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Submission failed. Please retry.');
    } finally {
      setBusy(false);
    }
  };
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
      <label>
        GitHub repository URL<input
          required
          type='url'
          maxLength={300}
          value={input.repo_url}
          onChange={(e) => change('repo_url', e.target.value)}
          placeholder={`https://github.com/${user?.username || 'you'}/your-project`}
        />
        <small>A public repository owned by your personal GitHub account.</small>
      </label>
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
      <label>
        Where can contributors help?<textarea
          required
          maxLength={1000}
          rows={2}
          value={input.help_needed}
          onChange={(e) => change('help_needed', e.target.value)}
          placeholder='Frontend features, testing, documentation…'
        />
      </label>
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
export function Dashboard() {
  const { user, role, data: common, preview, notify, simulateMerge, loading: authLoading } = useCamp();
  const [formOpen, setFormOpen] = useState(false);
  const [mentorFormOpen, setMentorFormOpen] = useState(false);
  const [revising, setRevising] = useState<Project>();
  const [editing, setEditing] = useState<Project>();
  const [page, setPage] = useState(1);
  const read = useCampRead('get_my_dashboard', { p_page: page }, Boolean(user));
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
  return (
    <div className='container page'>
      <WorkspaceNav />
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
      {(read.data.mentor_assignments || []).length > 0 && (
        <section className='panel' style={{ marginBottom: '1.5rem' }}>
          <div className='panel-title'>
            <h2>Your mentor team &amp; repository write access</h2>
            <Users size={20} />
          </div>
          <div className='activity-list'>
            {(read.data.mentor_assignments || []).map((assignment) => {
              const state = assignment.github_access_state || 'not_synced';
              return (
                <div className='activity-item' key={assignment.domain_id}>
                  <ShieldCheck size={18} />
                  <div>
                    <strong>
                      {assignment.domain_name} · Team{' '}
                      <code>@{assignment.github_team_slug || `${assignment.domain_id}-mentors`}</code>
                    </strong>
                    <p>
                      {state === 'pending'
                        ? 'GitHub invitation sent — accept your org/repo invite to activate write access.'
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
      )}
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
            {openSlotPrs.map((pr) => (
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
                </div>
                <span className='status status-pending'>Awaiting mentor merge</span>
              </div>
            ))}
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
                  </div>
                  <span className='status status-approved'>Merged</span>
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
            onDone={() => {
              setMentorFormOpen(false);
              notify('Mentor repository published to your section.');
            }}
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
              await syncSlots(domain === 'all' ? undefined : (domain as DomainId));
              read.reload();
              notify('Slot status synced with GitHub.');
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
              `@${m.github_team_slug || `${m.domain_id}-mentors`} (${m.github_access_state || 'not_synced'})`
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
            Accepting a <code>slot-allocation</code> PR merges it on GitHub, makes the author Maintainer,
            and closes only competing <code>slot-allocation</code> PRs.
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
                        </div>
                        {pr.is_slot_allocation && (
                          <button
                            className='button primary small-button'
                            disabled={slotBusyKey === key}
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
                            {slotBusyKey === key ? 'Booking…' : 'Accept, Merge & Book Slot'}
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
export function Admin() {
  const {
    user,
    role,
    data: common,
    loading: authLoading,
    updateSettings,
    assignMentor,
    syncMentorAccess,
    provisionSlots,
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
      />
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
                    <code>@{m.github_team_slug || `${m.domain_id}-mentors`}</code> ·{' '}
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
