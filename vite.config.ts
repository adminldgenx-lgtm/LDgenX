import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pagePaths, redirects } from './src/lib/pages';

const portalPath = /^\/(espace|admin)(\/|$)/;

export default defineConfig(({ isSsrBuild, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const withPortal = env.LDGENX_PORTAL !== '0';
  if (
    withPortal &&
    (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_PUBLISHABLE_KEY)
  )
    throw new Error(
      'Missing Supabase configuration. Copy .env.example to .env.local.',
    );
  return {
    // Vite's development router remains client-rendered. The production preview
    // serves each route's generated document through the middleware below.
    appType: 'spa',
    define: {
      'import.meta.env.VITE_PORTAL_ENABLED': JSON.stringify(withPortal ? '1' : '0'),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'ldgenx-portal',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            const url = new URL(req.url || '/', 'http://localhost');
            if (portalPath.test(url.pathname))
              req.url = `/portal.html${url.search}`;
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, _res, next) => {
            const url = new URL(req.url || '/', 'http://localhost');
            if (
              portalPath.test(url.pathname) &&
              existsSync(resolve('dist/portal.html'))
            )
              req.url = `/portal.html${url.search}`;
            next();
          });
        },
      },
      {
        name: 'ldgenx-static-pages',
        configurePreviewServer(server) {
          server.middlewares.use(async (req, res, next) => {
            const url = new URL(req.url || '/', 'http://localhost');
            const path = url.pathname.replace(/\/+$/, '') || '/';
            if (redirects[path]) {
              res.statusCode = 301;
              res.setHeader('Location', redirects[path] + url.search);
              res.end();
              return;
            }
            if (pagePaths.includes(path)) {
              req.url = `${path === '/' ? '/index' : path}.html${url.search}`;
              next();
              return;
            }
            if (!path.split('/').pop()?.includes('.')) {
              try {
                res.statusCode = 404;
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(await readFile(resolve('dist/404.html')));
              } catch (error) {
                next(error);
              }
              return;
            }
            next();
          });
        },
      },
    ],
    build: {
      sourcemap: false,
      rollupOptions: isSsrBuild
        ? undefined
        : {
            input: {
              main: resolve('index.html'),
              ...(withPortal && { portal: resolve('portal.html') }),
            },
          },
    },
  };
});
