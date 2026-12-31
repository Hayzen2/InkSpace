import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { openArtwork } from './test-support/canvas-view'
import { projectFile } from './test-support/library-projects'
import { goToLibrary } from './test-support/open-documents'
import { storedProjects, storeProject } from './test-support/project-database'
import {
  button,
  bytesOf,
  canvas,
  card,
  chooseFile,
  contentOf,
  dialog,
  downloadFrom,
  isSaved,
  menu,
  status,
  title,
  type ProjectFile,
} from './test-support/studio-actions'

const properties = (p: Page) => dialog(p, 'Canvas properties')
const apply = (p: Page) => button(properties(p), 'Apply')

async function chooseDpi(p: Page, dpi: number | string) {
  await p.getByRole('combobox', { name: 'Resolution' }).click()
  await p.getByRole('option', { name: 'Custom', exact: true }).click()
  await p.getByLabel('Custom DPI').fill(String(dpi))
}
async function chooseBackground(p: Page, name: string, color?: string) {
  await button(properties(p), name).click()
  if (color) await p.getByLabel('Background color').fill(color)
}
async function change(
  p: Page,
  { dpi, background }: { dpi?: number; background?: [string, string?] },
) {
  await menu(p, 'Canvas properties')
  if (dpi !== undefined) await chooseDpi(p, dpi)
  if (background) await chooseBackground(p, ...background)
  await apply(p).click()
  await expect(properties(p)).toHaveCount(0)
}

// As a project file holds it.
async function projectOf(p: Page): Promise<ProjectFile> {
  const file = await downloadFrom(p, async () => {
    await title(p, 'Export artwork').click()
    await button(p, 'Download .inkproj').click()
  })
  await p.keyboard.press('Escape')
  return contentOf(await bytesOf(file))
}
async function pngOf(p: Page) {
  const file = await downloadFrom(p, async () => {
    await title(p, 'Export artwork').click()
    await button(p, 'Download PNG').click()
  })
  await p.keyboard.press('Escape')
  return bytesOf(file)
}
// Pixels per metre, as the file says it.
function densityOf(png: Buffer) {
  const at = png.indexOf('pHYs') + 4
  return {
    x: png.readUInt32BE(at),
    y: png.readUInt32BE(at + 4),
    unit: png[at + 8],
  }
}
// The color of the first pixel, which no layer of the artwork covers.
const cornerOf = (p: Page, source: string) =>
  p.evaluate(async (source) => {
    const image = new Image()
    image.src = source
    await image.decode()
    const context = document.createElement('canvas').getContext('2d')!
    context.drawImage(image, 0, 0)
    return [...context.getImageData(0, 0, 1, 1).data]
  }, source)

// The small pictures are compressed, which can move a channel by one.
const isAbout = (color: number[] | null, expected: number[]) =>
  !!color?.every((channel, i) => Math.abs(channel - expected[i]) <= 1)

const artwork = {
  width: 400,
  height: 300,
  layers: [
    { fills: [[50, 40, 120, 90, '#cc2233']] },
    { fills: [[100, 80, 200, 150, 'rgb(30 90 200 / 40%)']], opacity: 0.6 },
  ],
} satisfies Parameters<typeof openArtwork>[1]

test('changing the DPI keeps pixels and shows the new print size', async ({
  page: p,
}) => {
  await openArtwork(p, artwork)
  const before = await projectOf(p)
  await menu(p, 'Canvas properties')
  const dialogBox = properties(p)
  await expect(dialogBox).toContainText('400 × 300 px')
  await expect(dialogBox).toContainText('105.83 × 79.38 mm')
  await expect(apply(p)).toBeDisabled()
  await p.getByRole('combobox', { name: 'Resolution' }).click()
  await p.getByRole('option', { name: '300 DPI' }).click()
  await expect(dialogBox).toContainText('33.87 × 25.4 mm')
  await apply(p).click()
  await expect(dialogBox).toHaveCount(0)
  expect(await projectOf(p)).toEqual({ ...before, dpi: 300 })
  await title(p, 'Studio menu').click()
  await expect(dialog(p, 'Studio menu')).toContainText('400 × 300 px · 300 DPI')
})

test('a wrong DPI is explained and Apply is off', async ({ page: p }) => {
  await openArtwork(p, artwork)
  await menu(p, 'Canvas properties')
  for (const [dpi, message] of [
    ['0', 'Enter a DPI from 1 to 2400.'],
    ['2401', 'Enter a DPI from 1 to 2400.'],
    ['', 'Enter a DPI from 1 to 2400.'],
    ['72.123456789', 'Use at most 8 decimal places for DPI.'],
  ]) {
    await chooseDpi(p, dpi)
    const field = p.getByLabel('Custom DPI')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(message)
    await expect(apply(p)).toBeDisabled()
  }
  await p.getByLabel('Custom DPI').fill('72.05')
  await expect(p.getByLabel('Custom DPI')).not.toHaveAttribute('aria-invalid')
  await expect(apply(p)).toBeEnabled()
})

test('a document with 5000 DPI keeps it when only the background changes', async ({
  page: p,
}) => {
  await openArtwork(p, { ...artwork, dpi: 5000 })
  await change(p, { background: ['Transparent'] })
  expect(await projectOf(p)).toMatchObject({
    dpi: 5000,
    background: 'transparent',
  })
  await change(p, { dpi: 300 })
  await title(p, 'Undo').click()
  expect((await projectOf(p)).dpi).toBe(5000)
})

test('the background shows on canvas, navigator, library picture and export', async ({
  page: p,
}) => {
  await openArtwork(p, artwork)
  const { layers } = await projectOf(p)
  for (const [choice, corner] of [
    [['Transparent'], [0, 0, 0, 0]],
    [
      ['Custom', '#336699'],
      [0x33, 0x66, 0x99, 255],
    ],
    [['White'], [255, 255, 255, 255]],
  ] as [[string, string?], number[]][]) {
    await change(p, { background: choice })
    await expect
      .poll(() =>
        canvas(p).evaluate((c: HTMLCanvasElement) => [
          ...c.getContext('2d')!.getImageData(0, 0, 1, 1).data,
        ]),
      )
      .toEqual(corner)
    const picture = p.getByAltText('Canvas preview')
    await expect
      .poll(async () =>
        isAbout(
          await cornerOf(p, (await picture.getAttribute('src'))!),
          corner,
        ),
      )
      .toBe(true)
    const png = (await pngOf(p)).toString('base64')
    expect(await cornerOf(p, 'data:image/png;base64,' + png)).toEqual(corner)
    // Every layer is the same byte for byte.
    expect((await projectOf(p)).layers).toEqual(layers)
    await isSaved(p)
    await goToLibrary(p)
    const stored = card(p, 'Artwork').locator('img')
    await expect
      .poll(async () =>
        isAbout(
          (await stored.count())
            ? await cornerOf(p, (await stored.getAttribute('src'))!)
            : null,
          corner,
        ),
      )
      .toBe(true)
    await card(p, 'Artwork').getByRole('button').first().click()
    await expect(canvas(p)).toBeVisible()
  }
})

test('DPI and background survive saving, reopening, duplicating and a project file', async ({
  page: p,
}) => {
  await openArtwork(p, artwork)
  await change(p, { dpi: 72.05, background: ['Custom', '#336699'] })
  const changed = { dpi: 72.05, background: '#336699' }
  await isSaved(p)
  await p.reload()
  await button(p, 'Library').first().click()
  await card(p, 'Artwork').getByRole('button').first().click()
  await expect(canvas(p)).toBeVisible()
  const reopened = await projectOf(p)
  expect(reopened).toMatchObject(changed)

  const file = await bytesOf(
    await downloadFrom(p, async () => {
      await title(p, 'Export artwork').click()
      await button(p, 'Download .inkproj').click()
    }),
  )
  await p.keyboard.press('Escape')
  await menu(p, 'Import project')
  await chooseFile(p, file)
  await expect(p.locator('.tab-title')).toHaveCount(2)
  const imported = await projectOf(p)
  expect(imported).toMatchObject(changed)
  expect(imported.id).not.toBe(reopened.id)

  await isSaved(p)
  await goToLibrary(p)
  await button(p, 'Options for Artwork').first().click()
  await button(p, 'Duplicate').click()
  const copy = p.getByRole('article').filter({ hasText: /copy/i })
  await expect(copy).toHaveCount(1)
  await p.keyboard.press('Escape')
  await copy.getByRole('button').first().click()
  await expect(canvas(p)).toBeVisible()
  expect(await projectOf(p)).toMatchObject(changed)
})

test('a copy saved instead of the changed project keeps DPI and background', async ({
  page: p,
}) => {
  await openArtwork(p, artwork)
  const [{ id }] = await storedProjects(p)
  await storeProject(
    p,
    { id, title: 'Artwork', revision: 'elsewhere' },
    projectFile(id, 'Artwork'),
  )
  await change(p, { dpi: 72.05, background: ['Custom', '#336699'] })
  await button(status(p), 'Changed in another tab').click()
  await button(p, 'Save as a copy').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await isSaved(p)
  const copy = await projectOf(p)
  expect(copy).toMatchObject({ dpi: 72.05, background: '#336699' })
  expect(copy.id).not.toBe(id)
})

test('the exported PNG holds the changed DPI', async ({ page: p }) => {
  await openArtwork(p, artwork)
  for (const [dpi, perMetre] of [
    [72, 2835],
    [72.05, 2837],
    [300, 11811],
    [2400, 94488],
  ]) {
    await change(p, { dpi })
    expect(densityOf(await pngOf(p))).toEqual({
      x: perMetre,
      y: perMetre,
      unit: 1,
    })
  }
})

test('undo and redo return both', async ({ page: p }) => {
  await openArtwork(p, artwork)
  const before = await projectOf(p)
  await change(p, { dpi: 300, background: ['Transparent'] })
  const after = await projectOf(p)
  expect(after).toEqual({ ...before, dpi: 300, background: 'transparent' })
  await title(p, 'History panel').click()
  await expect(p.locator('.inspector-body')).toContainText(
    'DPI and background changed',
  )
  await title(p, 'Undo').click()
  expect(await projectOf(p)).toEqual(before)
  await title(p, 'Redo').click()
  expect(await projectOf(p)).toEqual(after)
})

test('Apply without a difference is off and saves nothing', async ({
  page: p,
}) => {
  await openArtwork(p, { ...artwork, background: '#AABBCC' })
  await menu(p, 'Canvas properties')
  await p.getByLabel('Background color').fill('#aabbcc')
  await chooseDpi(p, '96.0')
  await expect(apply(p)).toBeDisabled()
  await p.getByLabel('Custom DPI').press('Enter')
  await expect(properties(p)).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(status(p)).toHaveText('Saved locally')
  await expect(title(p, 'Undo')).toBeDisabled()
})

test('a DPI change makes no picture and encodes nothing, also in the next save', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const counts = { encoded: 0 }
    Object.assign(window, { counts })
    const { toDataURL, toBlob } = HTMLCanvasElement.prototype
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      counts.encoded++
      return toDataURL.apply(this, args)
    }
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      counts.encoded++
      return toBlob.apply(this, args)
    }
  })
  await openArtwork(p, artwork)
  const encoded = () =>
    p.evaluate(
      () =>
        (window as unknown as { counts: { encoded: number } }).counts.encoded,
    )
  const picture = p.getByAltText('Canvas preview')
  await expect(picture).toHaveAttribute('src', /^data:/)
  const shown = await picture.getAttribute('src')
  const before = await encoded()
  await change(p, { dpi: 300 })
  await expect(status(p)).not.toHaveText('Saved locally')
  await isSaved(p)
  expect(await encoded()).toBe(before)
  expect(await picture.getAttribute('src')).toBe(shown)
})

for (const width of [360, 768, 1280])
  test(`works by keyboard and passes axe at ${width} px`, async ({
    page: p,
  }) => {
    await p.setViewportSize({ width, height: 760 })
    await openArtwork(p, artwork)
    await menu(p, 'Canvas properties')
    await chooseDpi(p, 300)
    await button(properties(p), 'Custom').click()
    const { violations } = await new AxeBuilder({ page: p })
      .include('dialog')
      .analyze()
    expect(violations).toEqual([])
    const fits = await properties(p).evaluate(
      (dialog) =>
        dialog.scrollWidth <= dialog.clientWidth &&
        dialog.getBoundingClientRect().right <= innerWidth,
    )
    expect(fits).toBe(true)
    const cut = await properties(p).evaluate((dialog) =>
      [...dialog.querySelectorAll('button')]
        .filter((control) => control.scrollWidth > control.clientWidth)
        .map((control) => control.textContent),
    )
    expect(cut).toEqual([])
    const [list, field] = await Promise.all(
      [
        p.getByRole('combobox', { name: 'Resolution' }),
        p.getByLabel('Custom DPI'),
      ].map((control) => control.boundingBox()),
    )
    expect(Math.abs(list!.width - field!.width)).toBeLessThanOrEqual(1)
    if (width <= 720)
      for (const control of await properties(p).locator('button,input').all())
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await p.getByLabel('Custom DPI').press('Enter')
    await expect(properties(p)).toHaveCount(0)
    expect((await projectOf(p)).dpi).toBe(300)
  })
