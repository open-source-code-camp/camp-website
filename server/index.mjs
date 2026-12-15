import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createCampHandler } from './handler.mjs';

const appRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

function loadLocalEnv() {
  const dirs = [...new Set([appRoot, process.cwd()])];
  for (const dir of dirs) {
    for (const filename of ['.env.local', '.env']) {
      const file = resolve(dir, filename);
      if (!existsSync(file)) continue;
      try {
        process.loadEnvFile(file);
      } catch (error) {
        console.warn(`Could not load ${file}:`, error instanceof Error ? error.message : error);
      }
    }
  }
}

loadLocalEnv();

const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const port = Math.max(1, Number(process.env.PORT) || 8787);
const distDir = resolve(appRoot, 'dist');
const serveStatic = process.env.SERVE_STATIC === 'true' ||
  (process.env.SERVE_STATIC !== 'false' && existsSync(join(distDir, 'index.html')));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};

const handleApi = createCampHandler({
  env: process.env,
  autoSync: process.env.AUTO_SYNC !== 'false',
});

function serveDistFile(pathname, method, res) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const target = resolve(distDir, `.${cleanPath}`);
  const insideDist = target === distDir || target.startsWith(`${distDir}/`);
  const filePath = insideDist && existsSync(target) && statSync(target).isFile()
    ? target
    : join(distDir, 'index.html');
  const ext = extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const assetsDir = join(distDir, 'assets');
  const cacheControl = filePath.startsWith(assetsDir)
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=0, must-revalidate';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  });
  res.end(method === 'HEAD' ? undefined : readFileSync(filePath));
}

const server = createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || `${host}:${port}`}`);
  if (reqUrl.pathname.startsWith('/api/')) {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(key, value);
      else if (Array.isArray(value)) headers.set(key, value.join(', '));
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const request = new Request(reqUrl.toString(), {
      method: req.method,
      headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: hasBody ? 'half' : undefined,
      signal: controller.signal,
    });
    const response = await handleApi(request, process.env);
    if (res.writableEnded || res.destroyed) return;
    res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
    return;
  }

  if (serveStatic && (req.method === 'GET' || req.method === 'HEAD')) {
    serveDistFile(reqUrl.pathname, req.method, res);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'Not found.' }));
});

server.listen(port, host, () => {
  const hasUrl = Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const hasAnon = Boolean(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY);
  const hasService = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  console.log(
    `Camp caching backend listening on http://${host}:${port} (env: url=${hasUrl}, anon=${hasAnon}, serviceRole=${hasService})`,
  );
  handleApi.startAutoSync?.();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    handleApi.stopAutoSync?.();
    server.close(() => process.exit(0));
  });
}
