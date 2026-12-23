import { defineConfig } from '@playwright/test'

// Points the suite at a running app, such as the Docker stack, and enables
// tests/stack. Without it, Playwright serves the built dist.
const external = process.env.PLAYWRIGHT_BASE_URL
// The performance workloads are slow and allocate large canvases.
const perf = process.env.PERF === '1'
// The compatibility check needs an older build that is already running.
const compat = !!process.env.COMPAT_BASE_URL
// This check needs this build and earlier ones on one origin.
const earlier = !!process.env.EARLIER_BUILDS_URL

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
      ...(perf ? [] : ['**/perf/**']),
      ...(compat ? [] : ['**/compat.spec.ts']),
      ...(earlier ? [] : ['**/earlier-builds.spec.ts']),
    ],
    use: { browserName: name as 'chromium' | 'firefox' | 'webkit' },
  })),
  // Windows and Linux draw text differently, so each has its own baselines. The Linux
  // set must be made in the Playwright Docker image that CI uses.
  snapshotPathTemplate:
    process.platform === 'linux'
      ? '{testDir}/baselines/linux/{arg}{ext}'
      : '{testDir}/baselines/{arg}{ext}',
})
