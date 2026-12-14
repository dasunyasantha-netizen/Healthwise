import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
    const isProduction = mode === 'production';
    const base = isProduction ? '/healthwise/' : '/';

    return {
        base,
        server: {
            port: 3700,
            host: '0.0.0.0',
            // index.html loads /pickiti/display.js from the page's own origin (live, staging).
            // In development that file comes from SysWise on port 3100; if SysWise is not
            // running the request just fails and the app still opens.
            proxy: {
                '/pickiti/display.js': { target: 'http://localhost:3100', changeOrigin: true },
            },
        },
        plugins: [
            react(),
            VitePWA({
                registerType: 'autoUpdate',
                strategies: 'generateSW',
                includeAssets: ['icon-192.svg'],
                manifest: {
                    name: 'HealthWise',
                    short_name: 'HealthWise',
                    description: 'Personal health tracker for workouts, meals, fasting, habits, and body measurements.',
                    theme_color: '#0073ea',
                    background_color: '#f8fafc',
                    display: 'standalone',
                    orientation: 'any',
                    start_url: isProduction ? '/healthwise/' : '/',
                    scope: isProduction ? '/healthwise/' : '/',
                    icons: [
                        {
                            src: 'icon-192.svg',
                            sizes: '192x192',
                            type: 'image/svg+xml',
                            purpose: 'any maskable',
                        },
                        {
                            src: 'icon-192.svg',
                            sizes: '512x512',
                            type: 'image/svg+xml',
                            purpose: 'any maskable',
                        },
                    ],
                },
                workbox: {
                    globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
                    cleanupOutdatedCaches: true,
                    clientsClaim: true,
                    skipWaiting: true,
                },
            }),
        ],
        resolve: {
            alias: {
                '@': path.resolve(__dirname, '.'),
            }
        }
    };
});
