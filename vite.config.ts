import { defineConfig } from 'vitest/config';

// GitHub Pages serves the site under /swim-fit-merger/
export default defineConfig({
  base: process.env.BASE_PATH ?? '/swim-fit-merger/',
  build: { target: 'es2020' },
  test: { include: ['tests/**/*.test.ts'] },
});
