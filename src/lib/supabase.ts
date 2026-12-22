import { createClient } from '@supabase/supabase-js';
import { resolveAppMode } from './app-mode';
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const mode = resolveAppMode(
  import.meta.env.MODE === 'test' ? 'preview' : import.meta.env.VITE_APP_MODE,
  url,
  key,
  import.meta.env.DEV || import.meta.env.MODE === 'test',
);
export const supabaseUrl = String(url || '').trim();
export const configurationError = mode.error;
export const isLive = !mode.preview;
export const supabase = isLive && !configurationError
  ? createClient(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: false } })
  : null;
