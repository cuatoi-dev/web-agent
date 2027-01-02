import { defineConfig } from '@playwright/test';

const ENV = process.env.E2E_ENV ?? 'mock';
const LOCAL = ENV === 'local';
const MOCK = ENV === 'mock';
const DEMO = ENV === 'demo';
const BASE_URL_OVERRIDE = process.env.E2E_BASE_URL;
const USE_LOCAL_SERVER = (LOCAL || MOCK) && !BASE_URL_OVERRIDE;

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  fullyParallel: false,
  testMatch: DEMO ? '**/*.demo.spec.ts' : LOCAL ? '**/gallery-capture.mock.spec.ts' : '**/*.mock.spec.ts',
  testIgnore: undefined,
  use: {
    headless: true,
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
    baseURL: BASE_URL_OVERRIDE ?? (USE_LOCAL_SERVER
      ? 'http://localhost:10031/public/web-agent-docs/'
      : 'http://localhost:28780/public/web-agent-docs/'),
  },
  webServer: USE_LOCAL_SERVER
    ? {
        command: 'pnpm dev',
        url: 'http://localhost:10031/public/web-agent-docs/',
        reuseExistingServer: true,
        // predev copies about 175 MB of speech files; the first run downloads them.
        timeout: 300_000,
        ignoreHTTPSErrors: true,
      }
    : undefined,
  reporter: [['list']],
});
