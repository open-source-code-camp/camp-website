import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Award, Blocks, BookOpen, Compass, GitPullRequest, RefreshCw, Search, Share2, Trophy } from 'lucide-react';
import { PixelItem } from '../components/PixelItem';
import { useCamp } from '../context/CampContext';
import {
  Avatar,
  Empty,
  External,
  Loading,
  PageHeading,
  Pagination,
  QualityScoreBadge,
  ReadError,
  Status,
  SyncStatus,
} from '../components/UI';
import { MICROSOFT_LEARN_PLANS, resourceStatusLabel } from '../lib/resources';
import { badgesFor, formatDate } from '../lib/rules';
import { useCampRead } from '../lib/use-camp-read';
import { useDebouncedSearch } from '../lib/use-debounced-search';

export function Leaderboard() {
  const { data: common, preview } = useCamp();
  const [params, setParams] = useSearchParams();
  const domain = params.get('domain') || '',
    search = params.get('q') || '',
    page = Math.min(100000, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
  const read = useCampRead('get_leaderboard', {
    p_domain: domain || null,
    p_search: search,
    p_page: page,
  });
  const rows = read.data?.items || [], stats = read.data?.stats;
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (key !== 'page') next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const [searchInput, setSearchInput] = useDebouncedSearch(
    search,
    preview,
    (value) => change('q', value),
  );
  return (
    <div className='container page'>
      <PageHeading
        eyebrow='Every block makes a difference'
        title='Look what we’re building together.'
        description='Participant rankings combine mentor quality scores (0–10 per merged PR) across verified contributions. Domain mentors are excluded from student rankings.'
      />
      <div className='community-stats'>
        <div>
          <Award />
          <strong>{stats?.quality_score ?? '—'}</strong>
          <span>total quality points</span>
        </div>
        <div>
          <GitPullRequest />
          <strong>{stats?.merged_prs ?? '—'}</strong>
          <span>ranked merged pull requests</span>
        </div>
        <div>
          <Compass />
          <strong>{stats?.contributors ?? '—'}</strong>
          <span>registered contributors</span>
        </div>
        <div>
          <Blocks />
          <strong>{stats?.projects ?? '—'}</strong>
          <span>approved projects</span>
        </div>
      </div>
      <div className='section-heading compact-heading'>
        <h2>The builders’ board</h2>
        <button
          className='button secondary small-button'
          onClick={read.reload}
          disabled={read.refreshing}
        >
          <RefreshCw size={15} />Refresh statistics
        </button>
      </div>
      {read.data && <SyncStatus health={read.data.sync} />}
      <div className='leaderboard-controls'>
        <label className='search-field'>
          <Search size={18} />
          <input
            aria-label='Search leaderboard by GitHub username'
            placeholder='Find a builder by GitHub username…'
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>
        <select
          aria-label='Leaderboard domain'
          value={domain}
          onChange={(e) => change('domain', e.target.value)}
        >
          <option value=''>Whole camp</option>
          {common.domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      <p className='sample-note'>
        {preview ? 'These are illustrative preview contributions. ' : ''}
        {domain === 'cp-dsa'
          ? 'CP & DSA standings sum automated Correctness (0–10 on visible + hidden test cases) plus mentor scores for Time Complexity (0–10), Space Complexity (0–10), and Overall Structure (0–10) = 40 marks max per problem. Mentors are excluded. '
          : 'Ranks prioritize total mentor quality score first (0–10 per merged PR), then average quality and merged PR count. Unreviewed PRs start at 0 points until scored by a mentor. Mentors are excluded.'}
        {domain === 'cp-dsa' && (
          <>
            <Link to='/cp-dsa' className='text-link'>Submit solutions in the CP &amp; DSA Arena</Link>.
          </>
        )}
      </p>
      {read.error
        ? <ReadError message={read.error} retry={read.reload} />
        : read.loading
        ? <Loading />
        : rows.length
        ? (
          <div className='table-wrap panel'>
            <table className='leaderboard-table'>
              <thead>
                {domain === 'cp-dsa'
                  ? (
                    <tr>
                      <th>Rank</th>
                      <th>Participant</th>
                      <th>Total Marks</th>
                      <th>Avg / 40</th>
                      <th>Correctness</th>
                      <th>Time</th>
                      <th>Space</th>
                      <th>Structure</th>
                      <th>Solved</th>
                    </tr>
                  )
                  : (
                    <tr>
                      <th>Rank</th>
                      <th>Builder</th>
                      <th>Quality Score</th>
                      <th>Avg Quality</th>
                      <th>Merged PRs</th>
                      <th>Projects</th>
                      <th>Camp milestones</th>
                    </tr>
                  )}
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.github_id}>
                    <td>
                      <span className={`rank rank-${row.rank}`}>
                        {row.rank <= 3 && <Trophy size={16} />} {row.rank}
                      </span>
                    </td>
                    <td>
                      <Link className='builder-link' to={`/contributors/${row.username}`}>
                        <Avatar username={row.username} avatarUrl={row.avatar_url} />
                        <strong>{row.username}</strong>
                      </Link>
                    </td>
                    {domain === 'cp-dsa'
                      ? (
                        <>
                          <td><strong>{row.quality_score ?? 0}</strong></td>
                          <td>
                            {typeof row.avg_quality === 'number'
                              ? `${row.avg_quality}/40`
                              : <span className='muted'>Pending</span>}
                          </td>
                          <td>{row.correctness_score ?? 0}</td>
                          <td>{row.time_score ?? 0}</td>
                          <td>{row.space_score ?? 0}</td>
                          <td>{row.structure_score ?? 0}</td>
                          <td>{row.merged_prs}</td>
                        </>
                      )
                      : (
                        <>
                          <td>
                            <strong>{row.quality_score ?? 0}</strong>
                          </td>
                          <td>
                            {typeof row.avg_quality === 'number'
                              ? `${row.avg_quality}/10`
                              : <span className='muted'>Pending</span>}
                          </td>
                          <td>{row.merged_prs}</td>
                          <td>{row.projects_count}</td>
                          <td>
                            <div className='mini-badges'>
                              {badgesFor({
                                ...row,
                                merged_prs: row.global_merged_prs,
                                projects_count: row.global_projects_count,
                              }).filter((b) => b.earned).map((b) => (
                                <span title={b.name} aria-label={b.name} key={b.name}>
                                  <PixelItem name={b.icon} size={22} />
                                </span>
                              ))}
                            </div>
                          </td>
                        </>
                      )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
        : (
          <Empty
            title={search ? 'No builders match that username.' : 'A fresh world. A clean slate.'}
          >
            <p>
              {search
                ? 'Try a different username or clear your search.'
                : 'Registered builders appear after their first eligible merge and a successful GitHub sync.'}
            </p>
            <Link to='/projects' className='button primary'>Find a project</Link>
          </Empty>
        )}
      <Pagination
        page={page}
        total={read.data?.total || 0}
        onPage={(value) => change('page', String(value))}
      />
      <div className='panel recognition-note'>
        <Award />
        <div>
          <h3>Small steps deserve a little celebration.</h3>
          <p>
            Earn First Block with your first merged PR, Getting Crafty with five, and World Explorer
            by contributing to three projects. Official weekly challenge winners and Hacksagon Finals
            selections consider mentor quality scores (0–10), originality, and problem-solving—not
            PR counts alone.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Contributor() {
  const { username } = useParams();
  const { preview, notify } = useCamp();
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [username]);
  const read = useCampRead(
    'get_contributor',
    { p_username: username, p_page: page },
    Boolean(username),
  );
  if (read.error) {
    return (
      <div className='container page'>
        <ReadError message={read.error} retry={read.reload} />
      </div>
    );
  }
  if (read.loading) return <Loading />;
  const profile = read.data?.profile;
  if (!profile || !read.data) {
    return (
      <div className='container page'>
        <Empty title='This builder hasn’t joined the board yet.'>
          <p>A profile appears after signing in or receiving a tracked merge.</p>
          <Link to='/leaderboard' className='button secondary'>Meet the builders</Link>
        </Empty>
      </div>
    );
  }
  const summary = read.data.summary, contributions = read.data.contributions;
  const resourceProgress = read.data.resource_progress || [];
  const shareProfileUrl = `${window.location.origin}/contributors/${profile.username}#resources`;
  return (
    <div className='container page profile-page'>
      <Link to='/leaderboard' className='breadcrumb'>Community / Builders</Link>
      <div className='profile-heading'>
        <Avatar username={profile.username} avatarUrl={profile.avatar_url} size='large' />
        <div>
          <h1>{profile.display_name || profile.username}</h1>
          <p>@{profile.username}</p>
          <p>{profile.bio || 'Building in the open, one contribution at a time.'}</p>
        </div>
        {!preview && (
          <External href={`https://github.com/${profile.username}`} className='button secondary'>
            GitHub profile
          </External>
        )}
      </div>
      {preview && (
        <div className='notice'>
          This profile belongs to the local preview. Contributions shown here are illustrative.
        </div>
      )}
      {!read.data.registered && (
        <div className='notice'>
          This GitHub contributor has not registered with the camp yet. Their verified history is
          retained and will attach when they join.
        </div>
      )}
      <div className='community-stats'>
        <div>
          <Award />
          <strong>{summary.quality_score ?? 0}</strong>
          <span>total quality points</span>
        </div>
        <div>
          <GitPullRequest />
          <strong>{summary.merged_prs}</strong>
          <span>merged pull requests</span>
        </div>
        <div>
          <Blocks />
          <strong>{summary.projects_count}</strong>
          <span>projects contributed to</span>
        </div>
      </div>
      <h2 className='section-label'>A growing inventory</h2>
      <div className='badges-grid'>
        {badgesFor(summary).map((b) => (
          <div className={`badge-card ${b.earned ? 'earned' : ''}`} key={b.name}>
            <span>
              <PixelItem name={b.icon} size={32} />
            </span>
            <h3>{b.name}</h3>
            <p>{b.description}</p>
            <small>{b.earned ? 'Unlocked' : 'Keep building'}</small>
          </div>
        ))}
      </div>
      <section className='panel'>
        <h2>Contribution trail</h2>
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
                      <Link to={`/projects/${c.project_id}`}>{c.project_title}</Link> ·{' '}
                      {formatDate(c.merged_at)}
                    </p>
                    {c.quality_feedback && (
                      <p className='feedback-note'>Mentor note: {c.quality_feedback}</p>
                    )}
                  </div>
                  <QualityScoreBadge score={c.quality_score} />
                </div>
              ))}
            </div>
          )
          : (
            <Empty title='Your contribution trail starts here.'>
              <p>Find a project, make a small improvement, and open a pull request.</p>
            </Empty>
          )}
        <Pagination page={page} total={read.data.total} onPage={setPage} />
      </section>
      <section className='panel' id='resources' style={{ marginTop: '1.5rem' }}>
        <div className='panel-title'>
          <div>
            <h2>Microsoft Learn Resources</h2>
            <p className='sync-note'>
              Shared learning progress. The Basic Foundation Plan is mandatory for the certificate.
            </p>
          </div>
          <button
            type='button'
            className='button secondary small-button'
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(shareProfileUrl);
                notify('Shareable progress link copied.');
              } catch {
                notify(`Shareable progress URL: ${shareProfileUrl}`);
              }
            }}
          >
            <Share2 size={15} /> Copy shareable link
          </button>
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
                  {entry?.transcript_url?.startsWith('https://learn.microsoft.com/') && !preview && (
                    <p>
                      <External href={entry.transcript_url}>Microsoft Learn transcript</External>
                    </p>
                  )}
                  {entry?.has_proof && !entry?.transcript_url?.startsWith('https://learn.microsoft.com/') && (
                    <p className='sync-note'>
                      Screenshot proof submitted for organizer verification (kept private).
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
