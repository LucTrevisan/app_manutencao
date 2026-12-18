import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const API = process.env.VITE_API_TARGET || 'http://localhost:3001';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Manutenção Inteligente — CMMS',
        short_name: 'CMMS',
        description: 'Gestão inteligente da manutenção industrial',
        theme_color: '#1e3a5f',
        background_color: '#f1f4f8',
        display: 'standalone',
        start_url: '/',
        lang: 'pt-BR',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        // Babylon (~8 MB) só é necessário na página de RA: cache sob demanda, não no pré-cache
        globIgnores: ['**/scene-*.js'],
        navigateFallbackDenylist: [/^\/api/, /^\/uploads/],
        runtimeCaching: [
          { urlPattern: /\/assets\/scene-.*\.js$/, handler: 'CacheFirst', options: { cacheName: 'babylon', expiration: { maxEntries: 4 } } },
          // GETs da API: rede primeiro, cache como fallback para uso offline em campo
          { urlPattern: ({ url }) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/events'), handler: 'NetworkFirst', method: 'GET',
            options: { cacheName: 'api-get', networkTimeoutSeconds: 6, expiration: { maxEntries: 300, maxAgeSeconds: 7 * 86400 } } },
          { urlPattern: ({ url }) => url.pathname.startsWith('/uploads/'), handler: 'CacheFirst',
            options: { cacheName: 'uploads', expiration: { maxEntries: 400, maxAgeSeconds: 30 * 86400 } } },
        ],
      },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': { target: API, changeOrigin: true }, '/uploads': { target: API, changeOrigin: true } },
  },
  preview: { proxy: { '/api': API, '/uploads': API } },
  build: {
    // Sem manualChunks: forçar chunks manuais criou dependência circular entre chunks
    // (Babylon usa await em nível de módulo) e travava o carregamento da página de RA.
    // Babylon e jsPDF já ficam isolados pelos import() dinâmicos.
    chunkSizeWarningLimit: 9000,
  },
});
