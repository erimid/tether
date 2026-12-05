import { defineConfig, devices } from '@playwright/test';
import { WEBGL_ARGS } from './playwright.config';

// Screenshot run (`npm run shots`), kept apart from the smoke test: saves the
// game view at the desktop sizes we check (see tests/shots/shots.spec.ts).
// Serves dist-shots/, a `--mode shots` build: the only built output that
// honours the `?showcase` URL mode (the shipped dist/ ignores it).
const PORT = 4174;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: './tests/shots',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  timeout: 120_000,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: WEBGL_ARGS } } }],
  webServer: {
    command: `npx vite preview --outDir dist-shots --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
