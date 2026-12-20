import { defineConfig } from '@playwright/test';

const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  '/home/healer/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  use: {
    baseURL: 'http://127.0.0.1:5179',
    launchOptions: {
      executablePath,
      args: ['--disable-crash-reporter', '--no-sandbox'],
      env: {
        ...process.env,
        XDG_CONFIG_HOME: '/tmp/chromium-config',
        XDG_CACHE_HOME: '/tmp/chromium-cache',
      },
    },
  },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5179 --strictPort',
    url: 'http://127.0.0.1:5179',
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
