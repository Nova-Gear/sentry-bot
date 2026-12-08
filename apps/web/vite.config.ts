import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

/**
 * Saat `vite dev`, request /api dan /ws diproksikan ke backend Bun di 7683.
 * Dengan begitu frontend selalu memakai origin yang sama (tanpa CORS), dan
 * window Tauri memakai URL yang sama persis dengan build produksi.
 */
const BACKEND = process.env['SENTRY_BOT_HOST']
  ? `http://${process.env['SENTRY_BOT_HOST']}:${process.env['SENTRY_BOT_PORT'] ?? '7683'}`
  : 'http://127.0.0.1:7683';

export default defineConfig({
  plugins: [svelte(), tailwindcss()],
  resolve: {
    alias: {
      // Alias `$lib` dipakai shadcn-svelte untuk path komponen.
      $lib: fileURLToPath(new URL('./src/lib', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: false },
      '/ws': { target: BACKEND.replace('http', 'ws'), ws: true },
    },
  },
});
