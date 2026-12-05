import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

// Locally, PLAYWRIGHT_CHROMIUM_PATH can point at an installed Chrome when the
// Playwright browser download is unavailable. CI installs Playwright's own
// Chromium and leaves this unset.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

// CI runners have no GPU. These flags make headless Chromium give the page a
// software (SwiftShader) WebGL context instead of none, so the smoke test can
// check that the game really renders. Shared with playwright.shots.config.ts.
export const WEBGL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export default defineConfig({
  testDir: './tests/smoke',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: WEBGL_ARGS } },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
