import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Check, ChevronDown, Github } from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { Avatar, Eyebrow, Loading, ProjectCard, ReadError } from '../components/UI';
import { PixelItem, type PixelItemName } from '../components/PixelItem';
import { StarterInventory } from '../components/StarterInventory';
import { useCampRead } from '../lib/use-camp-read';
import type { DomainId } from '../types';

const faqs = [
  [
    'Do I need open-source experience?',
    'No. Start with the optional Starter Quests, explore project contribution guides, and pick a small issue. Documentation, testing, design, and accessibility improvements are useful contributions too.',
  ],
  [
    'Can I bring my own project?',
    'Yes. Sign in with GitHub and submit a public repository you own in your personal account. A domain mentor will review your proposal. You can have one active project and contribute to other projects at the same time.',
  ],
  [
    'Who owns my code?',
    'You do. Your project stays in your personal GitHub account. You and your maintainers manage issues, reviews, permissions, and merges on GitHub.',
  ],
  [
    'How are contributions counted?',
    'The camp periodically checks approved public repositories for merged pull requests. Only verified merges in the camp period and after project approval count. Each pull request is counted once. The leaderboard reports activity, rather than prize eligibility or code quality.',
  ],
  [
    'Do the Starter Quests unlock participation?',
    'They are optional. You can submit a project or contribute from the start. The lessons are there whenever you need a refresher.',
  ],
];
export function Home() {
  const { data: common, preview } = useCamp();
  const [filter, setFilter] = useState<DomainId | 'all'>('all');
  const home = useCampRead('get_home_summary');
  const featured = useCampRead('list_projects', {
    p_domain: filter === 'all' ? null : filter,
    p_page_size: 3,
  });
  const data = { ...common, domains: home.data?.domains || common.domains };
  const capacity = data.domains.reduce((sum, domain) => sum + domain.capacity, 0);
  const mentors = home.data?.mentors || [];
  const board = featured.data?.items || [];
  const itemForDomain = (id: DomainId): PixelItemName =>
    id === 'web-dev' ? 'table' : id === 'game-dev' ? 'sword' : 'potion';
  return (
    <>
      {home.error && (
        <div className='container'>
          <ReadError message={home.error} retry={home.reload} />
        </div>
      )}
      <section className='hero adventure-hero'>
        <div className='container hero-grid'>
          <div className='hero-copy'>
            <div className='edition-label'>
              <span className='tiny-block' />{' '}
              OPEN SOURCE. OPEN WORLD.<span className='edition-year'>EDITION ’26</span>
            </div>
            <h1>
              Small blocks.<br />
              <span>
                <em>Big</em> possibilities.
              </span>
            </h1>
            <p>
              A little curiosity. A few good people. A whole world to build. Find your next
              open-source project, craft something useful, and make your first contribution count.
            </p>
            <div className='hero-buttons'>
              <Link to='/projects' className='button primary'>
                <PixelItem name='compass' size={23} />Explore projects
              </Link>
              <Link to='/dashboard' className='button secondary'>
                <PixelItem name='pickaxe' size={23} />Start building
              </Link>
            </div>
            <div className='hero-caption'>
              <span>
                <Check size={14} />Beginner friendly
              </span>
              <span>
                <Check size={14} />Free to join
              </span>
              <span>
                <Github size={14} />Your code stays yours
              </span>
            </div>
            <div
              className='hero-telemetry'
              aria-label={preview ? 'Illustrative camp activity' : 'Camp activity'}
            >
              <div>
                <PixelItem name='grass' size={24} />
                <strong>{home.data ? home.data.stats.approved_projects : '—'}</strong>
                <span>camp projects</span>
              </div>
              <div>
                <PixelItem name='diamond' size={24} />
                <strong>{home.data ? home.data.stats.merged_prs : '—'}</strong>
                <span>merged pull requests</span>
              </div>
              <div>
                <PixelItem name='torch' size={24} />
                <strong>{home.data ? home.data.stats.available_slots : '—'}</strong>
                <span>open project slots</span>
              </div>
            </div>
            <p className='hero-data-note'>
              {preview
                ? 'Sample camp activity · Try the local preview to start building.'
                : 'Verified GitHub activity · Updated periodically.'}
            </p>
            <div className='hero-side-note'>
              <PixelItem name='apple' size={25} />
              <span>
                No giant leap required.<br />
                <strong>Your first small contribution is enough.</strong>
              </span>
            </div>
          </div>
          <div className='camp-window'>
            <div className='camp-window-top'>
              <span>
                <span className='window-status' /> THE OVERWORLD
              </span>
              <span>COMMUNITY SPAWN</span>
              <span className='window-pixels' aria-hidden='true'>
                <i />
                <i />
                <i />
              </span>
            </div>
            <div className='camp-artwork'>
              <img
                src='/art/campground.png'
                width='1200'
                height='900'
                fetchPriority='high'
                decoding='async'
                alt='A block-built open-source campsite with green pine trees, a terracotta-roofed workshop, a glowing purple portal, a campfire, and a stream'
              />
              <span className='floating-loot loot-sword' aria-hidden='true'>
                <PixelItem name='sword' size={74} />
              </span>
              <span className='floating-loot loot-diamond' aria-hidden='true'>
                <PixelItem name='diamond' size={42} />
              </span>
              <span className='camp-art-badge'>
                <PixelItem name='grass' size={19} />A world we build together
              </span>
            </div>
            <StarterInventory />
          </div>
        </div>
        <div className='container hero-bottom'>
          <span>YOUR NEXT ADVENTURE STARTS RIGHT HERE.</span>
          <div>
            <span>
              <b>03</b> worlds to explore
            </span>
            <span>
              <b>{capacity}</b> project slots
            </span>
            <span>
              <PixelItem name='book' size={19} />All experience levels welcome
            </span>
          </div>
          <a href='#biomes' className='scroll-cue' aria-label='Explore the domains'>
            <ChevronDown size={18} />
          </a>
        </div>
      </section>

      <section className='section container' id='biomes'>
        <div className='section-heading'>
          <div>
            <Eyebrow>Pick your next adventure</Eyebrow>
            <h2>Three worlds. Your kind of quest.</h2>
          </div>
          <p>
            Bring your skills. Borrow a little courage.<br />There’s a place for you in every biome.
          </p>
        </div>
        <div className='biome-grid'>
          {data.domains.map((domain, index) => {
            const used = domain.approved_projects || 0;
            return (
              <Link
                key={domain.id}
                to={`/projects?domain=${domain.id}`}
                className={`biome-card ${domain.id}`}
              >
                <span className='biome-watermark' aria-hidden='true'>
                  <PixelItem name={itemForDomain(domain.id)} size={124} />
                </span>
                <div className='biome-top'>
                  <span className='domain-icon'>
                    <PixelItem name={itemForDomain(domain.id)} size={39} />
                  </span>
                  <span className='biome-index'>WORLD 0{index + 1}</span>
                </div>
                <h3>{domain.biome}</h3>
                <p className='biome-domain'>{domain.name}</p>
                <p>{domain.description}</p>
                <div className='biome-materials' aria-hidden='true'>
                  {(domain.id === 'web-dev'
                    ? ['table', 'pickaxe', 'grass']
                    : domain.id === 'game-dev'
                    ? ['sword', 'apple', 'compass']
                    : ['potion', 'book', 'diamond']).map((item) => (
                      <PixelItem key={item} name={item as PixelItemName} size={22} />
                    ))}
                </div>
                <div className='biome-bottom'>
                  <span className='slot-indicator' />
                  {home.data ? Math.max(0, domain.capacity - used) : '—'} of {domain.capacity}{' '}
                  project slots available
                  {(home.data?.domain_mentors || []).some((m) => m.domain_id === domain.id) && (
                    <>
                      {' · '}
                      {(home.data?.domain_mentors || [])
                        .filter((m) => m.domain_id === domain.id)
                        .map((m) => m.display_name)
                        .join(', ')}
                    </>
                  )}
                  <span className='pixel-chevron' aria-hidden='true'>›</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className='container join-section'>
        <div className='join-pixel' aria-hidden='true'>
          <PixelItem name='sword' size={86} />
        </div>
        <Eyebrow>Your next quest is waiting</Eyebrow>
        <h2>
          Ready to place<br />
          <span>your first block?</span>
        </h2>
        <p>Your next project. Your first pull request. Your kind of people.</p>
        <Link to='/dashboard' className='button primary'>
          <PixelItem name='grass' size={24} />Find your place in camp
        </Link>
        <span className='join-decoration' aria-hidden='true'>
          <PixelItem name='chest' size={79} />
        </span>
        <div className='join-footnote'>
          <Check size={13} />Free to join. Built in the open. Better together.
        </div>
      </section>

      <section className='section projects-section' id='quest-board'>
        <div className='container'>
          <div className='section-heading'>
            <div>
              <Eyebrow>The village quest board</Eyebrow>
              <h2>Good projects need good company.</h2>
            </div>
            <Link
              to={filter === 'all' ? '/projects' : `/projects?domain=${filter}`}
              className='button secondary small-button'
            >
              View all projects
            </Link>
          </div>
          <div className='board-toolbar'>
            <div className='board-filters' role='group' aria-label='Filter featured projects'>
              <button
                className={filter === 'all' ? 'selected' : ''}
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                <PixelItem name='compass' size={20} />All worlds
              </button>
              {data.domains.map((domain) => (
                <button
                  key={domain.id}
                  className={filter === domain.id ? `selected ${domain.id}` : domain.id}
                  aria-pressed={filter === domain.id}
                  onClick={() => setFilter(domain.id)}
                >
                  <PixelItem name={itemForDomain(domain.id)} size={19} />
                  {domain.name}
                </button>
              ))}
            </div>
            <span className='board-count' role='status'>
              Showing {board.length} of {featured.data?.total ?? 0}
            </span>
          </div>
          {preview && (
            <p className='sample-note'>
              Sample projects & activity. Your camp’s real projects will appear here after approval.
            </p>
          )}
          {featured.error
            ? <ReadError message={featured.error} retry={featured.reload} />
            : featured.loading
            ? <Loading />
            : board.length
            ? (
              <div className='project-grid'>
                {board.slice(0, 3).map((project) => (
                  <ProjectCard key={project.id} project={project} />
                ))}
              </div>
            )
            : (
              <div className='first-builder panel'>
                <PixelItem name='grass' size={48} />
                <h3>A fresh patch of world, ready for your idea.</h3>
                <p>Be the first to bring a project to this corner of camp.</p>
                <Link to='/dashboard' className='button primary'>Register a project</Link>
              </div>
            )}
        </div>
      </section>

      <section className='section container' id='how-it-works'>
        <div className='section-heading'>
          <div>
            <Eyebrow>From first block to first merge</Eyebrow>
            <h2>Your adventure has a starting point.</h2>
          </div>
          <Link to='/guide' className='text-link'>
            <BookOpen size={17} />Read the Starter Quests
          </Link>
        </div>
        <div className='journey-grid'>
          {[
            {
              item: 'compass',
              title: 'Find your people',
              text:
                'Sign in with GitHub. Explore the worlds, choose a project, or bring an idea of your own.',
            },
            {
              item: 'pickaxe',
              title: 'Make something useful',
              text:
                'Pick an issue, ask questions, and build alongside people who are learning with you.',
            },
            {
              item: 'diamond',
              title: 'Leave a little impact',
              text:
                'Open a pull request, get thoughtful feedback, and watch your first merge become part of the world.',
            },
          ].map((step, index) => (
            <div className='journey-step' key={step.title}>
              <div className='journey-icon'>
                <span className='journey-item'>
                  <PixelItem name={step.item as PixelItemName} size={43} />
                </span>
                <span>0{index + 1}</span>
              </div>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </div>
          ))}
        </div>
      </section>

      {mentors.length > 0 && (
        <section className='container mentor-strip'>
          <div className='mentor-emblem' aria-hidden='true'>
            <PixelItem name='book' size={49} />
          </div>
          <div>
            <Eyebrow>The mentor guild</Eyebrow>
            <h3>A little guidance. A lot of possibility.</h3>
            <p>Friendly domain mentors help good ideas find their footing.</p>
          </div>
          <div className='mentor-list'>
            {mentors.map((mentor) => (
              <Link to={`/contributors/${mentor.username}`} key={mentor.id}>
                <Avatar username={mentor.username} avatarUrl={mentor.avatar_url} size='large' />
                <span>
                  {mentor.display_name}
                  <small>{preview ? 'Sample mentor' : 'Domain mentor'}</small>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className='section container faq-section' id='faq'>
        <div>
          <Eyebrow>Before you set off</Eyebrow>
          <h2>
            A few questions<br />for the road.
          </h2>
          <p>No secret recipes needed. Just curiosity.</p>
          <div className='faq-inventory' aria-hidden='true'>
            <PixelItem name='book' size={50} />
            <PixelItem name='apple' size={39} />
            <PixelItem name='torch' size={42} />
          </div>
        </div>
        <div className='faq-list'>
          {faqs.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <span aria-hidden='true'>+</span>
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
