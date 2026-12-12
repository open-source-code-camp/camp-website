export function resolveAppMode(
  mode: string | undefined,
  url: string | undefined,
  key: string | undefined,
  development: boolean,
) {
  const selected = mode || (development ? 'preview' : 'live');
  if (selected !== 'preview' && selected !== 'live') {
    return { preview: false, error: 'Set VITE_APP_MODE to preview or live.' };
  }
  if (selected === 'preview') return { preview: true, error: '' };
  if (!url || !key) {
    return {
      preview: false,
      error:
        'Live mode needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Configure both, or explicitly select preview mode.',
    };
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' &&
      !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))
    ) throw new Error();
  } catch {
    return {
      preview: false,
      error:
        'VITE_SUPABASE_URL must be a valid HTTPS project URL (or a localhost development URL).',
    };
  }
  return { preview: false, error: '' };
}
