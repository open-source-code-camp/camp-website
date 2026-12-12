import { describe, expect, it } from 'vitest';
import { resolveAppMode } from './app-mode';
describe('explicit preview and live configuration', () => {
  it('defaults local development to isolated preview', () => {
    expect(resolveAppMode(undefined, undefined, undefined, true)).toEqual({
      preview: true,
      error: '',
    });
  });
  it('rejects incomplete production configuration without falling back to demo data', () => {
    for (
      const [url, key] of [[undefined, undefined], ['https://camp.supabase.co', undefined], [
        undefined,
        'public-key',
      ]]
    ) {
      const result = resolveAppMode(undefined, url, key, false);
      expect(result.preview).toBe(false);
      expect(result.error).toContain('Live mode needs');
    }
  });
  it('allows deliberately selected preview builds and configured live builds', () => {
    expect(resolveAppMode('preview', '', '', false).preview).toBe(true);
    expect(resolveAppMode('live', 'https://camp.supabase.co', 'public-key', false)).toEqual({
      preview: false,
      error: '',
    });
    expect(resolveAppMode('live', 'http://localhost:54321', 'public-key', true).error).toBe('');
  });
  it('rejects misspelled modes and unsafe project URLs', () => {
    expect(resolveAppMode('previeww', '', '', true).error).toContain('preview or live');
    for (const url of ['http://example.com', 'garbage', 'javascript:alert(1)']) {
      expect(resolveAppMode('live', url, 'key', false).error).toContain('HTTPS');
    }
  });
});
