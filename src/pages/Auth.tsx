import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Empty, Loading } from '../components/UI';

export function AuthCallback() {
  const navigate = useNavigate(), started = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    if (params.get('error')) {
      setError(
        params.get('error_description') || 'GitHub sign-in was cancelled. You can try again.',
      );
      return;
    }
    if (!supabase || !code) {
      setError('This sign-in link is incomplete or expired. Please start again from the camp.');
      return;
    }
    void supabase.auth.exchangeCodeForSession(code).then(({ data, error: authError }) => {
      if (authError) {
        setError(authError.message);
        return;
      }
      const openModal = params.get('open');
      if (params.get('issue_scope') === '1' && data?.session?.provider_token) {
        try {
          sessionStorage.setItem('oscc-gh-issue-token', data.session.provider_token);
          sessionStorage.setItem('oscc-gh-issue-scope', '1');
        } catch { /* Ignore storage quota failures. */ }
      }
      const target = openModal === 'add-mentor-repo'
        ? '/dashboard?open=add-mentor-repo'
        : '/dashboard';
      navigate(target, { replace: true });
    });
  }, [navigate]);
  return (
    <div className='container page'>
      {error
        ? (
          <Empty title='Let’s try that sign-in again.'>
            <p role='alert'>{error}</p>
            <Link to='/dashboard' className='button primary'>Return to sign in</Link>
          </Empty>
        )
        : <Loading />}
    </div>
  );
}
