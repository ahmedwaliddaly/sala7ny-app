import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Two pages: index.html (website) and app.html (customer app). `npm run dev` serves both.
// `npm run build` -> normal multi-file build for hosting (Vercel/Netlify).
// `npm run build:demo` -> one self-contained HTML file per product, in demo mode (scripts/build-demo.mjs).
export default defineConfig(({ mode }) => ({
  plugins: mode === 'demo' ? [react(), viteSingleFile()] : [react()],
  build: mode === 'demo'
    ? { outDir: 'dist-demo', assetsInlineLimit: 100000000, cssCodeSplit: false }
    : { outDir: 'dist', rollupOptions: { input: ['index.html', 'app.html'] } },
}));
