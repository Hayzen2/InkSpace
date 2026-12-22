import { defineConfig } from '@playwright/test'

// PLAYWRIGHT_BASE_URL points the suite at an already running app (e.g. the Docker stack) and enables
// tests/stack. Without it, Playwright serves the built dist through `vite preview` and skips tests/stack.
const external = process.env.PLAYWRIGHT_BASE_URL
// The performance and capacity workloads are slow and allocate large canvases, so they only run
// when asked for with PERF=1, never as part of the normal suite.
const perf = process.env.PERF === '1'
// The compatibility check needs an older build running elsewhere, so it only runs when
// COMPAT_BASE_URL points at one.
const compat = !!process.env.COMPAT_BASE_URL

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
    ],
    use: { browserName: name as 'chromium' | 'firefox' | 'webkit' },
  })),
  // Windows and Linux rasterize text differently, so each keeps its own baselines. The Linux set is
  // made in the official Playwright Docker image, which CI also runs in, so the rendering matches.
  snapshotPathTemplate:
    process.platform === 'linux'
      ? '{testDir}/baselines/linux/{arg}{ext}'
      : '{testDir}/baselines/{arg}{ext}',
})
