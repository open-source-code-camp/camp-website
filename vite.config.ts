import { loadEnv } from 'vite';
import { resolveAppMode } from './src/lib/app-mode';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const config = resolveAppMode(
    env.VITE_APP_MODE,
    env.VITE_SUPABASE_URL,
    env.VITE_SUPABASE_ANON_KEY,
    command !== 'build',
  );
  if (command === 'build' && config.error) throw new Error(config.error);
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8787';
  return {
    plugins: [react(), tailwindcss()],
    server: { proxy: { '/api': apiTarget } },
    preview: { proxy: { '/api': apiTarget } },
    test: {
      include: ['src/**/*.test.{ts,tsx}'],
      environment: 'jsdom',
      setupFiles: ['./src/test-setup.ts'],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            supabase: ['@supabase/supabase-js'],
            codemirror: [
              '@uiw/react-codemirror',
              '@codemirror/theme-one-dark',
              '@replit/codemirror-vscode-keymap',
            ],
          },
        },
      },
    },
  };
});
