import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};
const commit = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : 'dev';

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit),
  },
  // three.js alone is ~600 kB minified; one bundle is fine for this game.
  build: { chunkSizeWarningLimit: 1024 },
  test: {
    include: ['tests/rules/**/*.test.ts', 'tests/render/**/*.test.ts', 'tests/input/**/*.test.ts', 'tests/ui/**/*.test.ts'],
  },
});
