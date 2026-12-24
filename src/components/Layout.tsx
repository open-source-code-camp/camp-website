import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { CheckCircle2, Github, LogOut, Menu, Pickaxe, RotateCcw, X } from 'lucide-react';
import { useEffect } from 'react';
import { useCamp } from '../context/CampContext';
import {
  FirstVisitGuideModal,
  hasSeenWelcomeGuide,
  markWelcomeGuideSeen,
  shouldAutoShowWelcomeGuide,
} from './FirstVisitGuideModal';
import { CampMark } from './UI';
import type { Role } from '../types';

export function Layout() {
  const {
    preview,
    user,
    role,
    portalView,
    changePreviewRole,
    resetPreview,
    signOut,
    error,
    refresh,
    toast,
    notify,
    data,
  } = useCamp();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const [welcomeOpen, setWelcomeOpen] = useState(
    () =>
      !(user && (role === 'mentor' || role === 'admin')) &&
      shouldAutoShowWelcomeGuide(location.pathname) &&
      !hasSeenWelcomeGuide(),
  );
  const dismissWelcomeGuide = () => {
    markWelcomeGuideSeen();
    setWelcomeOpen(false);
  };
  useEffect(() => {
    setOpen(false);
    if (location.pathname === '/guide') {
      markWelcomeGuideSeen();
      setWelcomeOpen(false);
    }
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [location.pathname, location.hash]);
  return (
    <>
      <header className='site-header'>
        <div className='container header-inner'>
          <Link to='/' className='brand' aria-label='Open Source Code Camp 2.0 home'>
            <CampMark />
            <span>
              OPEN SOURCE<span>
                CODE CAMP <span className='brand-year'>2.0</span>
              </span>
            </span>
          </Link>
          <nav className={open ? 'main-nav is-open' : 'main-nav'} aria-label='Main navigation'>
            {user && role === 'mentor' && portalView === 'mentor'
              ? (
                <>
                  <NavLink to='/projects'>Projects</NavLink>
                  <NavLink to='/dashboard'>My camp</NavLink>
                </>
              )
              : (
                <>
                  <NavLink to='/' end>Spawn point</NavLink>
                  <NavLink to='/projects'>Projects</NavLink>
                  <NavLink to='/challenges'>Challenges</NavLink>
                  <NavLink to='/cp-dsa'>CP &amp; DSA</NavLink>
                  <NavLink to='/guide'>Starter quests</NavLink>
                  <NavLink to='/resources'>Resources</NavLink>
                  <NavLink to='/leaderboard'>Leaderboard</NavLink>
                  {user && <NavLink to='/dashboard'>My camp</NavLink>}
                </>
              )}
          </nav>
          <div className='header-actions'>
            {user
              ? (
                <>
                  <Link className='header-user' to='/dashboard'>
                    <span className='online-square' /> {user.username}
                  </Link>
                  <button
                    className='icon-button'
                    aria-label='Sign out'
                    onClick={() => {
                      void signOut().catch((caught) => notify(caught.message));
                    }}
                  >
                    <LogOut size={17} />
                  </button>
                </>
              )
              : (
                <Link
                  to='/dashboard'
                  className='button header-signin'
                  aria-label={preview ? 'Enter the camp' : 'GitHub sign in'}
                >
                  <Github size={16} />
                  <span>{preview ? 'Enter the camp' : 'GitHub sign in'}</span>
                </Link>
              )}
            <button
              className='icon-button mobile-toggle'
              onClick={() => setOpen(!open)}
              aria-label={open ? 'Close navigation' : 'Open navigation'}
              aria-expanded={open}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {preview && (
        <div className='preview-bar'>
          <div className='container'>
            <span>
              <span className='preview-square' /> Local preview{' '}
              <span className='preview-detail'>— sample projects & activity</span>
            </span>
            {user
              ? (
                <div className='preview-controls'>
                  <label>
                    View as{' '}
                    <select
                      value={role}
                      onChange={(e) => changePreviewRole(e.target.value as Role)}
                    >
                      <option value='participant'>Participant</option>
                      <option value='mentor'>Mentor</option>
                      <option value='admin'>Administrator</option>
                    </select>
                  </label>
                  <button
                    onClick={resetPreview}
                    title='Reset preview data'
                    aria-label='Reset preview data'
                  >
                    <RotateCcw size={14} />
                  </button>
                </div>
              )
              : <Link to='/dashboard'>Try the workspace</Link>}
          </div>
        </div>
      )}
      {error && (
        <div className='container'>
          <div className='error-banner' role='alert'>
            <span>{error}</span>
            <button className='text-link' onClick={() => void refresh()}>Retry connection</button>
          </div>
        </div>
      )}
      <main id='main-content'>
        <Outlet />
      </main>
      <footer className='site-footer'>
        <div className='container footer-main'>
          <div>
            <Link to='/' className='brand'>
              <CampMark small />
              <span>
                OPEN SOURCE<span>
                  CODE CAMP <span className='brand-year'>2.0</span>
                </span>
              </span>
            </Link>
            <p>
              Organized by ABV-IIITM IEEE Student Branch.<br />
              Technical Partner: IEEE MP Section · Platform Partner:{' '}
              <a
                href='https://unstop.com/o/2TWian8?lb=AfsHY9l&utm_medium=Share&utm_source=abviee29576&utm_campaign=Online_coding_challenge'
                target='_blank'
                rel='noopener noreferrer'
                style={{ textDecoration: 'underline' }}
              >
                Unstop
              </a>.<br />
              Dec 15, 2026 – Jan 16, 2027.
            </p>
          </div>
          <div className='footer-links'>
            <Link to='/#announcements'>Announcements</Link>
            <Link to='/projects'>Explore projects</Link>
            <Link to='/cp-dsa'>CP &amp; DSA Arena</Link>
            <Link to='/resources'>Learning resources</Link>
            <Link to='/#schedule'>Schedule &amp; timeline</Link>
            <Link to='/#rewards'>Rewards &amp; Hacksagon</Link>
            <Link to='/#organisers'>Organising team</Link>
            <Link to='/guide'>Contribution guide</Link>
            <Link to='/#faq'>Frequently asked questions</Link>
          </div>
          <div className='footer-note'>
            <Pickaxe size={20} />
            <p>
              Small contributions.<br />
              <strong>Lasting impact.</strong>
            </p>
          </div>
        </div>
        <div className='container footer-bottom'>
          <span>© {new Date().getFullYear()} {data.settings.name}. Organized by ABV-IIITM IEEE Student Branch.</span>
          <span>
            T&amp;C Apply <span aria-hidden='true'>✦</span>
          </span>
        </div>
      </footer>
      {welcomeOpen && <FirstVisitGuideModal onDismiss={dismissWelcomeGuide} />}
      {toast && (
        <div className='toast' role='status'>
          <CheckCircle2 size={18} />
          {toast}
          <button
            className='icon-button'
            aria-label='Dismiss notification'
            onClick={() => notify('')}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}
