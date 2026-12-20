import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` -> normal multi-file build for hosting (Vercel/Netlify).
// `npm run build:demo` -> one self-contained HTML file running in demo mode.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'demo' ? [react(), viteSingleFile()] : [react()],
  build: mode === 'demo'
    ? { outDir: 'dist-demo', assetsInlineLimit: 100000000, cssCodeSplit: false }
    : { outDir: 'dist' },
}));
