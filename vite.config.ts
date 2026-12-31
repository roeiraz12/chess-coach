/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

/** The version shown in About: the commit (Cloudflare gives it; locally from git) and the day. */
function appVersion(): string {
  let sha = process.env.CF_PAGES_COMMIT_SHA ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse HEAD').toString().trim();
    } catch {
      sha = 'dev';
    }
  }
  return `${sha.slice(0, 7)} · ${new Date().toISOString().slice(0, 10)}`;
}

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** `vite preview` sends the isolation headers where public/_headers does, and nowhere else. */
const previewHeaders: Plugin = {
  name: 'preview-headers',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      if (/^\/(lab\/mt|engine)\//.test(req.url ?? '')) {
        for (const [name, value] of Object.entries(isolationHeaders)) res.setHeader(name, value);
      }
      next();
    });
  },
};

// Shell is precached so the app opens offline.
// Engine files are big, so they are cached at runtime (on first use), not precached.
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
  plugins: [
    react(),
    previewHeaders,
    VitePWA({
      // A new version waits; src/appUpdate.ts decides when it takes over.
      registerType: 'prompt',
      includeAssets: ['icons/*.png', 'icons/icon.svg'],
      manifest: {
        name: 'מאמן שחמט',
        short_name: 'מאמן שחמט',
        description: 'ניתוח ואימון שחמט אישי',
        lang: 'he',
        dir: 'rtl',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        background_color: '#f7f4ee',
        theme_color: '#2f5d50',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['engine/**'],
        navigateFallback: '/index.html',
        // The first visit is controlled at once, so the engine it downloads is already cached.
        clientsClaim: true,
        // The isolated lab page must come from the network: the cached index.html has no COOP/COEP.
        // /engine/ has real files to open, not app pages: Stockfish's licence text (About).
        navigateFallbackDenylist: [/^\/lab\/mt\//, /^\/engine\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/engine/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'engine-v19.0.1',
              expiration: { maxEntries: 10 },
            },
          },
        ],
      },
    }),
  ],
  // In dev every page is isolated, so the multi-thread builds can be tried on this computer.
  // The preview (and e2e on it) isolates only what the site does.
  server: { headers: isolationHeaders },
  preview: { headers: {} }, // without this it takes the dev server's headers
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
