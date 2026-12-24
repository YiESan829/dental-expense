/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const isCapacitor = process.env.CAPACITOR_BUILD === '1';

export default defineConfig({
  base: isCapacitor ? './' : '/dental-expense/',
  plugins: [
    react(),
    tailwindcss(),
    ...(!isCapacitor
      ? [
          VitePWA({
            registerType: 'autoUpdate',
            includeAssets: ['icon.svg'],
            manifest: {
              name: 'Dental & Household Budget',
              short_name: 'Budget',
              description:
                'Offline-first Goodbudget-style envelope budgeting for Household & Dental with encrypted P2P phone sync',
              theme_color: '#0f766e',
              background_color: '#f8fafc',
              display: 'standalone',
              orientation: 'portrait',
              start_url: '/dental-expense/',
              scope: '/dental-expense/',
              icons: [
                {
                  src: 'icon.svg',
                  sizes: 'any',
                  type: 'image/svg+xml',
                  purpose: 'any maskable',
                },
              ],
            },
            workbox: {
              globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
            },
          }),
        ]
      : []),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
  },
});
