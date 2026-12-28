// Several documents open at once: tabs, switching, and what each document keeps.
import { expect, test, type Page } from '@playwright/test'
import {
  countKept,
  countWork,
  holdNextRead,
  nextFrames,
  setHidden,
  watchTimers,
  workOf,
} from './test-support/library-probes'
import { projectFile, seed, fullRow } from './test-support/library-projects'
import {
  closeTab,
  fillStorage,
  goToLibrary,
  holdLayerImages,
  holdPacking,
  isActive,
  largeRow,
  names,
  newCanvas,
  openCard,
  openProjects,
  sizeOf,
  states,
  strip,
  switchTo,
  tab,
  viewOf,
  picture,
  showsPicture,
} from './test-support/open-documents'
import {
  databaseContent,
  holdProjectChanges,
  storedProjects,
} from './test-support/project-database'
import {
  button,
  bytesOf,
  canvas,
  card,
  chooseFile,
  contentOf,
  dialog,
  draw,
  isSaved,
  menu,
  openLibrary,
  status,
  title,
} from './test-support/studio-actions'

const errors: string[] = []
test.beforeEach(({ context }) => {
  errors.length = 0
  context.on('weberror', (e) => errors.push(e.error().message))
})
test.afterEach(() => expect(errors).toEqual([]))

const undo = (p: Page) => title(p, 'Undo')
const size = (p: Page) =>
  canvas(p).evaluate((c: HTMLCanvasElement) => [c.width, c.height])

test('each document keeps its picture, undo steps, layer and view', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B', 'C'], { autosave: false })
  const seen: Record<string, unknown> = {}
  const pictures: Record<string, string> = {}
  const stateOf = async () => ({
    size: await size(p),
    view: await viewOf(p),
    layer: await p.getByLabel('Layer name').inputValue(),
    undo: await undo(p).isEnabled(),
  })
  for (const [index, name] of ['A', 'B', 'C'].entries()) {
    await switchTo(p, name)
    if (index) await draw(p, 0.3 + index / 10)
    for (let i = 0; i <= index; i++) await title(p, 'Zoom in').click()
    seen[name] = await stateOf()
    pictures[name] = await picture(p)
  }
  for (const name of ['A', 'C', 'B', 'A', 'B', 'C']) {
    await switchTo(p, name)
    expect(await stateOf()).toEqual(seen[name])
    await showsPicture(p, pictures[name])
    const { width, height } = sizeOf('ABC'.indexOf(name))
    expect(await size(p)).toEqual([width, height])
  }
  // Undo acts on the shown document only.
  const drawn = await picture(p)
  await undo(p).click()
  await expect(undo(p)).toBeDisabled()
  expect(await picture(p)).not.toBe(drawn)
  await switchTo(p, 'B')
  expect(await stateOf()).toEqual(seen.B)
  await showsPicture(p, pictures.B)
  await switchTo(p, 'C')
  await title(p, 'Redo').click()
  await expect(undo(p)).toBeEnabled()
  await showsPicture(p, drawn)
})

test('tool, brush, color and panel are the same in every document', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B'])
  await button(p, 'eraser').click()
  const sliders = p.locator('.context input[type=range]')
  for (const [index, value] of ['33', '45', '61'].entries())
    await sliders.nth(index).fill(value)
  await title(p, 'Colors panel').click()
  await p.getByLabel('HEX').fill('#336699')
  await p.getByLabel('HEX').blur()
  const settings = async () => ({
    eraser: await button(p, 'eraser').getAttribute('aria-pressed'),
    sliders: await sliders.evaluateAll((all) =>
      all.map((slider) => (slider as HTMLInputElement).value),
    ),
    panel: await title(p, 'Colors panel').getAttribute('aria-pressed'),
    color: await p.getByLabel('HEX').inputValue(),
  })
  const chosen = await settings()
  expect(chosen).toMatchObject({ eraser: 'true', panel: 'true' })
  for (const name of ['A', 'B']) {
    await switchTo(p, name)
    expect(await settings()).toEqual(chosen)
  }
})

test('translucent strokes stay exact through twenty switches', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B'], { autosave: false })
  await p.locator('.context input[type=range]').nth(1).fill('37')
  await draw(p)
  await draw(p, 0.6)
  const before = await picture(p)
  for (let i = 0; i < 10; i++) {
    await switchTo(p, 'A')
    await switchTo(p, 'B')
  }
  await showsPicture(p, before)
})

test('a switch between stored documents only draws', async ({
  page: p,
  context,
}) => {
  await countWork(p)
  const tool = await openProjects(p, context, ['A', 'B', 'C'])
  for (const name of ['A', 'B', 'C']) await switchTo(p, name)
  const before = await databaseContent(tool)
  const work = await workOf(p, async () => {
    for (let i = 0; i < 20; i++) await switchTo(p, 'ABC'[i % 3])
    await nextFrames(p)
  })
  // At most the entry of the document that was chosen.
  expect(work.entries).toBeLessThanOrEqual(20)
  expect({ ...work, entries: 0 }).toEqual({ entries: 0 })
  expect(await databaseContent(tool)).toEqual(before)
})

test('every painted frame shows one document', async ({ page: p, context }) => {
  const all = ['A', 'B', 'C']
  await openProjects(p, context, all)
  await p.evaluate(() => {
    const frames: string[] = []
    Object.assign(window, { frames })
    const look = () => {
      const c = document.querySelector<HTMLCanvasElement>('.viewport canvas')!
      const [r, g, b, a] = c.getContext('2d')!.getImageData(1, 1, 1, 1).data
      const tab = document.querySelector('.tabs .current .tab-title')
      const layer = document.querySelector<HTMLInputElement>(
        '.layer.current span',
      )
      frames.push(
        [
          tab?.textContent?.trim(),
          c.width,
          c.height,
          r,
          g,
          b,
          a,
          document.querySelector('.status span')?.textContent?.split(' px')[0],
          layer?.textContent,
        ].join('|'),
      )
      requestAnimationFrame(look)
    }
    look()
  })
  for (let i = 0; i < 20; i++) await switchTo(p, all[i % 3])
  const frames = await p.evaluate(() => [
    ...new Set((window as unknown as { frames: string[] }).frames),
  ])
  expect(frames.sort()).toEqual([
    'A|60|40|204|34|34|255|60 × 40|Layer of A',
    'B|80|50|34|170|68|255|80 × 50|Layer of B',
    'C|100|60|34|85|204|255|100 × 60|Layer of C',
  ])
})

test('an open project is activated from the library, never read again', async ({
  page: p,
  context,
}) => {
  await countWork(p)
  await openProjects(p, context, ['A', 'B'], { autosave: false })
  await switchTo(p, 'A')
  await draw(p)
  const drawn = await picture(p)
  const view = await viewOf(p)
  await goToLibrary(p)
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(card(p, 'A')).toContainText('Open')
  await expect(card(p, 'B')).toContainText('Open')
  const work = await workOf(p, async () => {
    await openCard(p, 'A')
    await isActive(p, 'A')
  })
  expect(work.files).toBeUndefined()
  await showsPicture(p, drawn)
  expect(await viewOf(p)).toEqual(view)
  await expect(undo(p)).toBeEnabled()
  await goToLibrary(p)
  await button(p, 'Studio').click()
  await showsPicture(p, drawn)
  expect(await names(p)).toEqual(['A', 'B'])
  expect(await states(p)).toEqual(['1 of 2, unsaved changes', '2 of 2, saved'])
})

test('the page starts without documents, and without a way to them', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A'])
  await p.reload()
  await expect(button(p, 'Start drawing')).toBeVisible()
  await expect(button(p, 'Studio')).toHaveCount(0)
})

test('the document that is left is saved, or not with autosave off', async ({
  page: p,
  context,
}) => {
  await countWork(p)
  const timers = await watchTimers(p)
  const tool = await openProjects(p, context, ['A', 'B'])
  const before = await storedProjects(tool)
  await draw(p)
  await switchTo(p, 'A')
  await expect
    .poll(async () => (await storedProjects(tool))[1].revision)
    .not.toBe(before[1].revision)
  const after = await storedProjects(tool)
  expect(after[0]).toEqual(before[0])
  expect(contentOf(after[1].file).layers[0].name).toBe('Layer of B')
  expect(contentOf(after[1].file).layers[0].png).not.toBe('')

  await p.evaluate(() => localStorage.setItem('autosave', 'false'))
  await p.reload()
  await button(p, 'Library').first().click()
  await openCard(p, 'A')
  await isActive(p, 'A')
  const stored = await storedProjects(tool)
  const work = await workOf(p, async () => {
    await draw(p)
    // The timer that saves would be the only one.
    expect(await timers.planned()).toEqual([])
    await goToLibrary(p)
    await openCard(p, 'B')
    await isActive(p, 'B')
    await timers.ended()
    await nextFrames(p)
  })
  expect(work.writes ?? 0).toBe(0)
  expect(await storedProjects(tool)).toEqual(stored)
  expect(await states(p)).toEqual(['1 of 2, unsaved changes', '2 of 2, saved'])
})

test('a stroke ends in its document, and a held pointer draws nothing in the next', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B'], { autosave: false })
  const plain = await picture(p)
  await switchTo(p, 'A')
  const box = (await canvas(p).boundingBox())!
  const y = box.y + box.height / 2
  await p.mouse.move(box.x + box.width * 0.3, y)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.5, y, { steps: 4 })
  await tab(p, 'B').evaluate((button: HTMLElement) => button.click())
  await isActive(p, 'B')
  await p.mouse.move(box.x + box.width * 0.7, y, { steps: 4 })
  await p.mouse.up()
  await showsPicture(p, plain)
  await expect(undo(p)).toBeDisabled()
  await switchTo(p, 'A')
  await expect(undo(p)).toBeEnabled()
  await undo(p).click()
  await expect(undo(p)).toBeDisabled()
  // The next stroke lands where the pointer is.
  await switchTo(p, 'B')
  await draw(p)
  await expect(undo(p)).toBeEnabled()
})

test('a switch waits for an undo step, which ends in its document', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B'], { autosave: false })
  await draw(p)
  const once = await picture(p)
  await draw(p, 0.6)
  const image = await holdLayerImages(p)
  await undo(p).click()
  await image.asked()
  await tab(p, 'A').click()
  await isActive(p, 'B')
  await image.release()
  await isActive(p, 'A')
  await expect(undo(p)).toBeDisabled()
  await switchTo(p, 'B')
  await showsPicture(p, once)
  await expect(undo(p)).toBeEnabled()
  await expect(title(p, 'Redo')).toBeEnabled()
})

test('the latest of several quick choices is shown', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B', 'C', 'D', 'E'])
  await strip(p)
    .locator('.tab-title')
    .evaluateAll((all: HTMLElement[]) => {
      for (const at of [0, 3, 1, 4, 2]) all[at].click()
    })
  await isActive(p, 'C')
  expect(await size(p)).toEqual([100, 60])
})

test('a held opening can be cancelled by the active tab, and shows nothing later', async ({
  page: p,
  context,
}) => {
  await seed(context, [fullRow('Slow')])
  await p.goto('/')
  await button(p, 'Start drawing').click()
  await isSaved(p)
  await goToLibrary(p)
  const image = await holdLayerImages(
    p,
    (await contentOfRow(p, 'Slow')).slice(-20),
  )
  await openCard(p, 'Slow')
  await image.asked()
  await button(p, 'Studio').click()
  await isActive(p, 'Untitled illustration')
  await image.release()
  expect(await names(p)).toEqual(['Untitled illustration'])
  await draw(p)
  await expect(undo(p)).toBeEnabled()
  expect(await size(p)).toEqual([1280, 800])
})
const contentOfRow = async (p: Page, id: string) =>
  contentOf((await storedProjects(p)).find((r) => r.id === id)!.file).layers[0]
    .png

test('storage problems of one document hold up no other', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B'])
  const free = await fillStorage(p)
  await draw(p)
  await expect(status(p)).toHaveText('Save failed')
  await switchTo(p, 'A')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(status(p)).toHaveText('Saved locally')
  await newCanvas(p, 'C')
  await expect(status(p)).toHaveText('Save failed')
  await goToLibrary(p)
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await button(p, 'Import').first().click()
  await chooseFile(p, projectFile('x', 'Imported'))
  await isActive(p, 'Imported')
  await expect(status(p)).toHaveText('Save failed')
  await expect
    .poll(() => states(p))
    .toEqual([
      '1 of 4, saved',
      '2 of 4, save failed',
      '3 of 4, save failed',
      '4 of 4, save failed',
    ])
  await free()
  // Leaving a document tries again.
  await switchTo(p, 'B')
  await switchTo(p, 'C')
  await switchTo(p, 'A')
  await expect
    .poll(() => states(p))
    .toEqual([
      '1 of 4, saved',
      '2 of 4, saved',
      '3 of 4, saved',
      '4 of 4, saved',
    ])
})

test('a hidden page saves every unsaved document', async ({
  page: p,
  context,
}) => {
  const tool = await openProjects(p, context, ['A', 'B', 'C'])
  await p.evaluate(() => {
    // No timer of the app fires, so only hiding the page can save.
    const { setTimeout } = window
    window.setTimeout = ((work: () => void, ms = 0) =>
      ms === 1200 ? 0 : setTimeout(work, ms)) as typeof setTimeout
    window.requestAnimationFrame = () => 0
  })
  for (const name of ['A', 'B', 'C']) {
    await tab(p, name).click()
    await p.getByLabel('Layer name').fill('Changed ' + name)
    await p.getByLabel('Layer name').blur()
  }
  await setHidden(p, true)
  await expect
    .poll(async () =>
      (await storedProjects(tool)).map(
        ({ file }) => contentOf(file).layers[0].name,
      ),
    )
    .toEqual(['Changed A', 'Changed B', 'Changed C'])
})

test.describe('with little memory', () => {
  // A reported 0.0625 GiB gives Inkspace a budget of 16 MiB.
  test.beforeEach(({ page }) =>
    page.addInitScript(() =>
      Object.defineProperty(navigator, 'deviceMemory', { value: 0.0625 }),
    ),
  )
  const refusal = (name: string, open: string) =>
    new RegExp(
      `“${name}” needs about \\d+ MiB of canvas memory, and \\d+ MiB are free\\. ${open}`,
    )

  test('what does not fit is refused, names the way out, and works after closing', async ({
    page: p,
    context,
  }) => {
    await seed(context, [
      fullRow('Large', {}, { width: 1200, height: 800 }),
      fullRow('Small'),
    ])
    await p.goto('/')
    await button(p, 'Start drawing').click()
    await isSaved(p)
    await goToLibrary(p)
    await openCard(p, 'Large')
    const notice = p.getByText(refusal('Large', '1 document is open'))
    await expect(notice).toBeVisible()
    await button(p, 'Show open documents').click()
    await isActive(p, 'Untitled illustration')
    await draw(p)
    await expect(undo(p)).toBeEnabled()
    await isSaved(p)

    // The dialog follows what is open.
    await title(p, 'New canvas').click()
    const create = button(p, 'Create canvas')
    await expect(p.locator('#canvas-problem')).toContainText(
      '1 document is open',
    )
    await expect(create).toBeDisabled()
    await button(p, 'Show open documents').click()
    await expect(p.getByRole('dialog')).toHaveCount(0)

    await menu(p, 'Import project')
    await chooseFile(
      p,
      projectFile('x', 'Big file', { width: 1200, height: 800 }),
    )
    await expect(p.getByRole('dialog').getByRole('alert')).toHaveText(
      refusal('Big file', '1 document is open'),
    )
    await p.keyboard.press('Escape')

    await closeTab(p, 'Untitled illustration')
    await openCard(p, 'Large')
    await isActive(p, 'Large')
  })

  test('the values of a refused resize stay in the form', async ({
    page: p,
    context,
  }) => {
    await openProjects(p, context, ['A'])
    await newCanvas(p, 'Second')
    await isSaved(p)
    await switchTo(p, 'A')
    await menu(p, 'Resize canvas')
    await p.getByLabel('Width (px)').fill('1200')
    await p.getByLabel('Height (px)').fill('800')
    await button(p, 'Resize copy').click()
    await expect(p.getByRole('dialog').getByRole('alert')).toHaveText(
      /needs about \d+ MiB .* 2 documents are open/,
    )
    await expect(p.getByLabel('Width (px)')).toHaveValue('1200')
    await expect(p.getByLabel('Height (px)')).toHaveValue('800')
    expect(await names(p)).toEqual(['A', 'Second'])
  })

  test('a project over the limit is asked about only when it is alone', async ({
    page: p,
    context,
  }) => {
    await seed(context, [
      fullRow('Huge', {}, { width: 2000, height: 1600 }),
      fullRow('Small'),
    ])
    const questions: string[] = []
    p.on('dialog', (question) => {
      questions.push(question.message())
      void question.accept()
    })
    await p.goto('/')
    await button(p, 'Library').first().click()
    await openCard(p, 'Small')
    await isActive(p, 'Small')
    await goToLibrary(p)
    await openCard(p, 'Huge')
    await expect(
      p.getByText(refusal('Huge', '1 document is open')),
    ).toBeVisible()
    expect(questions).toEqual([])
    await button(p, 'Studio').click()
    await closeTab(p, 'Small')
    await openCard(p, 'Huge')
    await isActive(p, 'Huge')
    expect(questions).toEqual([expect.stringContaining('Open anyway?')])
    // Nothing more fits, but the document can be used.
    await title(p, 'Add layer').click()
    await expect(p.getByText('Use fewer or smaller layers')).toBeVisible()
    await draw(p)
    await isSaved(p)
    await goToLibrary(p)
    await openCard(p, 'Small')
    await expect(
      p.getByText(refusal('Small', '1 document is open')),
    ).toBeVisible()
  })
})

for (const problem of ['failing', 'silent', 'refused'] as const)
  test(`a ${problem} save does not hold up a resized copy`, async ({
    page: p,
    context,
  }) => {
    const tool = await openProjects(p, context, ['A'])
    if (problem === 'failing') await fillStorage(p)
    if (problem === 'silent') {
      await holdProjectChanges(tool, 'moved')
    }
    if (problem === 'refused') await deleteElsewhere(tool, 'A')
    await draw(p)
    await menu(p, 'Resize canvas')
    await p.getByLabel('Width (px)').fill('90')
    await p.getByLabel('Height (px)').fill('70')
    await button(p, 'Resize copy').click()
    await expect.poll(() => size(p)).toEqual([90, 70])
    await expect(p.getByRole('dialog')).toHaveCount(0)
    expect(await names(p)).toHaveLength(2)
  })
function deleteElsewhere(tool: Page, id: string) {
  return tool.evaluate(
    (id) =>
      new Promise<void>((resolve) => {
        indexedDB.open('inkspace-local').onsuccess = function () {
          const db = (this as IDBOpenDBRequest).result
          const tx = db.transaction(['entries', 'files'], 'readwrite')
          tx.objectStore('entries').delete(id)
          tx.objectStore('files').delete(id)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
        }
      }),
    id,
  )
}

test.describe('tabs', () => {
  test('work with the keyboard', async ({ page: p, context }) => {
    await openProjects(p, context, ['A', 'B', 'C'])
    const focused = () =>
      p.evaluate(() => document.activeElement?.getAttribute('title'))
    await tab(p, 'C').focus()
    await p.keyboard.press('Home')
    expect(await focused()).toBe('A')
    await isActive(p, 'C')
    await p.keyboard.press('ArrowRight')
    expect(await focused()).toBe('B')
    await p.keyboard.press('Tab')
    expect(await focused()).toBe('Close B')
    await p.keyboard.press('Shift+Tab')
    await p.keyboard.press('Enter')
    await isActive(p, 'B')
    await p.keyboard.press('End')
    expect(await focused()).toBe('C')
    await p.keyboard.press('Delete')
    await expect(tab(p, 'C')).toHaveCount(0)
    await expect.poll(focused).toBe('B')
    await p.keyboard.press('Delete')
    await isActive(p, 'A')
    await expect.poll(focused).toBe('A')
    await p.keyboard.press('Delete')
    await expect(button(p, 'New canvas')).toBeFocused()
  })

  test('markers name the problem and move nothing', async ({
    page: p,
    context,
  }) => {
    await openProjects(p, context, ['A', 'B'], { autosave: false })
    const boxes = () =>
      p
        .locator('.tabs > div, .tab-title span, .rail, .viewport, .status')
        .evaluateAll((all) =>
          all.map((e) => JSON.stringify(e.getBoundingClientRect())),
        )
    await switchTo(p, 'A')
    const before = await boxes()
    await draw(p)
    await expect(strip(p).locator('.marker')).toHaveCount(1)
    expect(await states(p)).toEqual([
      '1 of 2, unsaved changes',
      '2 of 2, saved',
    ])
    expect(await boxes()).toEqual(before)
    await expect(tab(p, 'A')).toHaveAccessibleDescription(
      '1 of 2, unsaved changes',
    )
    const free = await fillStorage(p)
    await menu(p, 'Save locally')
    await p.keyboard.press('Escape')
    await expect(strip(p).locator('.marker.attention')).toHaveCount(1)
    expect(await boxes()).toEqual(before)
    await switchTo(p, 'B')
    expect((await states(p))[0]).toBe('1 of 2, save failed')
    await free()
    await switchTo(p, 'A')
    await menu(p, 'Save locally')
    await expect(strip(p).locator('.marker')).toHaveCount(0)
  })

  test('the active one stays in view with ten documents', async ({
    page: p,
    context,
  }) => {
    await openProjects(p, context, ['A'])
    const long = 'A very long name for a small drawing of a lighthouse at dusk'
    for (let i = 0; i < 9; i++)
      await newCanvas(p, i % 3 ? `Drawing ${i}` : `${long} ${i}`)
    const inView = () =>
      p.evaluate(() => {
        const strip = document.querySelector('.tabs')!.getBoundingClientRect()
        const active = document
          .querySelector('.tabs .current')!
          .getBoundingClientRect()
        return (
          active.left >= strip.left - 1 &&
          active.right <= strip.right + 1 &&
          document.documentElement.scrollWidth <= innerWidth
        )
      })
    expect(await inView()).toBe(true)
    for (const width of [1440, 1024, 768, 390, 360]) {
      await p.setViewportSize({ width, height: 800 })
      await expect.poll(inView).toBe(true)
    }
    // At this width, the list in the menu is the quick way.
    await title(p, 'Studio menu').click()
    const list = dialog(p, 'Studio menu').getByRole('navigation', {
      name: 'Open documents',
    })
    await expect(list.getByRole('button')).toHaveCount(10)
    await list.getByRole('button', { name: 'A saved', exact: true }).click()
    await isActive(p, 'A')
    await expect.poll(inView).toBe(true)
    expect(await size(p)).toEqual([60, 40])
  })

  test('the menu has no list for one document', async ({
    page: p,
    context,
  }) => {
    await openProjects(p, context, ['A'])
    await title(p, 'Studio menu').click()
    await expect(
      dialog(p, 'Studio menu').getByRole('navigation', {
        name: 'Open documents',
      }),
    ).toHaveCount(0)
  })
})

test('a download belongs to the document and moment it was chosen for', async ({
  page: p,
  context,
}) => {
  await seed(context, [largeRow('A'), fullRow('B')])
  await openLibrary(p)
  await openCard(p, 'B')
  await isActive(p, 'B')
  await goToLibrary(p)
  await openCard(p, 'A')
  await isActive(p, 'A')
  await isSaved(p)
  const packing = await holdPacking(p)
  await title(p, 'Export artwork').click()
  const download = p.waitForEvent('download')
  await button(p, 'Download .inkproj').click()
  await button(p, 'Download .inkproj').click()
  await packing.started(1)
  await p.keyboard.press('Escape')
  await switchTo(p, 'B')
  await packing.next()
  const file = contentOf(await bytesOf(await download))
  expect([file.title, file.layers[0].name]).toEqual(['A', 'Layer of A'])
  expect((await packing.counts()).started).toBe(1)
})

test('a slow project can be left for an open one', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A', 'B'])
  await closeTab(p, 'B')
  await goToLibrary(p)
  const read = await holdNextRead(p, 'files')
  await openCard(p, 'B')
  await read.asked()
  await openCard(p, 'A')
  await isActive(p, 'A')
  await read.release()
  // A stopped opening leaves nothing to wait for. One that went on would show its tab
  // within this time.
  await p.waitForTimeout(500)
  expect(await names(p)).toEqual(['A'])
})

const MANY = ['A', 'B', 'C', 'D', 'E']
test('fifty switches leave nothing behind, and idle documents draw nothing', async ({
  page: p,
  context,
}) => {
  const kept = await countKept(p)
  const timers = await watchTimers(p)
  await countWork(p)
  await p.addInitScript(() => {
    const drawn = { images: 0 }
    Object.assign(window, { drawn })
    const { prototype } = CanvasRenderingContext2D
    const { drawImage } = prototype
    prototype.drawImage = function (...args: unknown[]) {
      drawn.images++
      return Reflect.apply(drawImage, this, args)
    }
  })
  const drawn = () =>
    p.evaluate(
      () => (window as unknown as { drawn: { images: number } }).drawn.images,
    )
  await openProjects(p, context, MANY)
  for (const name of MANY) await switchTo(p, name)
  const before = await kept()
  expect(before.canvases).toBe(1)
  for (let i = 0; i < 50; i++) await switchTo(p, MANY[i % 5])
  expect(await kept()).toEqual(before)

  // Without input, nothing is drawn or stored, for the shown document or another.
  const work = await workOf(p, async () => {
    await timers.ended()
    const images = await drawn()
    await nextFrames(p)
    expect(await drawn()).toBe(images)
  })
  expect(work).toEqual({})
})

test('twenty openings and closings leave nothing behind', async ({
  page: p,
  context,
}) => {
  const kept = await countKept(p)
  await openProjects(p, context, ['A', 'B'])
  const openAgain = async () => {
    await closeTab(p, 'B')
    await isActive(p, 'A')
    await goToLibrary(p)
    await openCard(p, 'B')
    await isActive(p, 'B')
  }
  await openAgain()
  const before = await kept()
  for (let i = 0; i < 20; i++) await openAgain()
  expect(await kept()).toEqual(before)
})

test('the way back to the documents fits into the header at every width', async ({
  page: p,
  context,
}) => {
  await openProjects(p, context, ['A'])
  await goToLibrary(p)
  for (const width of [360, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 800 })
    const rows = await p.locator('header.site > button').evaluateAll((all) =>
      all.map((control) => {
        const { top, height } = control.getBoundingClientRect()
        return Math.round((top + height / 2) / 10)
      }),
    )
    expect(new Set(rows).size, `one row at ${width} px`).toBe(1)
    await expect(button(p, 'Studio')).toBeVisible()
  }
})
