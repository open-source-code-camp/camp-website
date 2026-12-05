import { PixelItem } from '../components/PixelItem';
import { Link, useParams } from 'react-router-dom';
import { Award, Blocks, Clock, Compass, GitPullRequest, Trophy } from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { Avatar, Empty, External, Loading, PageHeading } from '../components/UI';
import { badgesFor, formatDate, rankAt, summarize } from '../lib/rules';

export function Leaderboard() {
  const { data, preview, loading } = useCamp();
  const rows = summarize(data.contributions);
  const synced = data.projects.map((p) => p.last_synced_at).filter((d): d is string => Boolean(d))
    .sort().at(-1);
  return (
    <div className='container page'>
      <PageHeading
        eyebrow='Every block makes a difference'
        title='Look what we’re building together.'
        description='A little recognition for the people moving open source forward. Every verified merge counts.'
      />
      <div className='community-stats'>
        <div>
          <GitPullRequest />
          <strong>{data.contributions.length}</strong>
          <span>merged pull requests</span>
        </div>
        <div>
          <Compass />
          <strong>{rows.length}</strong>
          <span>contributors</span>
        </div>
        <div>
          <Blocks />
          <strong>{data.projects.filter((p) => p.status === 'approved').length}</strong>
          <span>open-source projects</span>
        </div>
      </div>
      <div className='section-heading compact-heading'>
        <h2>The builders’ board</h2>
        <span className='sync-note'>
          <Clock size={14} />
          {preview
            ? 'Illustrative preview activity'
            : synced
            ? `Last checked ${new Date(synced).toLocaleString()}`
            : 'Awaiting first GitHub sync'}
        </span>
      </div>
      <p className='sample-note'>
        {preview
          ? 'Sample contributions demonstrate the board. Add a simulated merge from your preview workspace to try it.'
          : 'GitHub checks are scheduled every 30 minutes. Individual projects can update at different times; scheduling delays may occur.'}
        {' '}
        This board shows activity, rather than prize eligibility or a quality score.
      </p>
      {loading ? <Loading /> : rows.length
        ? (
          <div className='table-wrap panel'>
            <table className='leaderboard-table'>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Builder</th>
                  <th>Merged PRs</th>
                  <th>Projects</th>
                  <th>Milestones</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.github_id}>
                    <td>
                      <span className={`rank rank-${rankAt(rows, index)}`}>
                        {rankAt(rows, index) <= 3 ? <Trophy size={16} /> : null}
                        {rankAt(rows, index)}
                      </span>
                    </td>
                    <td>
                      <Link className='builder-link' to={`/contributors/${row.username}`}>
                        <Avatar username={row.username} />
                        <strong>{row.username}</strong>
                      </Link>
                    </td>
                    <td>{row.merged_prs}</td>
                    <td>{row.projects_count}</td>
                    <td>
                      <div className='mini-badges'>
                        {badgesFor(row).filter((b) => b.earned).map((b) => (
                          <span title={b.name} aria-label={b.name} key={b.name}>
                            <PixelItem name={b.icon} size={22} />
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
        : (
          <Empty title='A fresh world. A clean slate.'>
            <p>Verified merged pull requests will appear after the first successful GitHub sync.</p>
            <Link to='/projects' className='button primary'>Find a project</Link>
          </Empty>
        )}
      <div className='panel recognition-note'>
        <Award />
        <div>
          <h3>Small steps deserve a little celebration.</h3>
          <p>
            Earn First Block with your first merged PR, Getting Crafty with five, and World Explorer
            by contributing to three projects.
          </p>
        </div>
      </div>
    </div>
  );
}
export function Contributor() {
  const { username } = useParams();
  const { data, preview, loading } = useCamp();
  const profile = data.profiles.find((p) => p.username.toLowerCase() === username?.toLowerCase());
  const summary = summarize(data.contributions).find((p) =>
    p.username.toLowerCase() === username?.toLowerCase()
  );
  const name = profile?.username ?? summary?.username;
  if (loading) return <Loading />;
  if (!name) {
    return (
      <div className='container page'>
        <Empty title='This builder hasn’t joined the board yet.'>
          <p>A profile appears after signing in or receiving a tracked merge.</p>
          <Link to='/leaderboard' className='button secondary'>Meet the builders</Link>
        </Empty>
      </div>
    );
  }
  const contributions = data.contributions.filter((c) =>
    c.github_user_id === (profile?.github_id ?? summary?.github_id)
  ).sort((a, b) => b.merged_at.localeCompare(a.merged_at));
  return (
    <div className='container page profile-page'>
      <Link to='/leaderboard' className='breadcrumb'>Community / Builders</Link>
      <div className='profile-heading'>
        <Avatar username={name} size='large' />
        <div>
          <h1>{profile?.display_name || name}</h1>
          <p>@{name}</p>
          <p>{profile?.bio || 'Building in the open, one contribution at a time.'}</p>
        </div>
        {!preview && (
          <External href={`https://github.com/${name}`} className='button secondary'>
            GitHub profile
          </External>
        )}
      </div>
      {preview && (
        <div className='notice'>
          This profile belongs to the local preview. Contributions shown here are illustrative.
        </div>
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
              {contributions.slice(0, 30).map((c) => (
                <div className='activity-item' key={c.id}>
                  <GitPullRequest size={20} />
                  <div>
                    {!preview && c.html_url
                      ? <External href={c.html_url}>{c.title}</External>
                      : <strong>{c.title}</strong>}
                    <p>
                      <Link to={`/projects/${c.project_id}`}>
                        {data.projects.find((p) => p.id === c.project_id)?.title || 'Camp project'}
                      </Link>{' '}
                      · {formatDate(c.merged_at)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )
          : (
            <Empty title='Your contribution trail starts here.'>
              <p>Find a project, make a small improvement, and open a pull request.</p>
            </Empty>
          )}
      </section>
    </div>
  );
}
