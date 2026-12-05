import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Filter,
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
  ProjectCard,
  Status,
} from '../components/UI';
import { World } from '../components/World';
import { formatDate, safeExternalUrl } from '../lib/rules';

export function Projects() {
  const { data, preview, loading } = useCamp();
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState(false);
  const domain = params.get('domain') || 'all',
    search = params.get('q') || '',
    tech = params.get('tech') || '';
  const all = data.projects.filter((p) => p.status === 'approved');
  const results = all.filter((p) =>
    (domain === 'all' || p.domain_id === domain) && (!tech || p.tech_stack.includes(tech)) &&
    `${p.title} ${p.description} ${p.tech_stack.join(' ')} ${p.help_needed}`.toLowerCase().includes(
      search.toLowerCase(),
    )
  );
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== 'all') next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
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
            value={search}
            onChange={(e) => set('q', e.target.value)}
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
            {[...new Set(all.flatMap((p) => p.tech_stack))].sort().map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      <div className='directory-subbar'>
        <div className='filter-tabs' role='group' aria-label='Filter by domain'>
          <button className={domain === 'all' ? 'active' : ''} onClick={() => set('domain', 'all')}>
            All projects <span>{all.length}</span>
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
        {results.length} {results.length === 1 ? 'project' : 'projects'} to explore
      </p>
      {loading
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
    </div>
  );
}
export function ProjectDetails() {
  const { id } = useParams();
  const { data, preview, loading } = useCamp();
  const project = data.projects.find((p) => p.id === id);
  if (loading) return <Loading />;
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
  const contributions = data.contributions.filter((c) => c.project_id === project.id).sort((a, b) =>
    b.merged_at.localeCompare(a.merged_at)
  );
  const authors = [...new Set(contributions.map((c) => c.author_login))];
  const deployment = safeExternalUrl(project.deployment_url);
  return (
    <div className='container page'>
      <Link to='/projects' className='breadcrumb'>Projects / {domain.name}</Link>
      <div className='project-detail-heading'>
        <div>
          <span className={`domain-label ${domain.id}`}>
            <DomainIcon id={domain.id} size={16} />
            {domain.biome}
          </span>
          <h1>{project.title}</h1>
          <div className='owner-line'>
            <Avatar username={project.repo_owner} />
            <Link to={`/contributors/${project.repo_owner}`}>{project.repo_owner}</Link>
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
            <p>{project.description}</p>
            <h3>Bring your curiosity. Here’s where you can help.</h3>
            <p>
              {project.help_needed ||
                'Explore the repository issues and contribution guide to find your starting point.'}
            </p>
            <div className='tags'>
              {project.tech_stack.map((tag) => <span key={tag}>{tag}</span>)}
            </div>
          </section>
          <section className='panel'>
            <div className='panel-title'>
              <h2>Blocks added to this world</h2>
              <GitPullRequest size={20} />
            </div>
            {contributions.length
              ? (
                <div className='activity-list'>
                  {contributions.slice(0, 20).map((c) => (
                    <div className='activity-item' key={c.id}>
                      <GitPullRequest size={18} />
                      <div>
                        {!preview && c.html_url
                          ? <External href={c.html_url}>{c.title}</External>
                          : <strong>{c.title}</strong>}
                        <p>
                          <Link to={`/contributors/${c.author_login}`}>@{c.author_login}</Link>{' '}
                          · #{c.pr_number} · {formatDate(c.merged_at)}
                        </p>
                      </div>
                      <CheckCircle2 size={15} />
                    </div>
                  ))}
                </div>
              )
              : (
                <Empty title='The first contribution could be yours.'>
                  <p>Start with a small issue and open a pull request on GitHub.</p>
                </Empty>
              )}
          </section>
        </div>
        <aside>
          <div className={`detail-art ${domain.id}`}>
            <World biome={domain.id} compact />
          </div>
          <div className='panel project-stats'>
            <div>
              <strong>{contributions.length}</strong>
              <span>merged pull requests</span>
            </div>
            <div>
              <strong>{authors.length}</strong>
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
