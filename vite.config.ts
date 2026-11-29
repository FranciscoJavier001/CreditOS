import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command }) => ({
  build: {
    rollupOptions: { output: { manualChunks: {
      charts: ['recharts'], validation: ['zod'],
    } } },
  },
  plugins: [
    {
      name: 'creditos-development-csp',
      transformIndexHtml(html) {
        return command === 'serve' ? html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';") : html;
      },
    },
    react(),
    VitePWA({
      registerType: 'prompt', includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'CreditOS', short_name: 'CreditOS', description: 'Controla tu presente. Anticipa tu futuro.',
        lang: 'es-MX', theme_color: '#0b0f15', background_color: '#0b0f15', display: 'standalone',
        start_url: './', scope: './', icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,png,webmanifest}'], cleanupOutdatedCaches: true, clientsClaim: true },
    }),
  ],
}));
