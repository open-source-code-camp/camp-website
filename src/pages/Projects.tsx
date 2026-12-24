import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Filter,
  GitCommitHorizontal,
  Github,
  GitPullRequest,
  Globe,
  LayoutGrid,
  List,
  Search,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import {
  Avatar,
  DomainIcon,
  Empty,
  External,
  Loading,
  PageHeading,
  Pagination,
  ProjectCard,
  ProjectRepoStats,
  ProjectThumbnail,
  PrScoreForm,
  QualityScoreBadge,
  ReadError,
  Status,
} from '../components/UI';
import { formatDate, resolveDisplayProject, safeExternalUrl } from '../lib/rules';
import { useCampRead } from '../lib/use-camp-read';
import { useDebouncedSearch } from '../lib/use-debounced-search';

export function Projects() {
  const { data, preview } = useCamp();
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState(false);
  const domain = params.get('domain') || 'all',
    search = params.get('q') || '',
    tech = params.get('tech') || '';
  const page = Math.min(100000, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
  const read = useCampRead('list_projects', {
    p_domain: domain === 'all' ? null : domain,
    p_search: search,
    p_technology: tech || null,
    p_page: page,
  });
  const home = useCampRead('get_home_summary');
  const openSlots = (home.data?.slots || []).filter((slot) =>
    slot.status === 'open' && (domain === 'all' || slot.domain_id === domain)
  );
  const results = read.data?.items || [];
  const allTechnologies = read.data?.technologies ||
    [...new Set(results.flatMap((p) => p.tech_stack))];
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (key !== 'page') next.delete('page');
    if (value && value !== 'all') next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const [searchInput, setSearchInput] = useDebouncedSearch(
    search,
    preview,
    (value) => set('q', value),
  );
  return (
    <div className='container page'>
      <PageHeading
        eyebrow='The project world'
        title='Find something worth building.'
        description='Explore the projects, meet their maintainers, and find a place for your next contribution.'
      >
        <Link to='/dashboard' className='button primary'>Register a project</Link>
      </PageHeading>
      {preview && (
        <div className='notice'>
          You’re exploring sample projects. Register your own in the local preview to try the full
          submission and review journey.
        </div>
      )}
      <div className='directory-toolbar'>
        <div className='search-field'>
          <Search size={18} />
          <input
            aria-label='Search projects'
            placeholder='Search projects, technologies, or contribution needs…'
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <label className='tech-filter'>
          <Filter size={16} />
          <select
            aria-label='Filter by technology'
            value={tech}
            onChange={(e) => set('tech', e.target.value)}
          >
            <option value=''>All technologies</option>
            {allTechnologies.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      <div className='directory-subbar'>
        <div className='filter-tabs' role='group' aria-label='Filter by domain'>
          <button className={domain === 'all' ? 'active' : ''} onClick={() => set('domain', 'all')}>
            All projects <span>{read.data?.all_projects ?? '—'}</span>
          </button>
          {data.domains.map((d) => (
            <button
              key={d.id}
              className={domain === d.id ? 'active' : ''}
              onClick={() => set('domain', d.id)}
            >
              <DomainIcon id={d.id} size={15} />
              {d.name}
            </button>
          ))}
        </div>
        <div className='view-toggle'>
          <button
            className={!list ? 'active' : ''}
            onClick={() => setList(false)}
            aria-label='Grid view'
            aria-pressed={!list}
          >
            <LayoutGrid size={17} />
          </button>
          <button
            className={list ? 'active' : ''}
            onClick={() => setList(true)}
            aria-label='List view'
            aria-pressed={list}
          >
            <List size={17} />
          </button>
        </div>
      </div>
      <p className='result-count'>
        {read.data?.total ?? '—'} projects to explore
      </p>
      {domain === 'cp-dsa' && (
        <div className='panel cp-arena-callout-banner'>
          <div>
            <h2>CP &amp; DSA runs in the Coding Arena</h2>
            <p>
              No GitHub forks or pull requests needed for CP &amp; DSA weekly challenges — submit code
              in-app for automated hidden-test Correctness (10) + Time (10) + Space (10) + Structure
              (10) evaluation.
            </p>
          </div>
          <Link to='/cp-dsa' className='button primary small-button'>
            Open CP &amp; DSA Arena
          </Link>
        </div>
      )}
      {openSlots.length > 0 && (
        <section className='panel open-slots-strip' aria-label='Open project slots'>
          <div className='panel-title'>
            <h2>Open maintainer slots</h2>
            <span className='sync-note'>
              Open a fork PR and check <code>[x] slot-allocation</code> in the PR description (or
              start title with <code>[slot-allocation]</code>). First merged PR becomes maintainer.{' '}
              <Link to='/guide#slot-allocation-pr' className='text-link'>
                How slot PRs &amp; labels work
              </Link>
            </span>
          </div>
          <div className='open-slots-grid'>
            {openSlots.map((slot) => (
              <div className='slot-chip' key={slot.id}>
                <strong>
                  {slot.repo_name} (Slot #{slot.slot_number})
                </strong>
                <span className='sync-note'>
                  {data.domains.find((d) => d.id === slot.domain_id)?.name}
                </span>
                {preview
                  ? <span className='sync-note'>Open on GitHub (preview)</span>
                  : (
                    <External href={slot.repo_url} className='text-link'>
                      Open proposal PR on GitHub
                    </External>
                  )}
              </div>
            ))}
          </div>
        </section>
      )}
      {read.error
        ? <ReadError message={read.error} retry={read.reload} />
        : read.loading
        ? <Loading />
        : results.length
        ? (
          <div className={list ? 'project-grid list-view' : 'project-grid'}>
            {results.map((p) => <ProjectCard key={p.id} project={p} />)}
          </div>
        )
        : (
          <Empty title='No projects in this corner yet.'>
            <p>Try another domain or a different search.</p>
            <button className='button secondary' onClick={() => setParams({})}>
              Clear filters
            </button>
          </Empty>
        )}
      <Pagination
        page={page}
        total={read.data?.total || 0}
        onPage={(value) => set('page', String(value))}
      />
    </div>
  );
}
export function ProjectDetails() {
  const { id } = useParams();
  const { data, preview, user, role, scorePullRequest, notify } = useCamp();
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [id]);
  const read = useCampRead('get_project_details', { p_project: id, p_page: page }, Boolean(id));
  const project = read.data?.project;
  if (read.error) {
    return (
      <div className='container page'>
        <ReadError message={read.error} retry={read.reload} />
      </div>
    );
  }
  if (read.loading) return <Loading />;
  if (!project) {
    return (
      <div className='container page'>
        <Empty title='This project isn’t here.'>
          <p>It may still be awaiting review or the link may have changed.</p>
          <Link to='/projects' className='button secondary'>Explore projects</Link>
        </Empty>
      </div>
    );
  }
  const domain = data.domains.find((d) => d.id === project.domain_id)!;
  const contributions = read.data?.contributions || [];
  const commits = read.data?.commits || [];
  const openIssues = read.data?.open_issues || [];
  const display = resolveDisplayProject(project);
  const canScoreProject = Boolean(
    user && (
      role === 'admin' ||
      data.mentors.some((m) => m.user_id === user.id && m.domain_id === project.domain_id) ||
      project.mentor_id === user.id ||
      (project.owner_id === user.id && project.source_type === 'mentor_personal')
    ),
  );
  const deployment = safeExternalUrl(project.deployment_url);
  const maintainer = project.owner_display_name || project.owner_username || project.repo_owner;
  const mentor = project.mentor_display_name || project.mentor_username;
  return (
    <div className='container page'>
      <Link to='/projects' className='breadcrumb'>Projects / {domain.name}</Link>
      <div className='project-detail-heading'>
        <div>
          <span className={`domain-label ${domain.id}`}>
            <DomainIcon id={domain.id} size={16} />
            {domain.biome}
            {project.source_type === 'mentor_personal'
              ? ' · Mentor repository'
              : project.slot_number
              ? ` · Slot #${project.slot_number}`
              : ''}
          </span>
          <h1>{display.title}</h1>
          <span className='repo-reference'>{project.repo_owner}/{project.repo_name}</span>
          <div className='owner-line'>
            <Avatar
              username={project.owner_username || project.repo_owner}
              avatarUrl={project.owner_avatar_url}
            />
            <span>
              Maintainer:{' '}
              <Link to={`/contributors/${project.owner_username || project.repo_owner}`}>
                {maintainer}
              </Link>
            </span>
            {mentor && (
              <>
                <span>·</span>
                <span>
                  Mentor:{' '}
                  <Link to={`/contributors/${project.mentor_username}`}>
                    {mentor}
                  </Link>
                </span>
              </>
            )}
            <span>·</span>
            <Status value={project.status} />
          </div>
        </div>
        <div className='detail-actions'>
          {preview
            ? (
              <span className='button secondary disabled' aria-disabled='true'>
                <Github size={18} /> Sample repository
              </span>
            )
            : (
              <External href={project.repo_url} className='button primary'>
                <Github size={18} /> View on GitHub
              </External>
            )}
          {deployment && (
            <External href={deployment} className='button secondary'>
              <Globe size={17} /> Live project
            </External>
          )}
        </div>
      </div>
      {preview && (
        <div className='notice'>
          This is an illustrative preview project. Its repository and activity are sample data.
        </div>
      )}
      <div className='detail-grid'>
        <div>
          <section className='panel detail-description'>
            <h2>What we’re building</h2>
            <p>{display.description}</p>
            <h3>Bring your curiosity. Here’s where you can help.</h3>
            <p>
              {project.help_needed ||
                'Explore the repository issues and contribution guide to find your starting point.'}
            </p>
            <div className='tags'>
              {project.tech_stack.map((tag) => <span key={tag}>{tag}</span>)}
            </div>
          </section>
          {(project.source_type === 'mentor_personal' || openIssues.length > 0) && (
            <section className='panel'>
              <div className='panel-title'>
                <h2>Open GitHub issues ({openIssues.length})</h2>
                <Link to='/challenges' className='text-link'>All Challenges →</Link>
              </div>
              {openIssues.length > 0
                ? (
                  <div className='activity-list'>
                    {openIssues.map((issue) => (
                      <div className='activity-item' key={`detail-issue-${issue.number}`}>
                        <span className='cp-problem-code'>#{issue.number}</span>
                        <div className='activity-item-body'>
                          <div className='activity-item-head'>
                            {!preview && issue.html_url
                              ? <External href={issue.html_url}>{issue.title}</External>
                              : <strong>{issue.title}</strong>}
                          </div>
                          {issue.body_preview && (
                            <p className='feedback-note'>{issue.body_preview}</p>
                          )}
                          {issue.labels.length > 0 && (
                            <div className='challenge-issue-labels' style={{ marginTop: '6px' }}>
                              {issue.labels.map((label) => (
                                <span className='challenge-label' key={label}>{label}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        {!preview && issue.html_url && (
                          <External href={issue.html_url} className='button secondary small-button'>
                            Solve
                          </External>
                        )}
                      </div>
                    ))}
                  </div>
                )
                : (
                  <Empty title='No open issues found right now.'>
                    <p>
                      Check the GitHub repository issues page directly or explore other{' '}
                      <Link to='/challenges' className='text-link'>Challenges</Link>.
                    </p>
                  </Empty>
                )}
            </section>
          )}
          <section className='panel'>
            <div className='panel-title'>
              <h2>Blocks added to this world</h2>
              <GitPullRequest size={20} />
            </div>
            {contributions.length
              ? (
                <div className='activity-list'>
                  {contributions.map((c) => {
                    const canScorePr = canScoreProject && user && c.github_user_id !== user.github_id;
                    return (
                      <div className='activity-item activity-item-scored' key={c.id}>
                        <GitPullRequest size={18} />
                        <div className='activity-item-body'>
                          <div className='activity-item-head'>
                            {!preview && c.html_url
                              ? <External href={c.html_url}>{c.title}</External>
                              : <strong>{c.title}</strong>}
                            <QualityScoreBadge score={c.quality_score} />
                          </div>
                          <p>
                            <Link to={`/contributors/${c.author_login}`}>@{c.author_login}</Link>{' '}
                            · #{c.pr_number} · {formatDate(c.merged_at)}
                          </p>
                          {c.quality_feedback && (
                            <p className='feedback-note'>Mentor note: {c.quality_feedback}</p>
                          )}
                          {canScorePr && (
                            <PrScoreForm
                              pullRequestId={c.id}
                              initialScore={c.quality_score}
                              initialFeedback={c.quality_feedback || ''}
                              onSave={async (pullRequestId, score, feedback) => {
                                try {
                                  await scorePullRequest(pullRequestId, score, feedback);
                                  notify(`Saved quality score (${score}/10).`);
                                  read.reload();
                                } catch (caught) {
                                  notify(caught instanceof Error ? caught.message : 'Could not save score.');
                                }
                              }}
                            />
                          )}
                        </div>
                        <CheckCircle2 size={15} />
                      </div>
                    );
                  })}
                </div>
              )
              : (
                <Empty title='The first contribution could be yours.'>
                  <p>Start with a small issue and open a pull request on GitHub.</p>
                </Empty>
              )}
            <Pagination page={page} total={read.data?.total || 0} onPage={setPage} />
          </section>
          <section className='panel'>
            <div className='panel-title'>
              <h2>Recent commits</h2>
              <GitCommitHorizontal size={20} />
            </div>
            {commits.length
              ? (
                <div className='activity-list'>
                  {commits.map((commit) => (
                    <div className='activity-item' key={commit.sha}>
                      <GitCommitHorizontal size={18} />
                      <div className='activity-item-body'>
                        <div className='activity-item-head'>
                          {!preview && commit.html_url
                            ? <External href={commit.html_url}>{commit.message}</External>
                            : <strong>{commit.message}</strong>}
                          <code className='commit-sha'>{commit.short_sha}</code>
                        </div>
                        <p>
                          {commit.author_login
                            ? <Link to={`/contributors/${commit.author_login}`}>@{commit.author_login}</Link>
                            : <span>{commit.author_name}</span>}
                          {commit.committed_at ? ` · ${formatDate(commit.committed_at)}` : ''}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )
              : (
                <Empty title='No recent commits fetched yet.'>
                  <p>Open this repository on GitHub to inspect the latest commit history.</p>
                </Empty>
              )}
          </section>
        </div>
        <aside>
          <div className={`detail-art ${domain.id}`}>
            <ProjectThumbnail project={project} />
          </div>
          <div className='panel project-stats'>
            <ProjectRepoStats project={project} />
            <div>
              <strong>{project.merged_prs ?? 0}</strong>
              <span>merged pull requests</span>
            </div>
            <div>
              <strong>{project.contributors_count ?? 0}</strong>
              <span>contributors</span>
            </div>
            <div>
              <strong>{project.approved_at ? formatDate(project.approved_at) : 'Pending'}</strong>
              <span>joined the camp</span>
            </div>
          </div>
          <div className='panel guide-callout'>
            <BookOpen size={24} />
            <h3>New to open source?</h3>
            <p>Your first contribution starts with a small, clear step.</p>
            <Link to='/guide' className='text-link'>Explore Starter Quests</Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
