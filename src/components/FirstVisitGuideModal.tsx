import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, CheckCircle2, Compass, GraduationCap, Tag } from 'lucide-react';
import { Eyebrow, Modal } from './UI';

export const GUIDE_SEEN_KEY = 'oscc-guide-first-visit-seen';

export function hasSeenWelcomeGuide(): boolean {
  try {
    return localStorage.getItem(GUIDE_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeGuideSeen(): void {
  try {
    localStorage.setItem(GUIDE_SEEN_KEY, '1');
  } catch {
    /* First-visit dismissal still holds in memory when storage is restricted. */
  }
}

export function shouldAutoShowWelcomeGuide(pathname: string): boolean {
  return pathname === '/';
}

const quickSteps = [
  {
    step: 'Step 01',
    icon: Compass,
    title: 'Find open maintainer slots',
    text: 'Open Projects -> filter by domain -> check the Open maintainer slots strip above the project grid.',
    to: '/guide#find-slots',
  },
  {
    step: 'Step 02',
    icon: CheckCircle2,
    title: 'Submit a slot-allocation PR',
    text: 'Fork a slot repo and check [x] slot-allocation in the PR template (limit: 1 open slot PR per user per domain).',
    to: '/guide#slot-allocation-pr',
  },
  {
    step: 'Step 03',
    icon: Tag,
    title: 'Write Labels: on challenge PRs',
    text: 'Fork PRs use Labels: label1, label2 in the PR body (from the repo Labels tab) so GitHub Actions labels it.',
    to: '/guide#pr-labels',
  },
  {
    step: 'Step 04',
    icon: GraduationCap,
    title: 'Microsoft Learn & certificate',
    text: 'Complete the Basic plan on Resources and submit a public Drive screenshot or Microsoft Learn Transcript URL.',
    to: '/guide#microsoft-learn',
  },
];

export function FirstVisitGuideModal({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Modal
      className='welcome-guide-modal'
      title='Welcome to Open Source Code Camp 2.0'
      onClose={onDismiss}
    >
      <div className='welcome-guide-body'>
        <Eyebrow>First-time visitor guide · Quick walkthrough</Eyebrow>
        <p className='welcome-guide-lead'>
          New here? Follow these four steps from finding an open slot or project to submitting
          auto-labeled PRs and verifying your Microsoft Learn certificate proof.
        </p>

        <div className='welcome-guide-steps'>
          {quickSteps.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.step}
                to={item.to}
                className='welcome-guide-step-card'
                onClick={onDismiss}
              >
                <div className='welcome-guide-step-head'>
                  <span className='handbook-step-badge'>{item.step}</span>
                  <Icon size={15} />
                </div>
                <strong>{item.title}</strong>
                <span>{item.text}</span>
              </Link>
            );
          })}
        </div>

        <div className='welcome-guide-previews'>
          <Link to='/guide#slot-allocation-pr' className='welcome-guide-preview' onClick={onDismiss}>
            <img
              src='/guide/github-pr-autolabeled.png'
              alt='Preview of an auto-labeled slot-allocation Pull Request on GitHub'
              loading='lazy'
            />
            <span>See how slot PRs &amp; labels work</span>
          </Link>
          <Link to='/guide#microsoft-learn' className='welcome-guide-preview' onClick={onDismiss}>
            <img
              src='/guide/ms-learn-profile-proof.jpg'
              alt='Preview of Microsoft Learn completion proof with top-right profile menu'
              loading='lazy'
            />
            <span>See Microsoft Learn proof guide</span>
          </Link>
        </div>

        <div className='form-actions welcome-guide-actions'>
          <button type='button' className='button secondary' onClick={onDismiss}>
            Got it, continue to camp
          </button>
          <Link to='/guide' className='button primary' onClick={onDismiss}>
            <BookOpen size={17} /> Open full illustrated guide <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </Modal>
  );
}
