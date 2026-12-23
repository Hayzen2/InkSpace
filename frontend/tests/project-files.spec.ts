// Importing and exporting project files in real browsers. Unit tests cover the
// parser itself.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import {
  archiveOf,
  brokenImages,
  imagesWithWrongPixels,
  pngUrl,
  withWrongChecksum,
} from '../src/persistence/test-support/project-samples'
import {
  databaseContent,
  storeProject,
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
  downloadFrom,
  draw,
  isSaved,
  menu,
  openLibrary,
  manage,
  pixels,
  startDrawing,
  status,
  title,
} from './test-support/studio-actions'

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const problems: string[] = []
  errors.set(page, problems)
  page.on('pageerror', (error) => problems.push(error.message))
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))

const WIDTH = 40
const HEIGHT = 30
function project(changes: object = {}, png = pngUrl(WIDTH, HEIGHT)) {
  return {
    version: 1,
    id: crypto.randomUUID(),
    title: 'Imported',
    width: WIDTH,
    height: HEIGHT,
    background: '#ffffff',
    layers: [{ id: 'one', name: 'Layer 1', visible: true, opacity: 1, png }],
    ...changes,
  }
}

async function openImport(p: Page) {
  await menu(p, 'Import project')
  return dialog(p, 'Import project')
}
async function importProject(p: Page, data: Uint8Array) {
  await openImport(p)
  await chooseFile(p, data)
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await isSaved(p)
}
const exportOpen = async (p: Page) =>
  bytesOf(
    await downloadFrom(p, async () => {
      await title(p, 'Export artwork').click()
      await button(p, 'Download .inkproj').click()
    }),
  )
const tabs = (p: Page) =>
  p.getByRole('navigation', { name: 'Open documents' }).getByRole('button')

// Lets a test pretend that packed projects have another size.
const pretendSize = (p: Page, bytes: number) =>
  p.evaluate((bytes) => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, 'size')!
    Object.defineProperty(Blob.prototype, 'size', {
      configurable: true,
      get(this: Blob) {
        return this.type === 'application/zip' && bytes
          ? bytes
          : size.get!.call(this)
      },
    })
  }, bytes)

test('every property and untouched layer survives saving, reloading, exporting and importing', async ({
  page: p,
}) => {
  const layers = [
    { id: 'a', name: 'Paper', visible: true, opacity: 1 },
    {
      id: 'b',
      name: 'Tint',
      visible: true,
      opacity: 0.5,
      blend: 'multiply',
      locked: true,
    },
    { id: 'c', name: 'Hidden', visible: false, opacity: 0.25 },
  ].map((layer) => ({ ...layer, png: pngUrl(WIDTH, HEIGHT) }))
  const original = project({ dpi: 300, background: 'transparent', layers })
  await startDrawing(p)
  await importProject(p, archiveOf(original))
  const before = await pixels(p)

  await openLibrary(p)
  await card(p, 'Imported').getByRole('button').first().click()
  await expect(canvas(p)).toHaveAttribute('width', String(WIDTH))
  await isSaved(p)
  expect(await pixels(p)).toEqual(before)

  const file = await exportOpen(p)
  const { id, ...content } = contentOf(file)
  const { id: originalId, ...expected } = original
  expect(content).toEqual(expected)
  expect(id).not.toBe(originalId)

  await importProject(p, file)
  expect(await pixels(p)).toEqual(before)
})

for (const name of ['first-format', 'baseline-v1', 'canvas-creation'])
  test(`the stored file of an earlier version opens: ${name}`, async ({
    page: p,
  }) => {
    const file = readFileSync(`src/editor/fixtures/${name}.inkproj`)
    const original = contentOf(file)
    await startDrawing(p)
    await importProject(p, file)
    await expect(canvas(p)).toHaveAttribute('width', String(original.width))
    const saved = contentOf(await exportOpen(p))
    expect(saved.title).toBe(original.title)
    expect(saved.layers.map((layer) => layer.name)).toEqual(
      original.layers.map((layer) => layer.name),
    )
  })

test('importing a project that is already stored keeps both', async ({
  page: p,
}) => {
  await startDrawing(p)
  const file = await exportOpen(p)
  const before = await storedProjects(p)
  await importProject(p, file)
  const after = await storedProjects(p)
  expect(after).toHaveLength(2)
  expect(after).toContainEqual(before[0])
})

test('a refused file shows its reason, changes nothing, and the corrected file opens', async ({
  page: p,
}) => {
  await startDrawing(p)
  await draw(p)
  await isSaved(p)
  const before = await storedProjects(p)
  const shown = await pixels(p)
  const box = await openImport(p)
  const cases: [Uint8Array, RegExp][] = [
    [new Uint8Array([1, 2, 3]), /damaged|not a valid/],
    [archiveOf('{'), /not a valid Inkspace project/],
    [archiveOf(project({ version: 2, layers: 'other' })), /newer version/],
    [archiveOf(project({ width: 99999 })), /not a valid Inkspace project/],
    [
      archiveOf(project({ layers: Array(41).fill(project().layers[0]) })),
      /not a valid Inkspace project/,
    ],
    [archiveOf(project({}, pngUrl(WIDTH + 1, HEIGHT))), /raster layer/],
  ]
  for (const [data, reason] of cases) {
    await chooseFile(p, data)
    await expect(box.getByRole('alert')).toHaveText(reason)
    // Stays until the next attempt.
    await expect(box.locator('input[type=file]')).toBeEnabled()
  }
  expect(await storedProjects(p)).toEqual(before)
  expect(await pixels(p)).toEqual(shown)
  await expect(tabs(p)).toHaveCount(2)
  await expect(title(p, 'Undo')).toBeEnabled()
  // The same name again: choosing it still counts as a choice.
  await chooseFile(p, archiveOf(project()))
  await expect(canvas(p)).toHaveAttribute('width', String(WIDTH))
  await isSaved(p)
})

test('layer images that a browser would show incompletely are refused', async ({
  page: p,
}) => {
  await startDrawing(p)
  const box = await openImport(p)
  for (const [name, image] of Object.entries({
    ...brokenImages,
    ...imagesWithWrongPixels,
  }))
    await test.step(name, async () => {
      // A message from the step before must not count for this one.
      await chooseFile(p, new Uint8Array([0]))
      await expect(box.getByRole('alert')).not.toContainText('raster layer')
      await chooseFile(p, archiveOf(project({}, image(WIDTH, HEIGHT))))
      await expect(box.getByRole('alert')).toContainText('raster layer')
    })
  await expect(canvas(p)).toHaveAttribute('width', '1280')
})

for (const [name, data, words] of [
  ['a damaged file', withWrongChecksum(archiveOf(project())), 'damaged'],
  [
    'a file with unknown information',
    archiveOf(project({ palette: ['#123456'] })),
    'does not know',
  ],
] as const)
  test(`${name} opens as a copy only after a question`, async ({ page: p }) => {
    await startDrawing(p)
    const before = await storedProjects(p)
    const box = await openImport(p)
    await chooseFile(p, data)
    await expect(box.getByRole('alert')).toContainText(words)
    await expect(button(box, 'Don’t open')).toBeFocused()
    await button(box, 'Don’t open').click()
    await expect(box.locator('input[type=file]')).toBeEnabled()
    expect(await storedProjects(p)).toEqual(before)
    await expect(canvas(p)).toHaveAttribute('width', '1280')

    // Closing the dialog also declines.
    await chooseFile(p, data)
    await expect(button(box, 'Open a copy')).toBeVisible()
    await p.keyboard.press('Escape')
    await expect(p.getByRole('dialog')).toHaveCount(0)
    await expect(canvas(p)).toHaveAttribute('width', '1280')
    await draw(p)
    await isSaved(p)
    expect(await storedProjects(p)).toHaveLength(1)

    await openImport(p)
    await chooseFile(p, data)
    await button(box, 'Open a copy').click()
    await expect(canvas(p)).toHaveAttribute('width', String(WIDTH))
    await isSaved(p)
    expect(await storedProjects(p)).toHaveLength(2)
  })

test('closing the dialog while a file is decoded cancels the import', async ({
  page: p,
}) => {
  await startDrawing(p)
  await draw(p)
  await isSaved(p)
  const before = await storedProjects(p)
  const shown = await pixels(p)
  // Holds back the first layer image until the test lets it load.
  await p.evaluate(() => {
    const src = Object.getOwnPropertyDescriptor(
      HTMLImageElement.prototype,
      'src',
    )!
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true,
      get: src.get,
      set(this: HTMLImageElement, url: string) {
        if (!url.startsWith('data:image/png')) return src.set!.call(this, url)
        Object.assign(window, {
          releaseDecode: () => src.set!.call(this, url),
        })
      },
    })
  })
  await openImport(p)
  await chooseFile(p, archiveOf(project()))
  await p.waitForFunction(() => 'releaseDecode' in window)
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await p.evaluate(() =>
    (window as unknown as { releaseDecode(): void }).releaseDecode(),
  )
  expect(await storedProjects(p)).toEqual(before)
  expect(await pixels(p)).toEqual(shown)
  await expect(tabs(p)).toHaveCount(2)
  await title(p, 'Undo').click()
  await expect(title(p, 'Redo')).toBeEnabled()
  await isSaved(p)
})

test('a stored project that cannot be opened keeps its bytes and exports them', async ({
  page: p,
}) => {
  await startDrawing(p)
  const newer = archiveOf(project({ version: 9, title: 'From the future' }))
  await storeProject(p, { id: 'future', title: 'From the future' }, newer)
  const before = await databaseContent(p)
  await openLibrary(p)
  await card(p, 'From the future').getByRole('button').first().click()
  await expect(p.getByText(/newer version of Inkspace/)).toBeVisible()
  await manage(p, 'From the future')
  const download = await downloadFrom(p, () => button(p, 'Export').click())
  expect(download.suggestedFilename()).toBe('From the future.inkproj')
  expect([...(await bytesOf(download))]).toEqual([...newer])
  expect(await databaseContent(p)).toEqual(before)
})

test('a stored project with unknown information opens as a copy, and renaming keeps the information', async ({
  page: p,
}) => {
  await startDrawing(p)
  const data = archiveOf(project({ id: 'plus', palette: ['#123456'] }))
  await storeProject(p, { id: 'plus', title: 'Imported' }, data)
  const before = (await storedProjects(p)).find((row) => row.id === 'plus')
  const answers = [false, true]
  p.on('dialog', (question) => {
    expect(question.message()).toContain('does not know')
    return answers.shift() ? question.accept() : question.dismiss()
  })
  await openLibrary(p)
  await card(p, 'Imported').getByRole('button').first().click()
  await expect.poll(() => answers.length).toBe(1)
  await expect(card(p, 'Imported')).toBeVisible()
  await card(p, 'Imported').getByRole('button').first().click()
  await isSaved(p)
  const rows = await storedProjects(p)
  expect(rows).toHaveLength(3)
  expect(rows.find((row) => row.id === 'plus')).toEqual(before)

  await openLibrary(p)
  // Two projects have this title now; the newest is the copy.
  await button(p, 'Options for Imported').last().click()
  await p.getByLabel('Project name').fill('Renamed')
  await button(p, 'Rename').click()
  await expect(card(p, 'Renamed')).toBeVisible()
  const renamed = (await storedProjects(p)).find((row) => row.id === 'plus')!
  expect(contentOf(renamed.file)).toMatchObject({
    title: 'Renamed',
    palette: ['#123456'],
  })
})

test('an export holds the active stroke and unsaved changes, and leaves the status alone', async ({
  page: p,
}) => {
  await startDrawing(p)
  await menu(p, 'Preferences')
  await p.getByRole('checkbox', { name: /autosave/i }).uncheck()
  await p.keyboard.press('Escape')
  const empty = contentOf(await exportOpen(p)).layers
  await draw(p)
  await expect(status(p)).toHaveText('Unsaved')
  const box = (await canvas(p).boundingBox())!
  await p.mouse.move(box.x + 100, box.y + 300)
  await p.mouse.down()
  await p.mouse.move(box.x + 300, box.y + 300, { steps: 5 })
  // A keyboard path, because the pointer is busy drawing.
  const download = p.waitForEvent('download')
  await title(p, 'Export artwork').evaluate((e: HTMLElement) => e.click())
  await button(p, 'Download .inkproj').evaluate((e: HTMLElement) => e.click())
  const file = await bytesOf(await download)
  await p.mouse.up()
  await expect(status(p)).toHaveText('Unsaved')
  expect(contentOf(file).layers).not.toEqual(empty)

  const screen = () =>
    canvas(p).evaluate((c: HTMLCanvasElement) => {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      const w = window as unknown as { before?: Uint8ClampedArray }
      const { before } = w
      w.before = data
      return before
        ? data.reduce(
            (most, v, i) => Math.max(most, Math.abs(v - before[i])),
            0,
          )
        : 0
    })
  await screen()
  await menu(p, 'Import project')
  await chooseFile(p, file)
  await expect(tabs(p)).toHaveCount(4)
  await expect(status(p)).toHaveText('Unsaved')
  await pixels(p)
  // A PNG can move translucent values by a level or two.
  expect(await screen()).toBeLessThanOrEqual(2)
})

test('a project over the limits is neither stored nor exported as a normal file', async ({
  page: p,
}) => {
  await startDrawing(p)
  const before = await storedProjects(p)
  await pretendSize(p, 65 * 1024 * 1024)
  await draw(p)
  await expect(status(p)).toHaveText('Save failed', { timeout: 10000 })
  await expect(p.getByText('too large to save here')).toBeVisible()
  expect(await storedProjects(p)).toEqual(before)

  let downloads = 0
  p.on('download', () => downloads++)
  await title(p, 'Export artwork').click()
  await button(p, 'Download .inkproj').click()
  const box = dialog(p, 'Project too large')
  await expect(button(box, 'Back to the document')).toBeFocused()
  expect(downloads).toBe(0)
  p.once('dialog', (question) => question.dismiss())
  await button(box, 'Download recovery file').click()
  await expect(box).toBeVisible()
  expect(downloads).toBe(0)
  p.once('dialog', (question) => question.accept())
  const file = await downloadFrom(p, () =>
    button(box, 'Download recovery file').click(),
  )
  expect(file.suggestedFilename()).toBe(
    'Untitled illustration (recovery).inkproj',
  )
  expect(contentOf(await bytesOf(file)).layers).toHaveLength(
    contentOf(before[0].file).layers.length,
  )
  await expect(status(p)).toHaveText('Save failed')
  expect(await storedProjects(p)).toEqual(before)
})

test('files get a safe name, and large ones mention earlier versions', async ({
  page: p,
}) => {
  await startDrawing(p)
  await title(p, 'Studio menu').click()
  await p.getByLabel('Document title').fill('Study: a/b? ')
  await p.keyboard.press('Tab')
  await p.keyboard.press('Escape')
  await isSaved(p)
  await pretendSize(p, 26 * 1024 * 1024)
  const file = await downloadFrom(p, async () => {
    await title(p, 'Export artwork').click()
    await button(p, 'Download .inkproj').click()
  })
  expect(file.suggestedFilename()).toBe('Study ab.inkproj')
  await expect(p.getByText('cannot open files over 25 MiB')).toBeVisible()
})
