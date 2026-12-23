// Builds each product as one self-contained HTML file. The single-file plugin can only inline one page per build.
import { build } from 'vite';

for (const [i, page] of ['index.html', 'app.html'].entries()) {
  await build({ mode: 'demo', build: { emptyOutDir: i === 0, rollupOptions: { input: page } } });
}
