// Summarizes the JSON written by tests/perf/engine.spec.ts.
//
//   node tests/perf/summarize.mjs <results-dir> [<reference-dir>]
//
// For every workload, browser, mode and flag it reports the median of each
// metric across runs, its coefficient of variation (CV) and the noise
// threshold N = max(10 %, 2 × CV). With a reference directory (the baseline
// build) it also compares the metrics both builds produce. For the capacity
// workload it reports the largest safe step per browser and the proposed
// B_max. Writes summary.json into the results directory.
import fs from 'node:fs'
import path from 'node:path'

const [dir, refDir] = process.argv.slice(2)
if (!dir) {
  console.error('usage: node tests/perf/summarize.mjs <dir> [<reference-dir>]')
  process.exit(1)
}
const MiB = 1024 * 1024
const GiB = 1024 * MiB
const CEILING = GiB

const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!s.length) return null
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const quantile = (xs, q) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b)
  if (!s.length) return null
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}
const cv = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x))
  if (s.length < 2) return null
  const mean = s.reduce((a, b) => a + b, 0) / s.length
  if (mean === 0) return 0
  const sd = Math.sqrt(
    s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length - 1),
  )
  return sd / mean
}

// Metrics both builds produce, used for baseline comparisons. Composite
// timing exists only in builds that publish it and is compared between
// incremental and forced-full runs of the same build instead.
const SHARED = [
  'frameMedian',
  'frameP95',
  'framesOver33',
  'longTaskMs',
  'strokeEndMs',
  'compositedPixels',
  'encodes',
]

function perRun(r) {
  const iv = r.intervals ?? []
  return {
    frameMedian: median(iv),
    frameP95: quantile(iv, 0.95),
    framesOver33: iv.filter((x) => x > 33.4).length,
    longTaskMs: r.longTaskSupported ? r.longTaskMs : null,
    compositeMedian: r.composites?.length ? median(r.composites) : null,
    compositeMs: r.composites?.length ? r.compositeMs : null,
    busyUnionMs: r.busyUnionMs,
    strokeEndMs: r.strokeEndMs,
    compositedPixels: r.mode === 'counting' ? r.compositedPixels : null,
    encodes: r.mode === 'counting' ? r.encodes : null,
    heapAfterGcMb: r.heapAfterGcMb,
  }
}

function load(d) {
  const groups = {}
  const w5 = {}
  for (const f of fs.readdirSync(d).filter((f) => f.endsWith('.json'))) {
    if (f === 'summary.json') continue
    const r = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))
    const browser = r.env?.browser ?? 'unknown'
    if (f.includes('-W5-')) {
      ;(w5[browser] ??= []).push(r)
      continue
    }
    if (!r.workload) continue
    const key = `${r.workload.name} ${browser} ${r.mode} flag${r.flag}`
    ;(groups[key] ??= []).push(perRun(r))
  }
  const out = {}
  for (const [key, runs] of Object.entries(groups)) {
    out[key] = { runs: runs.length }
    for (const m of Object.keys(runs[0])) {
      const xs = runs.map((r) => r[m])
      const c = cv(xs)
      out[key][m] = {
        median: median(xs),
        cv: c,
        n: c === null ? null : Math.max(0.1, 2 * c),
      }
    }
  }
  return { metrics: out, w5 }
}

function compare(current, reference, keys) {
  const rows = []
  for (const [key, cur] of Object.entries(current)) {
    const ref = reference[key]
    if (!ref) continue
    for (const m of keys) {
      const a = cur[m]?.median
      const b = ref[m]?.median
      if (a === null || a === undefined || b === null || b === undefined)
        continue
      const n = ref[m].n ?? 0.1
      const change = b === 0 ? (a === 0 ? 0 : Infinity) : (a - b) / b
      rows.push({
        key,
        metric: m,
        reference: b,
        current: a,
        change,
        n,
        verdict:
          change > n
            ? 'worse beyond noise'
            : change < -n
              ? 'better beyond noise'
              : 'within noise',
      })
    }
  }
  return rows
}

// Incremental against forced-full rendering in the same build. The noise
// threshold comes from the forced-full runs, because the baseline cannot
// measure composite time.
function fullVersusIncremental(metrics) {
  const rows = []
  for (const [key, inc] of Object.entries(metrics)) {
    if (!key.endsWith('flag1')) continue
    const full = metrics[key.replace(/flag1$/, 'flagfull')]
    if (!full) continue
    for (const m of ['compositeMedian', 'compositedPixels']) {
      const a = inc[m]?.median
      const b = full[m]?.median
      if (a === null || a === undefined || b === null || b === undefined)
        continue
      const n = full[m].n ?? 0.1
      rows.push({
        key,
        metric: m,
        full: b,
        incremental: a,
        change: b === 0 ? 0 : (a - b) / b,
        n,
        verdict:
          a < b * (1 - n) ? 'lower beyond noise' : 'not lower beyond noise',
      })
    }
  }
  return rows
}

function capacity(w5) {
  const browsers = {}
  for (const [browser, runs] of Object.entries(w5)) {
    browsers[browser] = {
      runs: runs.length,
      // The smallest result across runs, to stay on the safe side.
      largestSafeBytes: Math.min(...runs.map((r) => r.largestSafeBytes ?? 0)),
      maxRatio: Math.max(...runs.map((r) => r.maxRatio ?? 0)),
      stopped: runs.map((r) => r.stopped),
    }
  }
  const values = Object.values(browsers).map((b) => b.largestSafeBytes)
  const all = ['chromium', 'firefox', 'webkit'].every((b) => b in browsers)
  const s = values.length ? Math.min(CEILING, ...values) : 0
  const bMax = Math.floor(s / (256 * MiB)) * 256 * MiB
  return {
    browsers,
    complete: all,
    proposedBMaxBytes: all ? bMax : null,
    proposedBMaxMiB: all ? bMax / MiB : null,
    note: all
      ? 'B_max = roundDown256MiB(min(S_browser, 1 GiB)); no minimum clamp'
      : 'not every browser has capacity results',
  }
}

const cur = load(dir)
const summary = {
  metrics: cur.metrics,
  fullVersusIncremental: fullVersusIncremental(cur.metrics),
  capacity: capacity(cur.w5),
}
if (refDir) {
  const ref = load(refDir)
  summary.versusReference = compare(cur.metrics, ref.metrics, SHARED)
}
fs.writeFileSync(
  path.join(dir, 'summary.json'),
  JSON.stringify(summary, null, 2),
)

const fmt = (v) =>
  v === null || v === undefined
    ? '—'
    : typeof v === 'number'
      ? +v.toFixed(3)
      : v
for (const [key, m] of Object.entries(cur.metrics)) {
  console.log(`\n${key} (${m.runs} runs)`)
  for (const [name, v] of Object.entries(m))
    if (name !== 'runs' && v.median !== null)
      console.log(
        `  ${name.padEnd(17)} median ${fmt(v.median)}  cv ${fmt(v.cv)}  N ${fmt(v.n)}`,
      )
}
if (summary.fullVersusIncremental.length) {
  console.log('\nIncremental vs forced full (same build)')
  for (const r of summary.fullVersusIncremental)
    console.log(
      `  ${r.key} ${r.metric}: full ${fmt(r.full)} → ${fmt(r.incremental)} (${fmt(r.change * 100)} %, N ${fmt(r.n * 100)} %) ${r.verdict}`,
    )
}
if (summary.versusReference) {
  console.log('\nAgainst the reference build (shared metrics only)')
  for (const r of summary.versusReference)
    console.log(
      `  ${r.key} ${r.metric}: ${fmt(r.reference)} → ${fmt(r.current)} (${fmt(r.change * 100)} %, N ${fmt(r.n * 100)} %) ${r.verdict}`,
    )
}
console.log('\nCapacity')
console.log(JSON.stringify(summary.capacity, null, 2))
