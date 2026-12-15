import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { markWelcomeGuideSeen } from '../components/FirstVisitGuideModal';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  FileText,
  FolderGit2,
  GitBranch,
  Github,
  GitPullRequest,
  Rocket,
  Tag,
  Trophy,
  ZoomIn,
} from 'lucide-react';
import { External, Modal, PageHeading } from '../components/UI';

const SLOT_PR_SNIPPET = `[slot-allocation] Campus Transit Tracker

## Pull Request Type
- [x] \`slot-allocation\` — Claim this slot and become maintainer

## Labels (Optional — for contributor PRs)
Labels:

## Slot Allocation Proposal (Fill out when claiming a slot)
Thumbnail: https://example.com/project-cover.png
Tech: React, TypeScript, Node.js
Help needed: Accessible timetable UI, GTFS parser tests, and API docs

A real-time campus shuttle tracker with route search, stop notifications, and offline schedule support.`;

const CHALLENGE_PR_SNIPPET = `[challenge-1] Add keyboard shortcuts and ARIA live announcements

## Labels (Optional)
Labels: challenge-1, enhancement

## Summary
- Added Escape/arrow-key navigation across project filters
- Verified Vitest + TypeScript checks pass locally (fixes #14)`;

const handbookSections = [
  { id: 'start-here', label: '1. Sign in & paths' },
  { id: 'find-slots', label: '2. Find open slots' },
  { id: 'slot-allocation-pr', label: '3. Slot-allocation PR' },
  { id: 'find-projects', label: '4. Find projects' },
  { id: 'pr-labels', label: '5. Challenge PR labels' },
  { id: 'microsoft-learn', label: '6. Microsoft Learn' },
  { id: 'tracking', label: '7. Scores & Leaderboard' },
  { id: 'starter-quests', label: '8. Starter quests' },
];

const lessons = [
  {
    title: 'Find your footing on GitHub',
    icon: Github,
    duration: 'Get oriented',
    text:
      'Your GitHub account is your identity in camp. Add a clear profile, explore a public repository, and look for its README, issues, and contribution guide.',
    steps: [
      'Sign in to the camp with your GitHub account.',
      'Explore the files, issues, and pull requests in a public project.',
      'Read the project’s contribution guide and code of conduct.',
    ],
    link: 'https://docs.github.com/en/get-started/start-your-journey/hello-world',
    linkText: 'GitHub’s Hello World guide',
  },
  {
    title: 'Gather your Git essentials',
    icon: GitBranch,
    duration: 'Understand the workflow',
    text:
      'Git records changes. Branches give each improvement a place to grow. A fork is your copy of a repository; a pull request proposes your changes to the original.',
    steps: [
      'Fork a project and clone your fork locally.',
      'Create a branch with a descriptive name.',
      'Make a small change and commit it with a clear message.',
    ],
    link: 'https://docs.github.com/en/get-started/using-git/about-git',
    linkText: 'Learn the Git basics',
  },
  {
    title: 'Make your README welcoming',
    icon: FileText,
    duration: 'Write for the next person',
    text:
      'Good documentation is a real contribution. A useful README explains what the project does, how to run it, and where a new contributor can help.',
    steps: [
      'Use Markdown headings, links, and code blocks.',
      'Check the setup instructions on a fresh checkout.',
      'Explain how someone can report a bug or suggest a change.',
    ],
    link:
      'https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax',
    linkText: 'Markdown on GitHub',
  },
  {
    title: 'Land your first pull request',
    icon: GitPullRequest,
    duration: 'Build something small',
    text:
      'Find a focused issue and check with the maintainer before starting a large change. Make the improvement, test it, and explain what changed and why.',
    steps: [
      'Choose an issue that matches your experience.',
      'Follow the project’s setup and test instructions.',
      'Open a pull request and respond thoughtfully to review feedback.',
    ],
    link:
      'https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests',
    linkText: 'Understand pull requests',
  },
  {
    title: 'Claim a slot or join weekly rounds',
    icon: Rocket,
    duration: 'Phase 1 & Phase 2 workflow',
    text:
      'During Phase 1 (Dec 15–19, 2026), submit a slot-booking PR on an open domain repo. Selected PRs are merged on Dec 20 to grant maintainer access; all other contributors collaborate across the three weekly challenge rounds via standard Pull Requests.',
    steps: [
      'Dec 15–19: Explore domain repos and submit a qualifying slot-booking PR if applying for maintainer access.',
      'Dec 22 – Jan 12: Submit original PRs for Weekly Challenge Rounds 1, 2, and 3 before each weekly deadline.',
      'Follow every repository’s README, CONTRIBUTING guide, and mentor feedback.',
    ],
    link:
      'https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/setting-guidelines-for-repository-contributors',
    linkText: 'Write contribution guidelines',
  },
];

interface ZoomedShot {
  src: string;
  title: string;
  caption: string;
}

function CopySnippetBox({
  title,
  snippet,
  buttonLabel,
}: {
  title: string;
  snippet: string;
  buttonLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
    } catch {
      /* Clipboard fallback skipped safely in restricted browsers. */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className='handbook-code-box'>
      <div className='handbook-code-head'>
        <strong>{title}</strong>
        <button type='button' className='button secondary small-button' onClick={handleCopy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : buttonLabel}
        </button>
      </div>
      <pre>
        <code>{snippet}</code>
      </pre>
    </div>
  );
}

function GuideFigure({
  src,
  title,
  alt,
  caption,
  onZoom,
}: {
  src: string;
  title: string;
  alt: string;
  caption: string;
  onZoom: (shot: ZoomedShot) => void;
}) {
  return (
    <figure className='handbook-figure'>
      <button
        type='button'
        className='handbook-figure-btn'
        aria-label={`Enlarge screenshot: ${title}`}
        onClick={() => onZoom({ src, title, caption })}
      >
        <img src={src} alt={alt} loading='lazy' />
        <span className='handbook-zoom-pill'>
          <ZoomIn size={14} /> Click to zoom
        </span>
      </button>
      <figcaption>
        <strong>{title}:</strong> {caption}
      </figcaption>
    </figure>
  );
}

export function Guide() {
  const [completed, setCompleted] = useState<number[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('oscc-starter-progress') || '[]');
      return Array.isArray(value)
        ? value.filter((x) => Number.isInteger(x) && x >= 0 && x < lessons.length)
        : [];
    } catch {
      return [];
    }
  });
  const [zoomed, setZoomed] = useState<ZoomedShot | null>(null);

  useEffect(() => {
    markWelcomeGuideSeen();
  }, []);

  const toggle = (index: number) => {
    const next = completed.includes(index)
      ? completed.filter((i) => i !== index)
      : [...completed, index];
    setCompleted(next);
    try {
      localStorage.setItem('oscc-starter-progress', JSON.stringify(next));
    } catch { /* Checklist stays usable without persistence. */ }
  };

  return (
    <div className='container page guide-page'>
      <PageHeading
        eyebrow='Complete Camp Handbook'
        title='How Open Source Code Camp 2.0 works.'
        description='Everything from signing in with GitHub, finding open domain slots, opening slot-allocation and labeled challenge PRs, to verifying your Microsoft Learn plan for certificates.'
      >
        <Link to='/projects' className='button primary small-button'>
          <Compass size={16} /> Explore slots &amp; projects
        </Link>
      </PageHeading>

      <nav className='panel handbook-toc' aria-label='Guide sections'>
        {handbookSections.map((sec) => (
          <a href={`#${sec.id}`} key={sec.id} className='handbook-toc-pill'>
            {sec.label}
          </a>
        ))}
      </nav>

      <div className='handbook-stack'>
        <section id='start-here' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 01</span>
            <h2>Sign in with GitHub &amp; choose how you’ll participate</h2>
          </div>
          <p className='handbook-lead'>
            Participation is individual and uses <strong>one personal GitHub account</strong> across
            OSCC 2.0, GitHub pull requests, and Microsoft Learn.
          </p>
          <div className='handbook-two-col'>
            <ol className='handbook-steps'>
              <li>
                Open the site navigation bar and click <strong>GitHub sign in</strong> (or{' '}
                <strong>Start building</strong>) to create your camp profile at{' '}
                <Link to='/dashboard' className='text-link'>My camp</Link>.
              </li>
              <li>
                <strong>Path A — Slot Maintainer (Phase 1: Dec 15 – Dec 19):</strong> Claim an open
                organization slot repository via a <code>slot-allocation</code> PR. Winners get{' '}
                <strong>Maintainer</strong> access on Dec 20 to lead a project in that domain.
              </li>
              <li>
                <strong>Path B — Open-Source Contributor (Phase 2: Dec 22 – Jan 12):</strong> Fork any
                approved slot project or mentor personal repository and submit solutions to the three
                weekly challenges—no slot booking required!
              </li>
            </ol>
            <GuideFigure
              src='/guide/site-home.png'
              title='OSCC Home & Navigation Bar'
              alt='Open Source Code Camp 2.0 home page showing Spawn point, Projects, Starter quests, Resources, Leaderboard, and sign-in action'
              caption='Use the top navbar to explore Projects, Open Slots, Starter quests, Microsoft Learn Resources, Leaderboard, and My camp.'
              onZoom={setZoomed}
            />
          </div>
        </section>

        <section id='find-slots' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 02</span>
            <h2>Where to find open maintainer slots</h2>
          </div>
          <p className='handbook-lead'>
            Open slots live at the top of the{' '}
            <Link to='/projects' className='text-link'>Projects</Link> page (reachable via{' '}
            <strong>View all projects</strong> on Spawn point or by clicking any of the three domain
            worlds).
          </p>
          <div className='handbook-two-col'>
            <ol className='handbook-steps'>
              <li>
                Go to <Link to='/projects' className='text-link'>Projects</Link> and use the domain
                filter tabs (<strong>Web &amp; Game Development</strong>,{' '}
                <strong>CP &amp; DSA</strong>, <strong>AI &amp; Machine Learning</strong>).
              </li>
              <li>
                Look for the <strong>Open maintainer slots</strong> panel directly above the project
                grid showing available repositories like <code>web-dev-slot-3</code>,{' '}
                <code>cp-dsa-slot-3</code>, or <code>ai-ml-slot-3</code>.
              </li>
              <li>
                Click <strong>Open proposal PR on GitHub</strong> on any open slot card to jump
                straight to that slot’s GitHub repository.
              </li>
            </ol>
            <GuideFigure
              src='/guide/site-open-slots.png'
              title='Open Maintainer Slots Strip on /projects'
              alt='Projects page showing domain filters and Open maintainer slots strip above the project directory grid'
              caption='Filter by domain to view open slots for that track and launch directly into the slot repo on GitHub.'
              onZoom={setZoomed}
            />
          </div>
        </section>

        <section id='slot-allocation-pr' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 03</span>
            <h2>How to open a <code>slot-allocation</code> PR (and write labels)</h2>
          </div>
          <p className='handbook-lead'>
            Public fork contributors cannot click GitHub’s right-sidebar <code>Labels</code> menu
            directly—our automated workflow reads your PR description/title and attaches labels for
            you.
          </p>
          <ol className='handbook-steps'>
            <li>
              On the open slot repository in GitHub, click <strong>Fork</strong> (top right), create a
              meaningful commit (such as your starter README/scaffold), and click{' '}
              <strong>Contribute → Open pull request</strong> back into the{' '}
              <code>open-source-code-camp</code> repository.
            </li>
            <li>
              In the PR description template, change <code>- [ ] `slot-allocation`</code> to{' '}
              <strong>
                <code>- [x] `slot-allocation`</code>
              </strong>{' '}
              (or start your PR title with <code>[slot-allocation] Your Project Name</code>). Avoid
              generic titles like <code>Update README.md</code>.
            </li>
            <li>
              Fill out <code>Thumbnail:</code>, <code>Tech:</code>, <code>Help needed:</code>, and
              at least <strong>40 characters</strong> describing what you are building, then click{' '}
              <strong>Create pull request</strong>.
            </li>
            <li>
              Wait a few seconds for the <code>slot-allocation</code> badge (green) to attach
              automatically under <strong>Labels</strong>.
            </li>
          </ol>

          <div className='handbook-callout'>
            <strong>One-slot-PR-per-domain rule:</strong> You may hold at most{' '}
            <strong>one open <code>slot-allocation</code> PR and one booked slot per domain</strong>.
            Opening a second <code>slot-allocation</code> PR in another slot of the same domain
            automatically closes the duplicate, and once your PR is merged you become{' '}
            <strong>Maintainer</strong> while competing slot PRs close.
          </div>

          <CopySnippetBox
            title='Example slot-allocation PR title & body'
            snippet={SLOT_PR_SNIPPET}
            buttonLabel='Copy slot PR template'
          />

          <div className='handbook-figure-grid'>
            <GuideFigure
              src='/guide/github-open-pr-template.png'
              title='1. Filling the GitHub PR Template'
              alt='GitHub Open a pull request form showing - [X] slot-allocation checked and template fields'
              caption='Check - [x] `slot-allocation` and complete the proposal fields before clicking Create pull request.'
              onZoom={setZoomed}
            />
            <GuideFigure
              src='/guide/github-pr-autolabeled.png'
              title='2. Automatic Label Applied on GitHub'
              alt='GitHub PR view showing green slot-allocation label applied and Auto-label Slot Allocation PR check passing'
              caption='Our GitHub Action / webhook applies the `slot-allocation` label (and any matching `Labels:` tags) automatically.'
              onZoom={setZoomed}
            />
            <GuideFigure
              src='/guide/github-pr-list.png'
              title='3. Labeled PR Visible in Repository Queue'
              alt='GitHub Pull requests tab listing the PR with green slot-allocation badge'
              caption='Mentors see your labeled PR immediately both in GitHub Pull requests and inside OSCC Mentor review.'
              onZoom={setZoomed}
            />
          </div>
        </section>

        <section id='find-projects' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 04</span>
            <h2>Where to find approved projects &amp; starter issues</h2>
          </div>
          <p className='handbook-lead'>
            All approved slot projects and mentor repositories appear on{' '}
            <Link to='/projects' className='text-link'>Projects</Link> with search and technology
            filters.
          </p>
          <div className='handbook-two-col'>
            <ol className='handbook-steps'>
              <li>
                Browse <Link to='/projects' className='text-link'>Projects</Link> by domain or filter
                by technology stack (e.g., React, Python, C++).
              </li>
              <li>
                Click any card to open its project detail page showing{' '}
                <strong>Here’s where you can help</strong>, stars, open issues count, and{' '}
                <strong>Recent commits</strong>.
              </li>
              <li>
                Click <strong>Open on GitHub</strong> and read the repo’s <code>README.md</code>,{' '}
                <code>CONTRIBUTING.md</code>, and <strong>Issues</strong> tab before writing code.
              </li>
            </ol>
            <GuideFigure
              src='/guide/site-project-detail.png'
              title='Project Detail View on OSCC'
              alt='OSCC project detail page showing Help needed, technologies, stars, open issues count, and Recent commits'
              caption='Inspect Help needed, open issue counts, and recent commits on OSCC before opening GitHub issues or PRs.'
              onZoom={setZoomed}
            />
          </div>
        </section>

        <section id='pr-labels' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 05</span>
            <h2>How to write labels on regular &amp; weekly challenge PRs</h2>
          </div>
          <p className='handbook-lead'>
            When contributing to any booked slot project or mentor repository with auto-labeling
            enabled, use the PR description or title to tag your PR (e.g.,{' '}
            <code>challenge-1</code>, <code>challenge-2</code>, <code>challenge-3</code>,{' '}
            <code>bug</code>, <code>enhancement</code>).
          </p>
          <div className='handbook-two-col'>
            <div>
              <ol className='handbook-steps'>
                <li>
                  First open the repository’s <strong>Issues → Labels</strong> tab on GitHub to see
                  the exact label names created by the maintainer (only existing repository labels
                  can be auto-applied).
                </li>
                <li>
                  In the PR template’s <strong>Labels</strong> line, add comma-separated label
                  names: <code>Labels: challenge-1, bug</code>.
                </li>
                <li>
                  You can also apply labels with bracket tags at the start of the PR title (
                  <code>[challenge-1] [bug] Fix navigation focus</code>) or checked checkboxes (
                  <code>- [x] challenge-1</code>). Note that <code>test</code> in the example
                  screenshots is just a CI test label—replace it with your repo’s real labels.
                </li>
              </ol>
              <CopySnippetBox
                title='Example contributor / weekly challenge PR'
                snippet={CHALLENGE_PR_SNIPPET}
                buttonLabel='Copy PR labels example'
              />
            </div>
            <GuideFigure
              src='/guide/github-repo-labels.png'
              title='Checking Allowed Labels Under Issues → Labels'
              alt='GitHub repository Issues -> Labels page showing active labels like slot-allocation and descriptions'
              caption='Open Issues → Labels on the target repo to check the exact label names supported by that maintainer.'
              onZoom={setZoomed}
            />
          </div>
        </section>

        <section id='microsoft-learn' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 06</span>
            <h2>Microsoft Learn plans &amp; certificate verification</h2>
          </div>
          <p className='handbook-lead'>
            Completing the <strong>Basic Foundation Plan</strong> on{' '}
            <Link to='/resources' className='text-link'>Resources</Link> is{' '}
            <strong>mandatory</strong> to earn the co-branded{' '}
            <strong>Microsoft Student Ambassadors × ABV-IIITM IEEE Student Branch</strong>{' '}
            Certificate of Appreciation. Optional AI/ML and Web Dev tracks are also available.
          </p>
          <ol className='handbook-steps'>
            <li>
              Visit <Link to='/resources' className='text-link'>Resources</Link> and click{' '}
              <strong>Start plan on Microsoft Learn</strong>. Sign in on Microsoft Learn using your{' '}
              <strong>GitHub account</strong> and accept progress sharing.
            </li>
            <li>
              Finish all milestones until Microsoft Learn displays{' '}
              <em>“Congrats on completing the Open-Source-Code-Camp 2.0 (Basic) plan!”</em>.
            </li>
            <li>
              Submit <strong>either</strong> proof option back on{' '}
              <Link to='/resources' className='text-link'>Resources</Link>:
              <ul className='handbook-sublist'>
                <li>
                  <strong>Option A — Google Drive Screenshot (Best for Plans):</strong> Click your
                  top-right Microsoft Learn profile icon so your <strong>Name &amp; Email</strong>{' '}
                  popup is visible alongside the completion banner, capture a screenshot, upload to
                  Google Drive, set <strong>Anyone with the link (Viewer)</strong>, and paste the{' '}
                  <code>https://drive.google.com/file/d/.../view</code> link.{' '}
                  <em>Drive links stay private to organizers and never show publicly.</em>
                </li>
                <li>
                  <strong>Option B — Microsoft Learn Transcript URL:</strong> Copy your public{' '}
                  <code>https://learn.microsoft.com/en-us/users/&lt;handle&gt;/transcript/&lt;id&gt;</code>{' '}
                  link and paste it into Proof URL.
                </li>
              </ul>
            </li>
            <li>
              Set <strong>Your progress</strong> to <strong>Completed</strong> and click{' '}
              <strong>Save progress</strong>. If an organizer requests a clearer screenshot, check
              the inline <strong>Organizer note</strong> on your plan card and re-submit.
            </li>
          </ol>

          <div className='handbook-figure-grid two-up'>
            <GuideFigure
              src='/guide/ms-learn-profile-proof.jpg'
              title='Option A Step 1: Learn Badge + Open Profile Popup'
              alt='Microsoft Learn completion badge alongside the top-right profile dropdown showing name and redacted email'
              caption='Keep both the "Congrats on completing ... plan!" badge AND your open top-right profile popup visible in one screenshot.'
              onZoom={setZoomed}
            />
            <GuideFigure
              src='/guide/gdrive-share-access.png'
              title='Option A Step 2: Set Drive Access to Anyone with the Link'
              alt='Google Drive sharing modal set to Anyone with the link (Viewer) with Copy link button highlighted'
              caption='Set General access to "Anyone with the link" (Viewer) before clicking Copy link so organizers can verify it.'
              onZoom={setZoomed}
            />
            <GuideFigure
              src='/guide/ms-learn-transcript.png'
              title='Option B: Microsoft Learn Shared Transcript'
              alt='Public Microsoft Learn Transcript page displaying completed modules and learning paths'
              caption='Alternatively, paste your public Microsoft Learn Shared Transcript URL (module & path summary loads automatically for organizers).'
              onZoom={setZoomed}
            />
            <GuideFigure
              src='/guide/site-resources.png'
              title='Step 3: Submit Completed & Proof URL on /resources'
              alt='OSCC Resources page showing Completed selected, Drive Proof URL entered, and Google Drive screenshot detected helper text'
              caption='Verify the green proof-detected confirmation appears before saving, then copy your shareable /contributors/<handle>#resources link.'
              onZoom={setZoomed}
            />
          </div>
        </section>

        <section id='tracking' className='panel handbook-card'>
          <div className='handbook-card-head'>
            <span className='handbook-step-badge'>STEP 07</span>
            <h2>Tracking PRs, mentor quality scores &amp; Leaderboard</h2>
          </div>
          <p className='handbook-lead'>
            Mentors review and score merged PRs on a <strong>0–10 Quality Score</strong> scale for
            correctness, originality, code quality, and adherence to guidelines—so PR quality matters
            far more than raw PR count.
          </p>
          <div className='handbook-figure-grid two-up'>
            <GuideFigure
              src='/guide/site-dashboard.png'
              title='Builder’s Hub (/dashboard)'
              alt='Builder workspace showing 30-day contribution grid, starter inventory badges, open PRs, and Microsoft Learn tracker'
              caption='Monitor PRs awaiting mentor review, merged PR history, badges unlocked, and certificate verification status in My camp.'
              onZoom={setZoomed}
            />
            <GuideFigure
              src='/guide/site-leaderboard.png'
              title='The Builders’ Board (/leaderboard)'
              alt='OSCC Leaderboard ranking contributors by Quality Score, Avg Quality, Merged PRs, Projects, and Camp milestones'
              caption='Leaderboard ranks prioritize mentor Quality Score (0–10 per PR), average quality, and verified merged contributions.'
              onZoom={setZoomed}
            />
          </div>
          <div className='handbook-actions'>
            <Link to='/projects' className='button primary small-button'>
              <FolderGit2 size={15} /> Browse projects &amp; open slots
            </Link>
            <Link to='/resources' className='button secondary small-button'>
              <Award size={15} /> Open Microsoft Learn plans
            </Link>
            <Link to='/leaderboard' className='button secondary small-button'>
              <Trophy size={15} /> View leaderboard
            </Link>
          </div>
        </section>
      </div>

      <section id='starter-quests' className='handbook-quests-head'>
        <p className='eyebrow'>
          <span aria-hidden='true'>■</span> Optional Starter Quests Checklist
        </p>
        <h2>New to Git &amp; GitHub? Practice step-by-step.</h2>
        <p className='lead'>
          These optional Starter Quests help you learn forks, branches, Markdown READMEs, and pull
          requests—participation is never locked behind lessons.
        </p>
      </section>

      <div className='guide-layout'>
        <aside className='panel guide-sidebar'>
          <BookOpen size={26} />
          <h3>Your starter inventory</h3>
          <p>{completed.length} of {lessons.length} quests marked read</p>
          <progress
            value={completed.length}
            max={lessons.length}
            aria-label='Starter quest reading progress'
          />
          {lessons.map((lesson, index) => (
            <a href={`#quest-${index}`} key={lesson.title}>
              <span className={completed.includes(index) ? 'quest-check checked' : 'quest-check'}>
                {completed.includes(index) ? <Check size={13} /> : index + 1}
              </span>
              {lesson.title}
            </a>
          ))}
          <p className='fine-print'>
            This optional reading checklist is saved in this browser. It does not award contribution
            credit.
          </p>
        </aside>
        <div className='quest-list'>
          {lessons.map((lesson, index) => (
            <section
              id={`quest-${index}`}
              className={`panel quest-panel ${completed.includes(index) ? 'quest-complete' : ''}`}
              key={lesson.title}
            >
              <div className='quest-header'>
                <span className='domain-icon'>
                  <lesson.icon size={24} />
                </span>
                <span>
                  QUEST 0{index + 1}
                  <small>{lesson.duration}</small>
                </span>
                {completed.includes(index) && <CheckCircle2 size={21} />}
              </div>
              <h2>{lesson.title}</h2>
              <p>{lesson.text}</p>
              <ul>
                {lesson.steps.map((step) => (
                  <li key={step}>
                    <span aria-hidden='true'>■</span>
                    {step}
                  </li>
                ))}
              </ul>
              <div className='quest-footer'>
                <External href={lesson.link} className='text-link'>
                  <Tag size={14} style={{ display: 'inline', marginRight: '0.3rem', verticalAlign: '-2px' }} />
                  {lesson.linkText}
                </External>
                <button
                  className={completed.includes(index)
                    ? 'button secondary small-button'
                    : 'button primary small-button'}
                  onClick={() => toggle(index)}
                >
                  {completed.includes(index)
                    ? (
                      <>
                        <Check size={16} /> Marked as read
                      </>
                    )
                    : 'Mark as read'}
                </button>
              </div>
            </section>
          ))}
          <div className='panel guide-finish'>
            <h2>Your next quest is out there.</h2>
            <p>You can start contributing whenever you feel ready.</p>
            <Link to='/projects' className='button primary'>Find your first project</Link>
          </div>
        </div>
      </div>

      {zoomed && (
        <Modal title={zoomed.title} onClose={() => setZoomed(null)}>
          <div className='handbook-lightbox'>
            <img src={zoomed.src} alt={zoomed.title} />
            <p className='sync-note'>{zoomed.caption}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
