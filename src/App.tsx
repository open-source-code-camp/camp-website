import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { CampProvider } from './context/CampContext';
import { Layout } from './components/Layout';
import { Empty } from './components/UI';
import { Home } from './pages/Home';
import { ProjectDetails, Projects } from './pages/Projects';
import { Contributor, Leaderboard } from './pages/Community';
import { Guide } from './pages/Guide';
import { Admin, Dashboard, Review } from './pages/Workspace';
import { AuthCallback } from './pages/Auth';
import { Diagnostics } from './pages/Diagnostics';
import { configurationError } from './lib/supabase';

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
export default function App() {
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
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <a href='#main-content' className='skip-link'>Skip to main content</a>
        <CampProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path='projects' element={<Projects />} />
              <Route path='projects/:id' element={<ProjectDetails />} />
              <Route path='guide' element={<Guide />} />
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
