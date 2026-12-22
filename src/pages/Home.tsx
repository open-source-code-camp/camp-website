import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ExternalLink,
  FileBadge2,
  Github,
  Home as HomeIcon,
  Megaphone,
  Pin,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { Avatar, CampMark, External, Eyebrow, Loading, ProjectCard, ReadError } from '../components/UI';
import { PixelItem, type PixelItemName } from '../components/PixelItem';
import { StarterInventory } from '../components/StarterInventory';
import { MICROSOFT_LEARN_PLANS } from '../lib/resources';
import { ANNOUNCEMENT_CATEGORY_LABELS, formatDate, safeExternalUrl } from '../lib/rules';
import { useCampRead } from '../lib/use-camp-read';
import type { DomainId } from '../types';
import osccLogo from '../Images/OSCClogo.png';
import studentBranchLogo from '../Images/studentBranchlogo.png';
import ieeeMpSectionLogo from '../Images/ieeeMpsectionlogo.png';
import unstopLogo from '../Images/unstoplogo.png';

const UNSTOP_EVENT_URL =
  'https://unstop.com/o/2TWian8?lb=AfsHY9l&utm_medium=Share&utm_source=abviee29576&utm_campaign=Online_coding_challenge';

const schedulePhases = [
  {
    phase: 'Phase 01 · 6 Days',
    dates: 'Dec 15 – Dec 20, 2026',
    title: 'Registration, PR Slot Booking & Kickoff',
    summary:
      'Explore open-source repositories across all three technical domains and book repository-specific slots through Pull Requests.',
    milestones: [
      {
        date: 'Dec 15',
        detail: 'Official & technical registration open. Domain repositories open for PR slot booking.',
      },
      {
        date: 'Dec 15 – Dec 19',
        detail: 'Submit repository-specific slot-booking Pull Requests in your preferred domains.',
      },
      {
        date: 'Dec 20',
        detail:
          'Official competition kickoff. Qualifying slot-booking PRs are merged and selected contributors receive maintainer access (all other participants use the standard PR workflow).',
      },
    ],
  },
  {
    phase: 'Phase 02 · 3 Weekly Rounds',
    dates: 'Dec 22, 2026 – Jan 12, 2027',
    title: 'Three Weekly Coding Challenges',
    summary:
      'Each week features a dedicated technical problem statement. Submit original solutions as Pull Requests before each round deadline.',
    milestones: [
      {
        date: 'Round 1 · Dec 22 – Dec 29, 2026',
        detail: 'Challenge 1 problem statement released. Build and submit original PRs before deadline.',
      },
      {
        date: 'Round 2 · Dec 29, 2026 – Jan 5, 2027',
        detail: 'Challenge 2 released with new engineering requirements and mentorship review.',
      },
      {
        date: 'Round 3 · Jan 5 – Jan 12, 2027',
        detail: 'Challenge 3 tests implementation, creativity, code quality, and problem-solving.',
      },
    ],
  },
  {
    phase: 'Phase 03 · 4 Days',
    dates: 'Jan 13 – Jan 16, 2027',
    title: 'Final Evaluation & Closing Ceremony',
    summary:
      'Final verification of submissions, leaderboard finalization, and recognition of weekly winners and top contributors.',
    milestones: [
      {
        date: 'Jan 13 – Jan 15',
        detail:
          'Final verification of submissions, Challenge 3 review, quality evaluation, and leaderboard finalization.',
      },
      {
        date: 'Jan 16',
        detail:
          'Official conclusion and closing ceremony, announcement of weekly challenge winners, and recognition of top contributors.',
      },
    ],
  },
];

const rewardsList = [
  {
    icon: Trophy,
    badge: '3 Rounds · 3 Winners',
    title: 'Weekly Challenge Winners',
    description:
      'One winner is selected for each of the three weekly challenge rounds based on submission quality and mentor evaluation.',
  },
  {
    icon: Sparkles,
    badge: 'Flagship Hackathon',
    title: 'Direct Entry to Hacksagon Finals',
    description:
      'Top contributors in each weekly challenge earn direct qualification to the Finals of ABV-IIITM’s flagship hackathon, Hacksagon.',
  },
  {
    icon: HomeIcon,
    badge: 'T&C Apply',
    title: 'Free Stay on Campus',
    description:
      'Eligible participants qualifying for the Hacksagon Finals receive a free stay on campus, subject to applicable terms and conditions.',
  },
  {
    icon: FileBadge2,
    badge: 'Microsoft SA × ABV-IIITM IEEE',
    title: 'Co-branded Certificate of Appreciation',
    description:
      'Eligible contributors receive a co-branded Certificate of Appreciation from Microsoft Student Ambassadors (Microsoft SA) and ABV-IIITM IEEE Student Branch after completing the mandatory Basic Microsoft Learn plan.',
  },
  {
    icon: Award,
    badge: 'Verifiable Portfolio',
    title: 'Open-Source Recognition',
    description:
      'Gain real-world repository experience, technical feedback from maintainers, and a verifiable GitHub contribution record.',
  },
];

const faqs = [
  [
    'Do I need open-source experience?',
    'No. Start with the optional Starter Quests, read each repository’s README and CONTRIBUTING guidelines, and begin with scoped issues. Students from all technical backgrounds are welcome.',
  ],
  [
    'Who is eligible to participate?',
    'Open Source Code Camp 2.0 is open to undergraduate and postgraduate college and university students from all academic branches and specializations. Both inter-college and inter-specialization participation are allowed, and participation is individual using one genuine personal GitHub account.',
  ],
  [
    'How do PR slot booking and maintainer access work?',
    'Registration and domain-specific PR slot booking open on Dec 15, 2026. You can submit slot-booking PRs through Dec 19. Selected PRs are reviewed and merged on Dec 20, granting maintainer access exclusively to selected slot holders. All other registered participants contribute via the standard Pull Request workflow.',
  ],
  [
    'How are weekly challenge submissions evaluated?',
    'Three weekly challenge rounds run from Dec 22, 2026 to Jan 12, 2027. Mentors and organizers evaluate submissions on implementation quality, originality, problem-solving approach, code quality, functionality, performance, and compliance. The number of commits or Pull Requests alone does not determine rankings.',
  ],
  [
    'What are the rules and Hacksagon Finals rewards?',
    'Top contributors in each weekly challenge earn direct entry to the Finals of Hacksagon along with a free stay on campus for eligible qualifiers (T&C Apply). Eligible contributors who complete the mandatory Basic Microsoft Learn plan receive a co-branded Certificate of Appreciation from Microsoft SA and ABV-IIITM IEEE Student Branch. Plagiarism, spam/low-effort PRs, and multi-account usage result in disqualification.',
  ],
  [
    'Do the Starter Quests unlock participation?',
    'They are optional. You can explore projects or contribute right away using the timeline above, and revisit the Starter Quests whenever you need a refresher.',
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
  const announcements = home.data?.announcements || [];
  const board = featured.data?.items || [];
  const itemForDomain = (id: DomainId): PixelItemName =>
    id === 'web-dev' ? 'table' : id === 'cp-dsa' ? 'sword' : 'potion';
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
              <CampMark small />
              OPEN SOURCE CODE CAMP{' '}
              <span className='edition-year'>2.0 · DEC 15, 2026 – JAN 16, 2027</span>
            </div>
            <h1>
              Small blocks.<br />
              <span>
                <em>Big</em> possibilities.
              </span>
            </h1>
            <p>
              Organized by <strong>ABV-IIITM IEEE Student Branch</strong>. Contribute across three
              technical domains, tackle three weekly challenges, book PR slots, and qualify for the
              Finals of Hacksagon.
            </p>
            <div className='hero-buttons'>
              <Link to='/projects' className='button primary'>
                <PixelItem name='compass' size={23} />Explore projects
              </Link>
              <Link to='/dashboard' className='button secondary'>
                <PixelItem name='pickaxe' size={23} />Start building
              </Link>
              <Link to='/guide' className='button secondary'>
                <BookOpen size={18} />Participant guide
              </Link>
            </div>
            <div className='hero-caption'>
              <span>
                <Check size={14} />Open to UG &amp; PG students
              </span>
              <span>
                <Check size={14} />Inter-college &amp; all branches
              </span>
              <span>
                <Github size={14} />Individual GitHub workflow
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
              <span className='camp-window-brand'>
                <img src={osccLogo} alt='' className='window-oscc-logo' /> THE OVERWORLD
              </span>
              <span>CODE CAMP 2.0</span>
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
          <span>DEC 15, 2026 – JAN 16, 2027 · ABV-IIITM IEEE STUDENT BRANCH</span>
          <div>
            <span>
              <b>03</b> technical domains
            </span>
            <span>
              <b>03</b> weekly rounds
            </span>
            <span>
              <b>{capacity}</b> project slots
            </span>
            <span>
              <PixelItem name='book' size={19} />Hacksagon Finals pathway
            </span>
          </div>
          <a href='#biomes' className='scroll-cue' aria-label='Explore the domains'>
            <ChevronDown size={18} />
          </a>
        </div>
      </section>

      <section className='section container announcements-section' id='announcements'>
        <div className='section-heading'>
          <div>
            <Eyebrow>Live camp bulletin</Eyebrow>
            <h2>Program announcements.</h2>
            <p className='section-heading-note'>
              Official kickoff updates, weekly challenge releases, and deadline reminders from the organizing team.
            </p>
          </div>
          <span className='announcement-count-pill'>
            <Megaphone size={14} />{' '}
            {announcements.length === 1 ? '1 active notice' : `${announcements.length} active notices`}
          </span>
        </div>
        {announcements.length > 0
          ? (
            <div className='announcements-grid'>
              {announcements.map((item) => {
                const safeHref = item.link_url && safeExternalUrl(item.link_url) ? item.link_url : '';
                return (
                  <div
                    className={`panel announcement-card${item.pinned ? ' announcement-card-pinned' : ''}`}
                    key={item.id}
                  >
                    <div className='announcement-card-top'>
                      <div className='announcement-badges'>
                        <span className={`announcement-category cat-${item.category}`}>
                          {ANNOUNCEMENT_CATEGORY_LABELS[item.category] || 'Update'}
                        </span>
                        {item.pinned && (
                          <span className='announcement-pinned-pill'>
                            <Pin size={12} /> Pinned
                          </span>
                        )}
                      </div>
                      <span className='announcement-date'>{formatDate(item.created_at)}</span>
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.body}</p>
                    {safeHref && (
                      <div className='announcement-card-actions'>
                        <External href={safeHref} className='button secondary small-button'>
                          <ExternalLink size={14} /> {item.link_label || 'Open announcement link'}
                        </External>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
          : (
            <div className='panel announcement-empty'>
              <Megaphone size={20} />
              <div>
                <strong>No announcements posted yet.</strong>
                <p>
                  Round kickoffs, rule reminders, and important camp notices shared by organizers will appear here.
                </p>
              </div>
            </div>
          )}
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
            const isCpTrack = domain.id === 'cp-dsa';
            return (
              <Link
                key={domain.id}
                to={isCpTrack ? '/cp-dsa' : `/projects?domain=${domain.id}`}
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
                    : domain.id === 'cp-dsa'
                    ? ['sword', 'apple', 'compass']
                    : ['potion', 'book', 'diamond']).map((item) => (
                      <PixelItem key={item} name={item as PixelItemName} size={22} />
                    ))}
                </div>
                <div className='biome-bottom'>
                  <span className='slot-indicator' />
                  {isCpTrack
                    ? 'Coding Arena · Weekly problems & marks'
                    : `${home.data ? Math.max(0, domain.capacity - used) : '—'} of ${domain.capacity} project slots available`}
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
              <p className='section-heading-note'>
                To see the open slots, click <strong>View all projects</strong>.
              </p>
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
            <BookOpen size={17} />Read the Camp Guide &amp; Starter Quests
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

      <section className='section container' id='schedule'>
        <div className='section-heading'>
          <div>
            <Eyebrow>Competition timeline &amp; structure</Eyebrow>
            <h2>Dec 15, 2026 – Jan 16, 2027 schedule.</h2>
            <p className='section-heading-note'>
              Three major phases, three technical domains, and three weekly coding challenge rounds.
            </p>
          </div>
          <div className='schedule-summary-pills' aria-label='Competition overview'>
            <span>
              <Calendar size={14} /> Dec 15 – Jan 16
            </span>
            <span>3 Domains</span>
            <span>3 Weekly Rounds</span>
          </div>
        </div>
        <div className='schedule-grid'>
          {schedulePhases.map((phase) => (
            <div className='panel schedule-card' key={phase.title}>
              <div className='schedule-card-head'>
                <span className='schedule-badge'>{phase.phase}</span>
                <span className='schedule-dates'>{phase.dates}</span>
              </div>
              <h3>{phase.title}</h3>
              <p className='schedule-summary'>{phase.summary}</p>
              <ul className='schedule-milestones'>
                {phase.milestones.map((item) => (
                  <li key={item.date}>
                    <strong>{item.date}</strong>
                    <span>{item.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className='section rewards-section' id='rewards'>
        <div className='container'>
          <div className='section-heading'>
            <div>
              <Eyebrow>Rewards &amp; recognition</Eyebrow>
              <h2>Earn weekly wins, certificates &amp; Hacksagon Finals.</h2>
              <p className='section-heading-note'>
                Submissions are evaluated on technical quality, originality, and problem solving—not
                PR count alone.
              </p>
            </div>
            <span className='tc-badge'>T&amp;C Apply</span>
          </div>
          <div className='rewards-grid'>
            {rewardsList.map((reward) => (
              <div className='panel reward-card' key={reward.title}>
                <div className='reward-card-top'>
                  <span className='domain-icon'>
                    <reward.icon size={22} />
                  </span>
                  <span className='reward-badge'>{reward.badge}</span>
                </div>
                <h3>{reward.title}</h3>
                <p>{reward.description}</p>
              </div>
            ))}
          </div>
          <div className='criteria-strip'>
            <div className='panel criteria-card'>
              <h3>
                <Users size={18} /> Eligibility criteria
              </h3>
              <ul>
                <li>Open to undergraduate &amp; postgraduate college/university students.</li>
                <li>Inter-college and inter-specialization participation are allowed.</li>
                <li>Individual participation via one genuine personal GitHub account.</li>
                <li>Registration through the official competition portal is mandatory.</li>
              </ul>
            </div>
            <div className='panel criteria-card'>
              <h3>
                <ShieldCheck size={18} /> Evaluation &amp; rules at a glance
              </h3>
              <ul>
                <li>
                  Judged on implementation quality, originality, problem-solving, code quality,
                  functionality, performance &amp; compliance.
                </li>
                <li>Original work only — plagiarism, spam, or trivial PRs lead to disqualification.</li>
                <li>
                  Maintainer access is granted only via Dec 20 slot selection; others use standard PRs.
                </li>
                <li>
                  Mentor and organizing committee decisions on verification &amp; awards are final
                  (T&amp;C Apply).
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className='section container' id='organisers'>
        <div className='section-heading'>
          <div>
            <Eyebrow>Behind Open Source Code Camp 2.0</Eyebrow>
            <h2>Organising team &amp; partners.</h2>
          </div>
          <div className='organiser-oscc-pill'>
            <img src={osccLogo} alt='Open Source Code Camp 2.0 logo' />
            <span>Open Source Code Camp 2.0</span>
          </div>
        </div>
        <div className='partners-grid'>
          <div className='panel partner-card'>
            <span className='partner-role'>Organising Team</span>
            <div className='partner-logo-plate'>
              <img
                src={studentBranchLogo}
                alt='ABV-IIITM IEEE Student Branch logo'
              />
            </div>
            <h3>ABV-IIITM IEEE Student Branch</h3>
            <p>
              Organizing body for Open Source Code Camp 2.0 and ABV-IIITM’s flagship hackathon,
              Hacksagon.
            </p>
          </div>
          <div className='panel partner-card'>
            <span className='partner-role'>Technical Partner</span>
            <div className='partner-logo-plate'>
              <img
                src={ieeeMpSectionLogo}
                alt='IEEE Madhya Pradesh Section logo'
              />
            </div>
            <h3>IEEE MP Section</h3>
            <p>
              Official Technical Partner supporting Open Source Code Camp 2.0 across the IEEE
              Madhya Pradesh Section community.
            </p>
          </div>
          <div className='panel partner-card'>
            <span className='partner-role'>Platform Partner</span>
            <a
              href={UNSTOP_EVENT_URL}
              target='_blank'
              rel='noopener noreferrer'
              className='partner-logo-plate partner-logo-link'
              aria-label='Open Source Code Camp 2.0 on Unstop'
            >
              <img
                src={unstopLogo}
                alt='Unstop logo'
              />
            </a>
            <h3>Unstop</h3>
            <p>
              Official Platform Partner hosting event registration and opportunity listings for
              Open Source Code Camp 2.0.
            </p>
            <External href={UNSTOP_EVENT_URL} className='button secondary small-button'>
              Open on Unstop
            </External>
          </div>
        </div>
      </section>

      <section className='section container' id='resources'>
        <div className='section-heading'>
          <div>
            <Eyebrow>Microsoft Learn Plans</Eyebrow>
            <h2>Individual learning resources &amp; certificate plan.</h2>
            <p className='section-heading-note'>
              Sign in with GitHub on OSCC and on Microsoft Learn to track and share your progress.
              Completing the <strong>Basic Foundation Plan</strong> is mandatory for your certificate.
            </p>
          </div>
          <Link to='/resources' className='button secondary small-button'>
            <BookOpen size={15} /> Open resources &amp; tracker
          </Link>
        </div>
        <div className='resources-grid'>
          {MICROSOFT_LEARN_PLANS.map((plan) => (
            <div
              className={`panel resource-card ${plan.mandatory ? 'resource-card-mandatory' : ''}`}
              key={plan.id}
            >
              <div className='resource-card-head'>
                <span className={plan.mandatory ? 'mandatory-pill' : 'track-pill'}>
                  {plan.mandatory ? 'Mandatory for Certificate' : plan.trackLabel}
                </span>
              </div>
              <h3>{plan.title}</h3>
              <p className='resource-card-desc'>{plan.description}</p>
              <div className='resource-card-links'>
                <External href={plan.url} className='button secondary small-button'>
                  <ExternalLink size={15} /> Launch on Microsoft Learn
                </External>
              </div>
            </div>
          ))}
        </div>
      </section>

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
