import { defineConfig } from '@playwright/test'

// PLAYWRIGHT_BASE_URL points the suite at an already running app (e.g. the Docker stack) and enables
// tests/stack. Without it, Playwright serves the built dist through `vite preview` and skips tests/stack.
const external = process.env.PLAYWRIGHT_BASE_URL

export default defineConfig({
  testDir: 'tests',
  workers: 2,
  timeout: 60000,
  use: {
    baseURL: external || 'http://127.0.0.1:4173',
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  webServer: external
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --strictPort',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: true,
      },
  projects: ['chromium', 'firefox', 'webkit'].map((name) => ({
    name,
    testIgnore: [
      ...(name === 'chromium' ? [] : ['**/visual.spec.ts']),
      ...(external ? [] : ['**/stack/**']),
    ],
    use: { browserName: name as 'chromium' | 'firefox' | 'webkit' },
  })),
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
})
