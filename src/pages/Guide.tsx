import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  GitBranch,
  Github,
  GitPullRequest,
  Rocket,
} from 'lucide-react';
import { External, PageHeading } from '../components/UI';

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
        eyebrow='An optional starting inventory'
        title='A little learning. A lot of possibility.'
        description='New to open source? These Starter Quests help you find your feet. Jump in anywhere; participation is never locked behind lessons.'
      />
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
                <External href={lesson.link} className='text-link'>{lesson.linkText}</External>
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
    </div>
  );
}
