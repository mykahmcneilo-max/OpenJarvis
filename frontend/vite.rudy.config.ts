import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// RUDY Command (2026-12-13): a lean, separate app (chat + 3D island) served by the RUDY server at /app/.
// Built on its own so it starts fast: no OpenJarvis pages, no PWA, only the assets it uses (rudy-public/).
export default defineConfig({
  base: '/app/',
  publicDir: 'rudy-public',
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  build: {
    outDir: '../src/openjarvis/rudy/app',
    emptyOutDir: true,
    target: ['es2022', 'edge110', 'chrome110'],
    rolldownOptions: { input: path.resolve(import.meta.dirname, 'rudy.html') },
  },
  server: { port: 5180, proxy: { '/api': 'http://127.0.0.1:8765' } },
});
