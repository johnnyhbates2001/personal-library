import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Runs worker/index.ts (the /api) and a local D1 inside the dev server, so
    // `npm run dev` is the whole app with HMR. `vite build` emits the client and the
    // Worker together, ready for `wrangler deploy`.
    cloudflare(),
    VitePWA({
      registerType: 'prompt',
      // Registered ourselves in src/components/UpdateToast.tsx.
      injectRegister: false,
      devOptions: { enabled: false },
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      workbox: {
        skipWaiting: false,
        clientsClaim: false,
        // App shell only. The scanner's WASM is large, so it's cached at runtime the
        // first time the camera opens rather than downloaded on every install.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/splash-*.png'],
        navigateFallback: '/index.html',
        // Never let the SPA fallback swallow API calls.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Personal data must never be cached by the service worker: it would be
            // readable by whoever uses the device next, after sign-out.
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.wasm'),
            handler: 'CacheFirst',
            options: { cacheName: 'folio-wasm', expiration: { maxEntries: 4 } },
          },
          {
            // Book covers are public images; keep the ones you've seen for offline use.
            urlPattern: ({ url }) =>
              url.hostname === 'covers.openlibrary.org' || url.hostname.endsWith('books.google.com') || url.hostname.endsWith('googleusercontent.com'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'folio-covers',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      manifest: {
        id: '/',
        name: 'Folio',
        short_name: 'Folio',
        description: 'Your books. Your stories.',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        theme_color: '#F2EBE0',
        background_color: '#F2EBE0',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
