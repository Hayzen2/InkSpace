// Repeats first starts of the library and records when each stage is reached, to find
// out where a slow start waits. A plain database next to it shows whether the storage
// of the whole browser is slow. It checks nothing about speed.
//
//   PERF_STARTS  starts to make, at most 50 for one build and load
//   PERF_LABEL   name of the build and the load, for the result file
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const OUT = process.env.PERF_OUT || 'test-results/perf'
const LABEL = process.env.PERF_LABEL || 'current'
const STARTS = Math.min(Number(process.env.PERF_STARTS) || 10, 50)
const GiB = 1024 ** 3
const STALLED_MS = 5000

test.setTimeout(20 * 60_000)

test('library startup stages', async ({ browser, browserName }, info) => {
  test.skip(os.freemem() < 1.5 * GiB, 'Less than 1.5 GiB of memory is free')
  const { baseURL, viewport, locale } = info.project.use
  const starts: object[] = []
  let stopped = ''
  for (let i = 0; i < STARTS && !stopped; i++) {
    if (os.freemem() < 1 * GiB) {
      stopped = 'less than 1 GiB of memory was free'
      break
    }
    // An empty profile, so the database is created as on a first visit.
    const context = await browser.newContext({ baseURL, viewport, locale })
    const page = await context.newPage()
    await page.addInitScript(() => {
      const stages: Record<string, number> = {}
      const once = (stage: string) => (stages[stage] ??= performance.now())
      let longestPause = 0
      let last = performance.now()
      setInterval(() => {
        longestPause = Math.max(longestPause, performance.now() - last - 20)
        last = performance.now()
      }, 20)
      Object.assign(window, { stages, pause: () => longestPause })
      const open = IDBFactory.prototype.open
      // Seen from outside, so builds without marks of their own compare too.
      IDBFactory.prototype.open = function (name, version) {
        const request =
          version === undefined
            ? open.call(this, name)
            : open.call(this, name, version)
        if (name === 'inkspace-local') {
          once('requested')
          request.addEventListener('blocked', () => once('blocked'))
          request.addEventListener('upgradeneeded', () => once('upgrade'))
          request.addEventListener('success', () => once('open'))
          request.addEventListener('error', () => once('failed'))
        }
        return request
      }
      const getAll = IDBObjectStore.prototype.getAll
      IDBObjectStore.prototype.getAll = function (...args) {
        const request = getAll.apply(this, args)
        if (['entries', 'projects'].includes(this.name))
          request.addEventListener('success', () => once('read'))
        return request
      }
      // Earlier builds list the projects through an index.
      const getAllByIndex = IDBIndex.prototype.getAll
      IDBIndex.prototype.getAll = function (...args) {
        const request = getAllByIndex.apply(this, args)
        if (this.objectStore.name === 'projects')
          request.addEventListener('success', () => once('read'))
        return request
      }
      once('controlRequested')
      const control = open.call(indexedDB, 'startup-control', 1)
      control.onupgradeneeded = () => control.result.createObjectStore('rows')
      control.onsuccess = () => once('controlOpen')
    })
    await page.goto('/')
    const shown = await page
      .getByText('Red Fuji')
      .waitFor({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false)
    const stages = await page.evaluate(() => {
      const w = window as unknown as {
        stages: Record<string, number>
        pause(): number
      }
      const marks = performance
        .getEntriesByType('mark')
        .filter((mark) => mark.name.startsWith('inkspace:library:'))
        .map((mark) => [mark.name.slice(17), Math.round(mark.startTime)])
      return {
        ...w.stages,
        shownBy: performance.now(),
        longestPause: w.pause(),
        marks: Object.fromEntries(marks),
      }
    })
    starts.push({
      ...stages,
      shown,
      stalled: stages.shownBy > STALLED_MS,
      freeGiB: +(os.freemem() / GiB).toFixed(2),
    })
    await context.close()
  }
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(
    path.join(OUT, `startup-${browserName}-${LABEL}-${Date.now()}.json`),
    JSON.stringify({ label: LABEL, browser: browserName, stopped, starts }),
  )
  expect(starts.length).toBeGreaterThan(0)
})
