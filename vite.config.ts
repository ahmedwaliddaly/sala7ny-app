import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { sharedDemo } from './scripts/shared-demo.mjs';

// Two pages: index.html (website) and app.html (customer app). `npm run dev` serves both.
// `npm run dev:shared` -> the same, with one demo database for every device on the Wi-Fi (development only).
// `npm run build` -> normal multi-file build for hosting (Vercel/Netlify).
// `npm run build:demo` -> one self-contained HTML file per product, in demo mode (scripts/build-demo.mjs).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'demo' ? [viteSingleFile()] : mode === 'shared' ? [sharedDemo()] : [])],
  // Its own cache, so it can run next to npm run dev.
  ...(mode === 'shared' && { cacheDir: 'node_modules/.vite-shared' }),
  build: mode === 'demo'
    ? { outDir: 'dist-demo', assetsInlineLimit: 100000000, cssCodeSplit: false }
    : { outDir: 'dist', rollupOptions: { input: ['index.html', 'app.html'] } },
}));
