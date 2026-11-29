import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e', fullyParallel: true, timeout: 45_000, retries: 0,
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'iphone-se', use: { ...devices['iPhone SE'] } },
    { name: 'iphone-15', use: { ...devices['iPhone 15'] } },
    { name: 'iphone-17-pro-max', use: {
      ...devices['iPhone 15'], viewport: { width: 440, height: 956 },
      screen: { width: 440, height: 956 }, deviceScaleFactor: 3,
    } },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', timeout: 120_000 },
});
