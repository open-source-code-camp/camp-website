import { Component, type ErrorInfo, type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { CampProvider } from './context/CampContext';
import { Layout } from './components/Layout';
import { CampMark, Empty, Loading } from './components/UI';
import { Home } from './pages/Home';
import { ProjectDetails, Projects } from './pages/Projects';
import { Contributor, Leaderboard } from './pages/Community';
import { Guide } from './pages/Guide';
import { Resources } from './pages/Resources';
import { Admin, Dashboard, Review } from './pages/Workspace';
import { AuthCallback } from './pages/Auth';
import { Diagnostics } from './pages/Diagnostics';
import {
  fetchTestingAccessStatus,
  lockTestingSite,
  onTestingLocked,
  unlockTestingSite,
  waitForBackendHealth,
} from './lib/camp-api';
import { configurationError, isLive } from './lib/supabase';

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Camp rendering failed', error.message, info.componentStack);
  }
  render() {
    return this.state.failed
      ? (
        <div className='container page'>
          <div className='empty-state'>
            <h1>We hit a missing block.</h1>
            <p>Reload the camp to try again. Your saved preview remains in this browser.</p>
            <button className='button primary' onClick={() => location.reload()}>
              Reload the camp
            </button>
          </div>
        </div>
      )
      : this.props.children;
  }
}
function SitePasscodeGate({
  configured,
  bootError,
  onUnlocked,
}: {
  configured: boolean;
  bootError: string;
  onUnlocked: () => void;
}) {
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(bootError);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await unlockTestingSite(passcode);
      if (res.unlocked) onUnlocked();
      else setError('Could not unlock testing access.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Incorrect testing passcode.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className='container page testing-gate-wrap'>
      <div className='panel testing-gate-panel'>
        <div className='brand' style={{ marginBottom: '0.75rem' }}>
          <CampMark />
          <span>
            OPEN SOURCE<span>
              CODE CAMP <span className='brand-year'>2.0</span>
            </span>
          </span>
        </div>
        <h1>
          <Lock size={22} style={{ display: 'inline', verticalAlign: '-3px', marginRight: '0.45rem' }} />
          Testing preview locked
        </h1>
        <p className='form-intro'>
          This deployment is running in <code>testing</code> stage. Enter the Supabase access passcode
          to continue.
        </p>
        {!configured && (
          <div className='notice' style={{ marginBottom: '1rem' }}>
            Set <code>passcode</code> in Supabase table <code>public.camp_access_settings</code>{' '}
            (row <code>id = true</code>) to enable unlocking.
          </div>
        )}
        <form className='stack-form' onSubmit={handleSubmit}>
          <label>
            Testing passcode
            <input
              type='password'
              required
              autoFocus
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder='Enter camp testing passcode'
            />
          </label>
          {error && <div className='form-error' role='alert'>{error}</div>}
          <button className='button primary' disabled={busy || !passcode.trim()} type='submit'>
            {busy ? 'Verifying…' : 'Unlock website'}
          </button>
        </form>
      </div>
    </main>
  );
}

export default function App() {
  const envTesting = String(import.meta.env.VITE_CAMP_STAGE || '').trim().toLowerCase() === 'testing';
  const shouldProbeAccess = import.meta.env.MODE !== 'test' && (envTesting || isLive);
  const [probeEpoch, setProbeEpoch] = useState(0);
  const [wakeAttempt, setWakeAttempt] = useState(0);
  const [backendUnreachable, setBackendUnreachable] = useState('');
  const [gate, setGate] = useState<{
    checking: boolean;
    stage: 'testing' | 'hosted';
    unlocked: boolean;
    configured: boolean;
    error: string;
  }>({
    checking: shouldProbeAccess,
    stage: envTesting ? 'testing' : 'hosted',
    unlocked: !shouldProbeAccess,
    configured: true,
    error: '',
  });

  useEffect(() => {
    if (!shouldProbeAccess) return;
    let active = true;
    const controller = new AbortController();
    setWakeAttempt(0);
    setBackendUnreachable('');
    setGate((current) => ({ ...current, checking: true, error: '' }));

    void (async () => {
      try {
        await waitForBackendHealth({
          signal: controller.signal,
          onRetry: (attempt) => {
            if (active) setWakeAttempt(attempt);
          },
        });
        const res = await fetchTestingAccessStatus(controller.signal);
        if (!active) return;
        setGate({
          checking: false,
          stage: res.stage,
          unlocked: res.unlocked,
          configured: res.configured,
          error: '',
        });
      } catch (caught) {
        if (!active || (caught instanceof DOMException && caught.name === 'AbortError')) return;
        const message = caught instanceof Error
          ? caught.message
          : 'Backend server is not responding yet. Please try again.';
        setBackendUnreachable(message);
        setGate((current) => ({
          ...current,
          checking: false,
          unlocked: false,
          error: message,
        }));
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [shouldProbeAccess, envTesting, probeEpoch]);

  useEffect(() => {
    return onTestingLocked(() => {
      setGate({
        checking: false,
        stage: 'testing',
        unlocked: false,
        configured: true,
        error: 'Session locked. Please re-enter the testing passcode.',
      });
    });
  }, []);

  if (configurationError) {
    return (
      <div className='container page'>
        <div className='panel'>
          <h1>Camp configuration needs attention.</h1>
          <p role='alert'>{configurationError}</p>
          <p>
            Live mode never falls back to sample data. Configure the project and rebuild the app.
          </p>
        </div>
      </div>
    );
  }
  if (gate.checking) {
    if (wakeAttempt > 0) {
      return (
        <main className='container page testing-gate-wrap'>
          <div className='panel testing-gate-panel'>
            <div className='brand' style={{ marginBottom: '0.75rem' }}>
              <CampMark />
              <span>
                OPEN SOURCE<span>
                  CODE CAMP <span className='brand-year'>2.0</span>
                </span>
              </span>
            </div>
            <h1>Waking up camp server…</h1>
            <p className='form-intro'>
              The backend is starting from sleep (first visit on Render free tier can take 20–45
              seconds). Waiting automatically — check #{wakeAttempt}.
            </p>
            <button
              type='button'
              className='button secondary'
              onClick={() => setProbeEpoch((n) => n + 1)}
            >
              Retry immediately
            </button>
          </div>
        </main>
      );
    }
    return <Loading />;
  }
  if (backendUnreachable) {
    return (
      <main className='container page testing-gate-wrap'>
        <div className='panel testing-gate-panel'>
          <div className='brand' style={{ marginBottom: '0.75rem' }}>
            <CampMark />
            <span>
              OPEN SOURCE<span>
                CODE CAMP <span className='brand-year'>2.0</span>
              </span>
            </span>
          </div>
          <h1>Camp backend is waking up</h1>
          <p className='form-intro' role='alert'>{backendUnreachable}</p>
          <div className='form-actions'>
            <button
              type='button'
              className='button primary'
              onClick={() => setProbeEpoch((n) => n + 1)}
            >
              Check backend again
            </button>
            {!envTesting && (
              <button
                type='button'
                className='button secondary'
                onClick={() => {
                  setBackendUnreachable('');
                  setGate((current) => ({ ...current, stage: 'hosted', unlocked: true }));
                }}
              >
                Continue anyway
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }
  if (gate.stage === 'testing' && !gate.unlocked) {
    return (
      <SitePasscodeGate
        configured={gate.configured}
        bootError={gate.error}
        onUnlocked={() =>
          setGate((current) => ({ ...current, unlocked: true, error: '' }))
        }
      />
    );
  }
  return (
    <ErrorBoundary>
      <BrowserRouter>
        {gate.stage === 'testing' && (
          <div className='testing-stage-banner'>
            <div className='container'>
              <span>Testing stage · Unlocked</span>
              <button
                type='button'
                className='text-link'
                onClick={() => {
                  void lockTestingSite().then(() =>
                    setGate((current) => ({ ...current, unlocked: false, error: '' }))
                  );
                }}
              >
                Lock site
              </button>
            </div>
          </div>
        )}
        <a href='#main-content' className='skip-link'>Skip to main content</a>
        <CampProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path='projects' element={<Projects />} />
              <Route path='projects/:id' element={<ProjectDetails />} />
              <Route path='guide' element={<Guide />} />
              <Route path='resources' element={<Resources />} />
              <Route path='leaderboard' element={<Leaderboard />} />
              <Route path='contributors/:username' element={<Contributor />} />
              <Route path='dashboard' element={<Dashboard />} />
              <Route path='review' element={<Review />} />
              <Route path='admin' element={<Admin />} />
              <Route path='auth/callback' element={<AuthCallback />} />
              <Route path='diagnostics' element={<Diagnostics />} />
              <Route path='status' element={<Diagnostics />} />
              <Route
                path='*'
                element={
                  <div className='container page'>
                    <Empty title='You’ve wandered beyond this biome.'>
                      <p>Let’s get you back to camp.</p>
                      <Link to='/' className='button primary'>Return to spawn point</Link>
                    </Empty>
                  </div>
                }
              />
            </Route>
          </Routes>
        </CampProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
