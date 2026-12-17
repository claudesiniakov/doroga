import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import { createCbrRateService } from './server/cbr-rate.mjs';

const proxy = {
  '/api/records': 'http://127.0.0.1:8094',
  '/api/leaderboard': 'http://127.0.0.1:8094',
  '/api/config': 'http://127.0.0.1:8094',
  '/api/runs': 'http://127.0.0.1:8094',
};

function cbrRateMiddlewarePlugin(): Plugin {
  const cbr = createCbrRateService();
  const attach = (middlewares: { use: (route: string, fn: (req: any, res: any, next: () => void) => void) => void }) => {
    middlewares.use('/api/cbr-rate', (req, res, next) => {
      if (req.method !== 'GET') { next(); return; }
      void cbr.getRate().then((info) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(info));
      }).catch(() => {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: 'cbr_error' }));
      });
    });
    // Rewrite /leaderboard -> /leaderboard.html in Vite dev & preview
    middlewares.use((req, _res, next) => {
      const url = req.url || '';
      if (url === '/leaderboard' || url === '/leaderboard/' || url.startsWith('/leaderboard?')) {
        req.url = url.replace(/^\/leaderboard\/?/, '/leaderboard.html');
      }
      next();
    });
  };
  return {
    name: 'doroga-dev-middleware',
    configureServer(server) { attach(server.middlewares); },
    configurePreviewServer(server) { attach(server.middlewares); },
  };
}

function revision() {
  try {
    const stamped = readFileSync(new URL('./revision.txt', import.meta.url), 'utf8').trim();
    if (/^[0-9a-f]{7,40}$/.test(stamped)) return stamped.slice(0, 7);
  } catch { /* файла нет */ }
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

const rev = revision();

export default defineConfig({
  base: './',
  define: {
    __BUILD_REV__: JSON.stringify(rev),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    cbrRateMiddlewarePlugin(),
    {
      name: 'emit-build-info',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build.txt', source: rev });
      },
    },
  ],
  server: { port: 5188, proxy },
  preview: { port: 4188, proxy },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        main: 'index.html',
        leaderboard: 'leaderboard.html',
      },
    },
  },
});
