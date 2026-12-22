import { test, expect, type BrowserContext, type Page } from '@playwright/test'

// Saved presets use real database transactions, so they are tested in real
// browsers. Nothing here waits for a fixed time: a page of its own holds a
// transaction open, which keeps the pages under test waiting until it ends.
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
async function choose(p: Page, label: string, option: string) {
  await p.getByRole('combobox', { name: label, exact: true }).click()
  await p.getByRole('option', { name: option, exact: true }).click()
}

const DB = 'inkspace-presets'
const OLD_KEY = 'ink-saved-presets'
const errors: string[] = []
function watch(p: Page) {
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
}
test.beforeEach(({ page }) => {
  errors.length = 0
  watch(page)
})
test.afterEach(() => expect(errors).toEqual([]))

async function visit(p: Page) {
  await p.goto('/')
  await expect(p.getByText('Red Fuji')).toBeVisible()
}
async function openDialog(p: Page) {
  await button(p, 'New canvas').click()
  await expect(button(p, 'Create canvas')).toBeVisible()
}
async function another(context: BrowserContext) {
  const p = await context.newPage()
  watch(p)
  await visit(p)
  return p
}
async function showSaved(p: Page) {
  await choose(p, 'Preset category', 'Saved Presets')
}
async function savePreset(p: Page, name: string) {
  await button(p, 'Save preset').click()
  await field(p, 'Preset name').fill(name)
  await button(p, 'Save').click()
}
const names = (p: Page) =>
  p.locator('.preset-line > button:first-child strong').allTextContents()

interface Row {
  position: number
  value: Record<string, unknown> | null
}
// Everything stored, in order, read without the app.
function stored(p: Page) {
  return p.evaluate(
    (name) =>
      new Promise<{ rows: Row[]; moved: Record<string, unknown>[] }>(
        (resolve, reject) => {
          const open = indexedDB.open(name)
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            const tx = db.transaction(['presets', 'meta'])
            const rows = tx.objectStore('presets').index('position').getAll()
            const moved = tx.objectStore('meta').getAll()
            tx.oncomplete = () => {
              db.close()
              resolve({ rows: rows.result, moved: moved.result })
            }
          }
        },
      ),
    DB,
  )
}
const storedNames = async (p: Page) =>
  (await stored(p)).rows.map((r) => r.value?.name)

// Holds a read-write transaction open until the returned function is called.
async function hold(p: Page) {
  await p.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const state = window as unknown as { release: () => Promise<void> }
        // The version Dexie gives to its version 1.
        const open = indexedDB.open(name, 10)
        open.onupgradeneeded = () => {
          open.result
            .createObjectStore('presets', {
              keyPath: 'key',
              autoIncrement: true,
            })
            .createIndex('position', 'position')
          open.result.createObjectStore('meta', { keyPath: 'key' })
        }
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['presets', 'meta'], 'readwrite')
          let released = false
          const ended = new Promise<void>((done) => {
            tx.oncomplete = () => {
              db.close()
              done()
            }
          })
          state.release = () => {
            released = true
            return ended
          }
          // A transaction ends when it has no request left.
          const next = () => {
            if (!released) tx.objectStore('meta').get('none').onsuccess = next
          }
          next()
          resolve()
        }
      }),
    DB,
  )
  return () =>
    p.evaluate(() =>
      (window as unknown as { release: () => Promise<void> }).release(),
    )
}

// Lets a test make writes to the preset list fail in a chosen way.
type Failure = { kind: 'abort' | 'quota'; at: number } | null
async function breakable(p: Page) {
  await p.addInitScript(() => {
    const state = window as unknown as {
      failure: { kind: 'abort' | 'quota'; at: number } | null
    }
    state.failure = JSON.parse(sessionStorage.getItem('failure') ?? 'null')
    for (const method of ['add', 'put'] as const) {
      const real = IDBObjectStore.prototype[method]
      IDBObjectStore.prototype[method] = function (value, key) {
        if (state.failure && this.name === 'presets' && !--state.failure.at) {
          const { kind } = state.failure
          state.failure = null
          if (kind === 'quota')
            throw new DOMException('No space left', 'QuotaExceededError')
          const request = real.call(this, value, key)
          this.transaction.abort()
          return request
        }
        return key === undefined
          ? real.call(this, value)
          : real.call(this, value, key)
      }
    }
  })
}
const fail = (p: Page, failure: Failure) =>
  p.evaluate((f) => Object.assign(window, { failure: f }), failure)

const old = (id: string, name: string, extra: object = {}) => ({
  id,
  name,
  category: 'Illustration',
  width: 606,
  height: 800,
  unit: 'px',
  dpi: 96,
  background: 'transparent',
  ...extra,
})
const setOld = (p: Page, text: string) =>
  p.evaluate(([k, v]) => localStorage.setItem(k, v), [OLD_KEY, text])
const getOld = (p: Page) => p.evaluate((k) => localStorage.getItem(k), OLD_KEY)

test.describe('several tabs', () => {
  test('two additions waiting for the same slot are both kept', async ({
    page: a,
    context,
  }) => {
    await visit(a)
    const b = await another(context)
    const holder = await another(context)
    for (const p of [a, b]) {
      await openDialog(p)
      await showSaved(p)
      await expect(p.getByText(/Use Save preset/)).toBeVisible()
    }
    const release = await hold(holder)
    await savePreset(a, 'From A')
    await savePreset(b, 'From B')
    // Both are waiting, and neither claims to be saved.
    for (const p of [a, b]) {
      await expect(button(p, 'Save')).toBeDisabled()
      await expect(field(p, 'Preset name')).toBeVisible()
    }
    await release()
    for (const p of [a, b])
      await expect.poll(() => names(p)).toEqual(['From B', 'From A'])
    expect(await storedNames(a)).toEqual(['From B', 'From A'])
  })

  test('two tabs move earlier presets once', async ({ page: a, context }) => {
    await visit(a)
    const text = JSON.stringify([old('1', 'One'), old('2', 'Two')])
    await setOld(a, text)
    const b = await another(context)
    const holder = await another(context)
    const release = await hold(holder)
    for (const p of [a, b]) {
      await openDialog(p)
      await showSaved(p)
      // Still loading: nothing is claimed about the list.
      expect(await names(p)).toEqual([])
      await expect(p.getByText(/Use Save preset/)).toHaveCount(0)
    }
    await release()
    for (const p of [a, b])
      await expect.poll(() => names(p)).toEqual(['One', 'Two'])
    expect(await storedNames(a)).toEqual(['One', 'Two'])
  })

  // The other tab's change is made while this tab cannot hear about it, so
  // this tab works from an outdated list.
  async function outdated(context: BrowserContext, a: Page) {
    await context.addInitScript(() => {
      BroadcastChannel.prototype.postMessage = () => {}
    })
    await visit(a)
    await openDialog(a)
    await savePreset(a, 'Page')
    await expect(button(a, 'Rename Page')).toBeVisible()
    const b = await another(context)
    await openDialog(b)
    await showSaved(b)
    await button(b, 'Page').click()
    await button(a, 'Page').click()
    return b
  }

  test('changes based on an outdated list are explained', async ({
    page: a,
    context,
  }) => {
    const b = await outdated(context, a)
    // Rename against rename.
    await button(b, 'Rename Page').click()
    await field(b, 'Preset name').fill('Sheet')
    await button(b, 'Rename').click()
    await expect(button(b, 'Rename Sheet')).toBeVisible()
    await button(a, 'Rename Page').click()
    await field(a, 'Preset name').fill('Paper')
    await button(a, 'Rename').click()
    const editor = a.locator('.maker dialog')
    await expect(editor.getByRole('alert')).toContainText('changed in another')
    await expect(editor).toContainText('“Sheet”')
    expect(await storedNames(a)).toEqual(['Sheet'])
    // Repeating it now is a decision made with the current name in view.
    await button(a, 'Rename').click()
    await expect(button(a, 'Rename Paper')).toBeVisible()

    // Update against rename: both apply.
    await field(b, 'Width').fill('700')
    await button(b, 'Save preset').click()
    await button(b, 'Update “Sheet”').click()
    await expect(button(b, 'Rename Paper')).toBeVisible()
    expect((await stored(b)).rows[0].value).toMatchObject({
      name: 'Paper',
      width: 700,
    })

    // Update against update, then delete against update.
    await field(a, 'Width').fill('900')
    await button(a, 'Save preset').click()
    await button(a, 'Update “Paper”').click()
    await expect(editor.getByRole('alert')).toContainText('changed in another')
    await expect(editor).toContainText('Saved as 700 × 800 px · 96 DPI')
    await button(a, 'Update “Paper”').click()
    await expect(editor).toHaveCount(0)
    await button(b, 'Delete Paper').click()
    await button(b, 'Delete').click()
    await expect(b.locator('.maker dialog')).toContainText('900 × 800 px')
    await button(b, 'Delete').click()
    await expect(button(b, 'Paper')).toHaveCount(0)

    // Update and delete of a preset that is gone.
    await field(a, 'Width').fill('901')
    await button(a, 'Save preset').click()
    await button(a, 'Update “Paper”').click()
    await expect(editor.getByRole('alert')).toContainText('no longer exists')
    await field(a, 'Preset name').fill('Kept')
    await button(a, 'Save').click()
    await expect(button(a, 'Kept')).toBeVisible()
    expect(await storedNames(a)).toEqual(['Kept'])
  })

  test('deleting a preset twice is fine, and a taken name is refused', async ({
    page: a,
    context,
  }) => {
    const b = await outdated(context, a)
    await savePreset(b, 'Taken')
    await savePreset(a, 'taken')
    await expect(a.locator('.maker dialog').getByRole('alert')).toHaveText(
      'This name is already in use.',
    )
    await button(a, 'Cancel').last().click()
    await button(b, 'Delete Page').click()
    await button(b, 'Delete').click()
    await expect(button(b, 'Page')).toHaveCount(0)
    await showSaved(a)
    await button(a, 'Delete Page').click()
    await button(a, 'Delete').click()
    await expect(a.locator('.maker dialog')).toHaveCount(0)
    expect(await storedNames(a)).toEqual(['Taken'])
  })
})

test.describe('presets of an earlier version', () => {
  test('are moved unchanged, unreadable and oversized ones included', async ({
    page: p,
  }) => {
    await visit(p)
    const entries = [
      old('1', 'One'),
      old('2', 'Later', { v: 2 }),
      { note: 'unknown' },
      old('3', 'Poster', { width: 297, height: 420, unit: 'mm', dpi: 600 }),
    ]
    const text = JSON.stringify(entries)
    await setOld(p, text)
    await openDialog(p)
    await showSaved(p)
    await expect.poll(() => names(p)).toEqual(['One', 'Poster'])
    // Too large for a canvas, but still there to be adjusted.
    await button(p, 'Poster').click()
    await expect(button(p, 'Create canvas')).toBeDisabled()
    await choose(p, 'Resolution', '150 DPI')
    await expect(button(p, 'Create canvas')).toBeEnabled()
    await button(p, 'Save preset').click()
    await button(p, 'Update “Poster”').click()
    await expect(p.getByText('297 × 420 mm · 150 DPI')).toBeVisible()
    const { rows, moved } = await stored(p)
    expect(rows.map((r) => r.value)).toEqual([
      ...entries.slice(0, 3),
      { ...entries[3], dpi: 150 },
    ])
    expect(moved).toEqual([{ key: 'moved', text, damaged: false }])
    expect(await getOld(p)).toBe(text)

    // A tab still running the earlier version cannot affect the list.
    await setOld(p, JSON.stringify([old('9', 'Late')]))
    await p.reload()
    await openDialog(p)
    await showSaved(p)
    await expect.poll(() => names(p)).toEqual(['One', 'Poster'])
  })

  test('are reported and kept when damaged', async ({ page: p }) => {
    await visit(p)
    const text = '[{"id":"1","name":"On'
    await setOld(p, text)
    await openDialog(p)
    await expect(p.getByRole('alert')).toContainText('were damaged')
    await savePreset(p, 'New')
    await expect(button(p, 'New')).toBeVisible()
    expect(await getOld(p)).toBe(text)
    expect((await stored(p)).moved).toEqual([
      { key: 'moved', text, damaged: true },
    ])
  })

  test('are all moved later when the move is interrupted', async ({
    page: p,
  }) => {
    await breakable(p)
    await visit(p)
    const text = JSON.stringify([old('1', 'One'), old('2', 'Two')])
    await setOld(p, text)
    await fail(p, { kind: 'abort', at: 2 })
    await openDialog(p)
    await expect(p.getByRole('alert')).toContainText('not available')
    expect(await stored(p)).toEqual({ rows: [], moved: [] })
    await p.reload()
    await openDialog(p)
    await showSaved(p)
    await expect.poll(() => names(p)).toEqual(['One', 'Two'])
    expect(await getOld(p)).toBe(text)
  })
})

test.describe('storage failures', () => {
  const editorAlert = (p: Page) => p.locator('.maker dialog').getByRole('alert')
  async function creates(p: Page) {
    await field(p, 'Width').fill('64')
    await button(p, 'Create canvas').click()
    await expect(p.locator('canvas')).toHaveAttribute('width', '64')
    await expect(p.getByText('Saved locally')).toBeVisible()
  }

  test('an aborted or full database keeps the last stored list', async ({
    page: p,
  }) => {
    await breakable(p)
    await visit(p)
    await openDialog(p)
    await savePreset(p, 'Stored')
    await expect(button(p, 'Stored')).toBeVisible()
    await fail(p, { kind: 'abort', at: 1 })
    await savePreset(p, 'Lost')
    await expect(editorAlert(p)).toHaveText(
      'The preset could not be stored. Nothing was changed.',
    )
    await fail(p, { kind: 'quota', at: 1 })
    await button(p, 'Save').click()
    await expect(editorAlert(p)).toContainText('storage is full')
    expect(await names(p)).toEqual(['Stored'])
    expect(await storedNames(p)).toEqual(['Stored'])
    // The same dialog works again once storage does.
    await button(p, 'Save').click()
    await expect.poll(() => names(p)).toEqual(['Lost', 'Stored'])
    await creates(p)
  })

  test('an unavailable database leaves creation working', async ({
    page: p,
  }) => {
    await p.addInitScript((name) => {
      const real = IDBFactory.prototype.open
      IDBFactory.prototype.open = function (db, ...rest) {
        if (db === name) throw new DOMException('Refused', 'SecurityError')
        return real.call(this, db, ...rest)
      }
    }, DB)
    await visit(p)
    await openDialog(p)
    await expect(p.getByRole('alert')).toContainText('not available')
    await savePreset(p, 'Nowhere')
    await expect(editorAlert(p)).toContainText('not available')
    await button(p, 'Cancel').last().click()
    await creates(p)
  })

  test('a blocked database says what to do and continues by itself', async ({
    page: p,
    context,
  }) => {
    const other = await another(context)
    await other.evaluate(
      (name) =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open(name, 1)
          open.onsuccess = () => {
            Object.assign(window, { release: () => open.result.close() })
            resolve()
          }
        }),
      DB,
    )
    await visit(p)
    await openDialog(p)
    await expect(p.getByRole('alert')).toContainText(
      'Close other Inkspace tabs',
    )
    await other.evaluate(() =>
      (window as unknown as { release: () => void }).release(),
    )
    await expect(p.getByRole('alert')).toHaveCount(0)
    await savePreset(p, 'After')
    await expect(button(p, 'After')).toBeVisible()
    await creates(p)
  })

  test('a blocked database does not stop creation', async ({
    page: p,
    context,
  }) => {
    const other = await another(context)
    await other.evaluate(
      (name) =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open(name, 1)
          open.onsuccess = () => {
            // Kept, or the browser may close the unused connection.
            Object.assign(window, { connection: open.result })
            resolve()
          }
        }),
      DB,
    )
    await visit(p)
    await openDialog(p)
    await expect(p.getByRole('alert')).toContainText('Close other')
    await creates(p)
  })

  test('a list upgraded by a later version is left alone', async ({
    page: p,
    context,
  }) => {
    await visit(p)
    await openDialog(p)
    await savePreset(p, 'Before')
    await expect(button(p, 'Before')).toBeVisible()
    const later = await another(context)
    await later.evaluate(
      (name) =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open(name, 20)
          open.onsuccess = () => {
            open.result.close()
            resolve()
          }
        }),
      DB,
    )
    await savePreset(p, 'After')
    await expect(editorAlert(p)).toContainText('Reload this page')
    expect(await storedNames(p)).toEqual(['Before'])
    await button(p, 'Cancel').last().click()
    await creates(p)
  })

  test('a failing recent list undoes nothing', async ({ page: p }) => {
    await p.addInitScript(() => {
      const real = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'ink-recent-presets' && sessionStorage.getItem('full'))
          throw new DOMException('Full', 'QuotaExceededError')
        real.call(this, key, value)
      }
    })
    await visit(p)
    await openDialog(p)
    await savePreset(p, 'Page')
    await button(p, 'Page').click()
    await button(p, 'Create canvas').click()
    await expect(p.getByText('Saved locally')).toBeVisible()
    await p.evaluate(() => sessionStorage.setItem('full', '1'))
    await button(p, 'New canvas').click()
    await showSaved(p)
    await button(p, 'Rename Page').click()
    await field(p, 'Preset name').fill('Sheet')
    await button(p, 'Rename').click()
    await expect(p.getByRole('alert')).toHaveText(
      'Preset saved. The recent list could not be updated.',
    )
    expect(await storedNames(p)).toEqual(['Sheet'])
    await creates(p)
    await expect(
      p.getByText('Canvas created. The recent list could not be updated.'),
    ).toBeVisible()
  })
})

test('a preset keeps the size as entered, in any unit', async ({ page: p }) => {
  await visit(p)
  await openDialog(p)
  await choose(p, 'Units', 'mm')
  await choose(p, 'Resolution', 'Custom')
  await field(p, 'Custom DPI').fill('127')
  await field(p, 'Width').fill('0.3')
  await field(p, 'Height').fill('0.3')
  await choose(p, 'Units', 'inches')
  await expect(p.getByText('2 × 2 px', { exact: true })).toBeVisible()
  await savePreset(p, 'Tiny')
  await expect(button(p, 'Tiny')).toHaveAttribute('aria-pressed', 'true')
  await p.reload()
  await openDialog(p)
  await showSaved(p)
  await button(p, 'Tiny').click()
  await expect(p.getByText('2 × 2 px', { exact: true })).toBeVisible()
  await expect(field(p, 'Width')).toHaveValue('0.0118')
  await button(p, 'Create canvas').click()
  await expect(p.locator('canvas')).toHaveAttribute('width', '2')
  await button(p, 'New canvas').click()
  await choose(p, 'Preset category', 'Recent')
  await button(p, 'Tiny').click()
  await expect(p.getByText('2 × 2 px', { exact: true })).toBeVisible()
  await choose(p, 'Units', 'mm')
  await expect(field(p, 'Width')).toHaveValue('0.3')
})

test('update and delete presets without touching projects', async ({
  page: p,
}) => {
  await visit(p)
  await openDialog(p)
  await expect(p.getByRole('button', { name: /^(Rename|Delete)/ })).toHaveCount(
    0,
  )
  await field(p, 'Width').fill('300')
  await savePreset(p, 'Page')
  await expect(button(p, 'Save preset')).toBeFocused()
  await button(p, 'Create canvas').click()
  await expect(p.getByText('Saved locally')).toBeVisible()
  await button(p, 'New canvas').click()
  await showSaved(p)
  await button(p, 'Page').click()
  // Unchanged settings can only be saved as another preset.
  await button(p, 'Save preset').click()
  await expect(button(p, 'Update “Page”')).toHaveCount(0)
  await button(p, 'Cancel').last().click()
  await field(p, 'Width').fill('500')
  await button(p, 'Save preset').click()
  await button(p, 'Update “Page”').click()
  await expect(button(p, 'Save preset')).toBeFocused()
  await expect(button(p, 'Page')).toHaveAttribute('aria-pressed', 'true')
  await p.reload()
  await openDialog(p)
  await showSaved(p)
  await expect(p.getByText('500 × 800 px')).toBeVisible()
  await button(p, 'Delete Page').click()
  await button(p, 'Delete').click()
  await expect(button(p, 'Page')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await p.getByText('Untitled illustration').first().click()
  await expect(p.locator('canvas')).toHaveAttribute('width', '300')
})
