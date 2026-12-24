import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  Globe,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import {
  Avatar,
  DomainIcon,
  Empty,
  External,
  Loading,
  PageHeading,
  ReadError,
} from '../components/UI';
import { formatDate, resolveDisplayProject, safeExternalUrl } from '../lib/rules';
import { useCampRead } from '../lib/use-camp-read';
import { useDebouncedSearch } from '../lib/use-debounced-search';
import type { DomainId } from '../types';

function issueLabelClass(label: string) {
  const lower = label.trim().toLowerCase();
  if (lower.includes('bug')) return 'challenge-label is-bug';
  if (lower.includes('good first')) return 'challenge-label is-starter';
  if (lower.includes('help wanted')) return 'challenge-label is-help';
  if (lower.includes('hacksagon') || lower.includes('challenge')) return 'challenge-label is-challenge';
  return 'challenge-label';
}

export function Challenges() {
  const { data, preview, user, role } = useCamp();
  const [params, setParams] = useSearchParams();
  const rawDomain = params.get('domain') || 'all';
  const domain: DomainId | 'all' = ['web-dev', 'cp-dsa', 'ai-ml'].includes(rawDomain)
    ? (rawDomain as DomainId)
    : 'all';
  const [searchQuery, setSearchQuery] = useState(() => params.get('q') || '');

  const setDomain = (nextDomain: string) => {
    const next = new URLSearchParams(params);
    if (nextDomain && nextDomain !== 'all') next.set('domain', nextDomain);
    else next.delete('domain');
    setParams(next, { replace: true });
  };

  const setQueryParam = (value: string) => {
    const next = new URLSearchParams(params);
    if (value.trim()) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true });
  };

  const [searchInput, setSearchInput] = useDebouncedSearch(
    searchQuery,
    preview,
    (value) => {
      setSearchQuery(value);
      setQueryParam(value);
    },
  );

  const read = useCampRead('list_challenges', {
    p_domain: domain === 'all' ? null : domain,
    p_search: searchQuery,
  });

  const items = read.data?.items || [];
  const totalIssues = read.data?.total_issues ??
    items.reduce((sum, entry) => sum + entry.open_issues.length, 0);
  const canLinkChallenge = Boolean(
    user && (role === 'admin' || role === 'mentor' || data.mentors.some((m) => m.user_id === user.id)),
  );

  return (
    <div className='container page challenge-page'>
      <PageHeading
        eyebrow='Open-Source Challenges · Hacksagon Selection'
        title='Weekly Challenges & Open Issues.'
        description='Pick a mentor challenge repository, solve any open GitHub issue via fork and pull request, and get scored. Best merged solutions earn a chance at Hacksagon.'
      >
        <div className='cp-eval-header-actions'>
          <Link to='/guide' className='button secondary'>
            <BookOpen size={16} /> How PRs &amp; labels work
          </Link>
          {canLinkChallenge && (
            <Link to='/dashboard' className='button primary'>
              <FolderGit2 size={16} /> Link challenge repo
            </Link>
          )}
        </div>
      </PageHeading>

      {preview && (
        <div className='notice'>
          Showing preview challenge repositories and sample issues. In live mode, issues sync
          directly from GitHub.
        </div>
      )}

      <div className='notice challenge-banner'>
        <Trophy size={18} />
        <div>
          <strong>Challenge rules:</strong> Check existing open PRs on GitHub before starting so
          you don’t duplicate active work. Reference the issue (e.g. <code>Closes #5</code>) and
          matching <code>Labels:</code> line in your pull request description.
        </div>
      </div>

      <div className='cp-arena-subtoolbar' aria-label='Filter challenges and search issues'>
        <div className='board-filters' aria-label='Filter challenges by domain'>
          <button
            type='button'
            className={domain === 'all' ? 'selected' : ''}
            onClick={() => setDomain('all')}
          >
            All tracks
          </button>
          {data.domains.map((d) => (
            <button
              type='button'
              key={d.id}
              className={domain === d.id ? 'selected' : ''}
              onClick={() => setDomain(d.id)}
            >
              {d.name}
            </button>
          ))}
        </div>

        <div className='challenge-toolbar-right'>
          <div className='cp-search-box'>
            <Search size={15} aria-hidden='true' />
            <input
              type='search'
              aria-label='Search challenge projects and issues'
              placeholder='Search MedBrief, #issue, title, or label...'
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            {searchInput && (
              <button
                type='button'
                className='icon-button cp-search-clear'
                aria-label='Clear challenge search'
                onClick={() => {
                  setSearchInput('');
                  setSearchQuery('');
                  setQueryParam('');
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button
            type='button'
            className='button secondary small-button'
            onClick={() => read.reload()}
          >
            <RefreshCw size={14} /> Refresh issues
          </button>
        </div>
      </div>

      {!read.loading && !read.error && (
        <div className='challenge-summary-bar'>
          <span>
            Showing <strong>{items.length}</strong>{' '}
            {items.length === 1 ? 'challenge repository' : 'challenge repositories'} ·{' '}
            <strong>{totalIssues}</strong> open {totalIssues === 1 ? 'issue' : 'issues'}
          </span>
        </div>
      )}

      {read.error && <ReadError message={read.error} retry={read.reload} />}
      {read.loading && !read.data && <Loading />}

      {!read.loading && !read.error && items.length === 0 && (
        <div className='panel'>
          <Empty
            title={
              searchQuery || domain !== 'all'
                ? 'No challenge repositories or issues match your filter.'
                : 'No mentor challenge repositories published yet.'
            }
          >
            <p>
              {searchQuery || domain !== 'all'
                ? 'Try clearing your search or switching back to All tracks.'
                : 'Mentors can link challenge repositories from My camp → Link personal repo.'}
            </p>
            {(searchQuery || domain !== 'all') && (
              <button
                type='button'
                className='button secondary'
                onClick={() => {
                  setSearchInput('');
                  setSearchQuery('');
                  setParams({}, { replace: true });
                }}
              >
                Clear filters
              </button>
            )}
          </Empty>
        </div>
      )}

      {items.length > 0 && (
        <div className='challenge-list'>
          {items.map(({ project, open_issues, issues_error }) => {
            const domainMeta = data.domains.find((d) => d.id === project.domain_id);
            const display = resolveDisplayProject(project);
            const maintainer =
              project.owner_display_name || project.owner_username || project.repo_owner;
            const deployment = safeExternalUrl(project.deployment_url);
            const issueCount = open_issues.length;

            return (
              <section className='panel challenge-repo-card' key={project.id}>
                <div className='challenge-repo-head'>
                  <div>
                    <div className='challenge-repo-badges'>
                      <span className={`domain-label ${project.domain_id}`}>
                        <DomainIcon id={project.domain_id} size={14} />
                        {domainMeta?.name || project.domain_id}
                      </span>
                      <span className='cp-topic-pill cp-editorial-badge'>
                        <Sparkles size={12} /> Challenge Repo
                      </span>
                      <span className='cp-problem-code'>
                        {issueCount} open {issueCount === 1 ? 'issue' : 'issues'}
                      </span>
                    </div>

                    <h2>
                      <Link to={`/projects/${project.id}`}>{display.title}</Link>
                    </h2>

                    <div className='challenge-repo-meta'>
                      <span className='repo-reference'>
                        {project.repo_owner}/{project.repo_name}
                      </span>
                      <span>·</span>
                      <span className='challenge-maintainer'>
                        <Avatar
                          username={project.owner_username || project.repo_owner}
                          avatarUrl={project.owner_avatar_url}
                        />
                        <Link to={`/contributors/${project.owner_username || project.repo_owner}`}>
                          {maintainer}
                        </Link>
                      </span>
                      {typeof project.merged_prs === 'number' && (
                        <>
                          <span>·</span>
                          <span>{project.merged_prs} merged PRs</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className='challenge-repo-actions'>
                    {!preview && (
                      <External href={project.repo_url} className='button secondary small-button'>
                        <ExternalLink size={14} /> Repository
                      </External>
                    )}
                    {deployment && !preview && (
                      <External href={deployment} className='button secondary small-button'>
                        <Globe size={14} /> Live app
                      </External>
                    )}
                    <Link to={`/projects/${project.id}`} className='button secondary small-button'>
                      <GitPullRequest size={14} /> Project details
                    </Link>
                  </div>
                </div>

                <p className='challenge-repo-desc'>{display.description}</p>

                {project.help_needed && (
                  <p className='challenge-repo-help'>
                    <strong>Focus areas:</strong> {project.help_needed}
                  </p>
                )}

                {project.tech_stack.length > 0 && (
                  <div className='tags'>
                    {project.tech_stack.map((tech) => (
                      <span key={tech}>{tech}</span>
                    ))}
                  </div>
                )}

                <div className='challenge-issues-box'>
                  <div className='challenge-issues-header'>
                    <strong>Open GitHub Issues ({issueCount})</strong>
                    {!preview && (
                      <External href={`${project.repo_url}/issues`} className='text-link'>
                        Browse all on GitHub →
                      </External>
                    )}
                  </div>

                  {issues_error && open_issues.length === 0
                    ? (
                      <div className='notice cp-feedback-warning'>
                        <AlertCircle size={15} />
                        <span>
                          Could not fetch live GitHub issues right now ({issues_error}).{' '}
                          {!preview && (
                            <External href={`${project.repo_url}/issues`} className='text-link'>
                              Open GitHub Issues directly
                            </External>
                          )}
                        </span>
                      </div>
                    )
                    : open_issues.length === 0
                    ? (
                      <p className='sync-note'>
                        No open issues matched your filter on {project.repo_name}.
                      </p>
                    )
                    : (
                      <div className='challenge-issues-list'>
                        {open_issues.map((issue) => (
                          <div className='challenge-issue-item' key={`${project.id}#${issue.number}`}>
                            <div className='challenge-issue-main'>
                              <div className='challenge-issue-title-row'>
                                <span className='cp-problem-code'>#{issue.number}</span>
                                {!preview
                                  ? (
                                    <External href={issue.html_url} className='challenge-issue-link'>
                                      {issue.title}
                                    </External>
                                  )
                                  : <strong className='challenge-issue-title'>{issue.title}</strong>}
                              </div>

                              {issue.labels.length > 0 && (
                                <div className='challenge-issue-labels'>
                                  {issue.labels.map((label) => (
                                    <span className={issueLabelClass(label)} key={label}>
                                      {label}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {issue.body_preview && (
                                <p className='challenge-issue-excerpt'>{issue.body_preview}</p>
                              )}

                              <div className='challenge-issue-meta'>
                                {issue.user_login && <span>Opened by @{issue.user_login}</span>}
                                {issue.created_at && <span>{formatDate(issue.created_at)}</span>}
                                {typeof issue.comments === 'number' && issue.comments > 0 && (
                                  <span className='challenge-issue-comments'>
                                    <MessageSquare size={12} /> {issue.comments}
                                  </span>
                                )}
                              </div>
                            </div>

                            {!preview && (
                              <External
                                href={issue.html_url}
                                className='button primary small-button challenge-solve-btn'
                              >
                                Solve Issue <ExternalLink size={14} />
                              </External>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
