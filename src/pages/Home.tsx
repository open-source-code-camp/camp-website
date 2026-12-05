import { Link } from 'react-router-dom';
import {
  Blocks,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  Github,
  GitPullRequest,
  Pickaxe,
  Sparkles,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { Avatar, CampMark, DomainIcon, Eyebrow, Loading, ProjectCard } from '../components/UI';
import { World } from '../components/World';
import { slotsUsed } from '../lib/rules';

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
  const { data, preview, loading } = useCamp();
  const approved = data.projects.filter((p) => p.status === 'approved');
  const capacity = data.domains.reduce((sum, d) => sum + d.capacity, 0);
  const mentors = data.profiles.filter((p) => data.mentors.some((m) => m.user_id === p.id));
  return (
    <>
      <section className='hero'>
        <div className='container hero-grid'>
          <div className='hero-copy'>
            <div className='edition-label'>
              <span className='tiny-block' /> A NEW WORLD OF OPEN SOURCE{' '}
              <span className='edition-year'>2026 EDITION</span>
            </div>
            <h1>
              Small blocks.<br />
              <span>Big possibilities.</span>
            </h1>
            <p>
              A camp for curious minds and open-source builders.<br className='desktop-break' />
              {' '}
              Find your people, build real projects, and make<br className='desktop-break' />{' '}
              your first contribution count.
            </p>
            <div className='hero-buttons'>
              <Link to='/projects' className='button primary'>
                <Compass size={18} /> Explore projects
              </Link>
              <Link to='/dashboard' className='button secondary'>
                <Pickaxe size={18} /> Start building
              </Link>
            </div>
            <div className='hero-caption'>
              <span>
                <Check size={14} /> Beginner friendly
              </span>
              <span>
                <Check size={14} /> Built in the open
              </span>
              <span>
                <Check size={14} /> Free to join
              </span>
            </div>
          </div>
          <div className='hero-scene'>
            <div className='scene-coordinates'>
              <span>THE CAMP</span>
              <span>SPAWN POINT · 00, 00</span>
            </div>
            <World />
            <div className='scene-caption'>
              <CampMark small />
              <span>
                YOUR NEXT ADVENTURE<br />
                <strong>starts with one contribution.</strong>
              </span>
              <span className='scene-spark'>✦</span>
            </div>
          </div>
        </div>
        <div className='container hero-bottom'>
          <span>THREE BIOMES. ONE COMMUNITY.</span>
          <div>
            <span>
              <b>03</b> domains to explore
            </span>
            <span>
              <b>{capacity}</b> project slots
            </span>
            <span>
              <Github size={16} /> Your code stays yours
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
            <Eyebrow>Choose your terrain</Eyebrow>
            <h2>Find your kind of adventure.</h2>
          </div>
          <p>
            Different paths. Shared curiosity.<br />Where will you leave your first block?
          </p>
        </div>
        <div className='biome-grid'>
          {data.domains.map((domain, index) => (
            <Link
              key={domain.id}
              to={`/projects?domain=${domain.id}`}
              className={`biome-card ${domain.id}`}
            >
              <div className='biome-top'>
                <span className='domain-icon'>
                  <DomainIcon id={domain.id} size={23} />
                </span>
                <span className='biome-index'>BIOME 0{index + 1}</span>
              </div>
              <h3>{domain.biome}</h3>
              <p className='biome-domain'>{domain.name}</p>
              <p>{domain.description}</p>
              <div className='biome-bottom'>
                <span className='slot-indicator' />
                {Math.max(0, domain.capacity - slotsUsed(data.projects, domain.id))} of{' '}
                {domain.capacity}{' '}
                project slots available<span className='pixel-chevron' aria-hidden='true'>›</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
      <section className='section projects-section'>
        <div className='container'>
          <div className='section-heading'>
            <div>
              <Eyebrow>Good ideas need good company</Eyebrow>
              <h2>A few worlds in the making.</h2>
            </div>
            <Link to='/projects' className='button secondary small-button'>View all projects</Link>
          </div>
          {preview && (
            <p className='sample-note'>
              An illustration of what your camp could build. These are sample projects.
            </p>
          )}
          {loading ? <Loading /> : approved.length
            ? (
              <div className='project-grid'>
                {approved.slice(0, 3).map((project) => (
                  <ProjectCard key={project.id} project={project} />
                ))}
              </div>
            )
            : (
              <div className='first-builder panel'>
                <Blocks size={32} />
                <h3>This world is waiting for its first builders.</h3>
                <p>Bring your idea. Your project could be the first one here.</p>
                <Link to='/dashboard' className='button primary'>Register a project</Link>
              </div>
            )}
        </div>
      </section>
      <section className='section container'>
        <div className='section-heading'>
          <div>
            <Eyebrow>From curious to contributor</Eyebrow>
            <h2>
              You don’t need a big idea.<br />Just a starting block.
            </h2>
          </div>
          <Link to='/guide' className='text-link'>
            <BookOpen size={17} /> Read the Starter Quests
          </Link>
        </div>
        <div className='journey-grid'>
          {[
            [
              Github,
              'Find your spawn point',
              'Sign in with GitHub. Explore the domains, find a project, or bring an idea of your own.',
            ],
            [
              Pickaxe,
              'Make something useful',
              'Pick an issue, ask questions, and build alongside people who are learning with you.',
            ],
            [
              GitPullRequest,
              'Leave your mark',
              'Open a pull request. Get feedback, land your first merge, and watch your contribution grow.',
            ],
          ].map(([Icon, title, text], index) => {
            const StepIcon = Icon as typeof Github;
            return (
              <div className='journey-step' key={String(title)}>
                <div className='journey-icon'>
                  <StepIcon size={24} />
                  <span>0{index + 1}</span>
                </div>
                <h3>{String(title)}</h3>
                <p>{String(text)}</p>
              </div>
            );
          })}
        </div>
      </section>
      {mentors.length > 0 && (
        <section className='container mentor-strip'>
          <div>
            <Eyebrow>A little guidance goes a long way</Eyebrow>
            <h3>Build with people in your corner.</h3>
            <p>Domain mentors review proposals and help projects find their footing.</p>
          </div>
          <div className='mentor-list'>
            {mentors.map((mentor) => (
              <Link to={`/contributors/${mentor.username}`} key={mentor.id}>
                <Avatar username={mentor.username} size='large' />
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
          <Eyebrow>Before you dig in</Eyebrow>
          <h2>
            A few things<br />you might wonder.
          </h2>
          <p>There’s room for your questions, too.</p>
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
      <section className='container join-section'>
        <div className='join-pixel' aria-hidden='true'>
          <Blocks size={62} />
        </div>
        <Eyebrow>The world won’t build itself</Eyebrow>
        <h2>
          Got a little curiosity?<br />
          <span>That’s all you need to start.</span>
        </h2>
        <p>Your next project. Your first pull request. Your kind of people.</p>
        <Link to='/dashboard' className='button primary'>
          <Sparkles size={17} /> Find your place in camp
        </Link>
        <span className='join-decoration' aria-hidden='true'>✦</span>
      </section>
    </>
  );
}
