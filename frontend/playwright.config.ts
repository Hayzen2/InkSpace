import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  workers: 2,
  timeout: 60000,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
  },
  projects: ['chromium', 'firefox', 'webkit'].map((name) => ({
    name,
    testIgnore: name === 'chromium' ? [] : ['**/visual.spec.ts'],
    use: { browserName: name as 'chromium' | 'firefox' | 'webkit' },
  })),
  snapshotPathTemplate: '{testDir}/baselines/{arg}{ext}',
})
