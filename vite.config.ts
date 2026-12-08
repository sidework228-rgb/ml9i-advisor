import { defineConfig } from 'vite';

// GitHub Pages project sites live under /<repo>/. The deploy workflow sets
// BASE_PATH from actions/configure-pages; locally it defaults to '/'.
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base: base.endsWith('/') ? base : `${base}/`,
  build: { outDir: 'dist', target: 'es2022' },
});
