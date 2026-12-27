// Finding, recognising and opening projects in the library, and where the focus goes.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { pngUrl } from '../src/persistence/test-support/project-samples'
import {
  countWork,
  holdImage,
  markCards,
  work,
  workOf,
} from './test-support/library-probes'
import { fullRow, row, seed } from './test-support/library-projects'
import {
  databaseContent,
  storedProjects,
} from './test-support/project-database'
import {
  button,
  canvas,
  card,
  confirmDelete,
  dialog,
  downloadFrom,
  draw,
  isSaved,
  keepProject,
  manage,
  menu,
  openLibrary,
  title,
} from './test-support/studio-actions'

const errors: string[] = []
test.beforeEach(({ context }) => {
  errors.length = 0
  context.on('weberror', (e) => errors.push(e.error().message))
})
test.afterEach(() => expect(errors).toEqual([]))

const search = (p: Page) => p.getByLabel('Search projects')
const sort = (p: Page) => p.getByRole('combobox', { name: 'Sort projects' })
const names = (p: Page) => p.getByRole('article').locator('strong')
const options = (p: Page, name: string) => button(p, 'Options for ' + name)
const openCard = (p: Page, name: string) =>
  card(p, name).getByRole('button').first().click()
async function sortBy(p: Page, name: string) {
  await sort(p).click()
  await p.getByRole('option', { name, exact: true }).click()
}

test.describe('the list', () => {
  const many = Array.from({ length: 200 }, (_, i) =>
    row('p' + i, { title: `Project ${i}`, updatedAt: 1000 + i }),
  )

  test('of 200 projects is read once; finding, sorting and changing the view read nothing', async ({
    page: p,
    context,
  }) => {
    await seed(context, many)
    await countWork(p)
    await p.goto('/')
    await expect(card(p, 'Project 199')).toBeVisible()
    const start = {
      lists: 1,
      entries: 0,
      files: 0,
      writes: 0,
      unpacked: 0,
      packed: 0,
      pictures: 0,
    }
    expect(await work(p)).toEqual(start)
    expect(
      await workOf(p, async () => {
        await p.getByRole('button', { name: 'Library', exact: true }).click()
        await expect(names(p)).toHaveCount(200)
      }),
    ).toEqual({ lists: 1 })
    const kept = await markCards(p)
    const used = await workOf(p, async () => {
      await search(p).fill('project 19')
      await expect(names(p)).toHaveCount(11)
      expect(await kept()).toHaveLength(11)
      await sortBy(p, 'Name — A to Z')
      await expect(names(p).first()).toHaveText('Project 19')
      expect(await kept()).toHaveLength(11)
      await title(p, 'List view').click()
      await button(p, 'Local').click()
      await search(p).fill('')
      await expect(names(p)).toHaveCount(200)
    })
    expect(used).toEqual({})
  })

  test('shows name, source, date, size and which projects are open', async ({
    page: p,
    context,
  }) => {
    const time = Date.UTC(2026, 2, 4, 15, 30)
    const tool = await seed(context, [
      fullRow('a', { title: 'Study', updatedAt: time }),
      fullRow('b', { title: '', updatedAt: time - 1 }),
    ])
    await openLibrary(p)
    const local = await p.evaluate(
      (time) => [
        new Date(time).toLocaleDateString(),
        new Date(time).toLocaleString(),
      ],
      time,
    )
    await expect(card(p, 'Study')).toContainText('Local')
    await expect(card(p, 'Study')).toContainText('Modified ' + local[0])
    await expect(card(p, 'Untitled')).toBeVisible()
    await manage(p, 'Study')
    const box = dialog(p, 'Project information')
    await expect(box).toContainText('Local · 40 × 30 px')
    await expect(box).toContainText('Modified ' + local[1])
    await p.keyboard.press('Escape')
    await expect(p.getByText(/· Open/)).toHaveCount(0)

    await openCard(p, 'Untitled')
    await isSaved(p)
    await menu(p, 'Library')
    await expect(card(p, 'Untitled')).toContainText('Local · Open')
    await expect(card(p, 'Study')).not.toContainText('Open')
    expect((await storedProjects(tool)).map((r) => r.title)).toEqual([
      'Study',
      '',
    ])
    await openCard(p, 'Study')
    await isSaved(p)
    await p
      .getByRole('button', { name: /^Close/ })
      .first()
      .click()
    await menu(p, 'Library')
    await expect(card(p, 'Study')).toContainText('Open')
    await expect(card(p, 'Untitled')).not.toContainText('Open')
  })

  test('keeps filter, search, order and view while other pages are visited', async ({
    page: p,
    context,
  }) => {
    await seed(context, [fullRow('a', { title: 'Alpha' }), row('b')])
    await openLibrary(p)
    await button(p, 'Local').click()
    await search(p).fill('alp')
    await sortBy(p, 'Name — Z to A')
    await title(p, 'List view').click()
    const kept = async () => {
      await expect(button(p, 'Local')).toHaveAttribute('aria-pressed', 'true')
      await expect(search(p)).toHaveValue('alp')
      await expect(sort(p)).toHaveText('Z to A')
      await expect(title(p, 'List view')).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect(names(p)).toHaveText(['Alpha'])
    }
    await button(p, 'Home').click()
    await p.getByRole('button', { name: 'Library', exact: true }).click()
    await kept()
    await openCard(p, 'Alpha')
    await isSaved(p)
    await menu(p, 'Library')
    await kept()
  })

  test('offers samples and mock cloud projects no renaming and no deletion', async ({
    page: p,
  }) => {
    await openLibrary(p)
    await button(p, 'Sign in').click()
    await p.getByLabel('Email').fill('artist@example.com')
    await button(p, 'Sign in to demo').click()
    await expect(p.getByRole('dialog')).toContainText('Demo account')
    await p.keyboard.press('Escape')
    for (const filter of ['Samples', 'Mock cloud']) {
      await button(p, filter).click()
      await options(p, 'Red Fuji').click()
      const box = dialog(p, 'Project information')
      await expect(button(box, 'Duplicate')).toBeVisible()
      await expect(button(box, 'Rename')).toHaveCount(0)
      await expect(button(box, 'Delete')).toHaveCount(0)
      await p.keyboard.press('Escape')
      await expect(options(p, 'Red Fuji')).toBeFocused()
    }
  })
})

test.describe('search and order', () => {
  test('find names whatever their case, spaces and Unicode form', async ({
    page: p,
    context,
  }) => {
    await seed(context, [
      row('a', { title: 'Untitled illustration' }),
      row('b', { title: 'Cafe\u0301 Noir' }),
    ])
    await openLibrary(p)
    for (const [text, found] of [
      [' untitled ', ['Untitled illustration']],
      ['caf\u00e9   noir', ['Cafe\u0301 Noir']],
      ['   ', ['Cafe\u0301 Noir', 'Untitled illustration']],
    ] as const) {
      await search(p).fill(text)
      await expect(names(p)).toHaveText([...found])
    }
    await search(p).fill('cafe')
    await expect(p.getByText('No matches')).toBeVisible()
    await button(p, 'Clear search').click()
    await expect(search(p)).toHaveValue('')
    await expect(names(p)).toHaveCount(2)
  })

  test('the four orders are named in full in the list and for assistive technology', async ({
    page: p,
    context,
    browserName,
  }) => {
    await seed(context, [
      row('a', { title: 'Canvas 10', updatedAt: 3 }),
      row('b', { title: 'Canvas 2', updatedAt: 3 }),
      row('c', { title: 'Beta', updatedAt: 9 }),
    ])
    await openLibrary(p)
    await expect(sort(p)).toHaveText('Newest')
    await expect(names(p)).toHaveText(['Beta', 'Canvas 2', 'Canvas 10'])
    const size = await sort(p).boundingBox()
    const orders = [
      ['Last modified — newest first', 'Newest', 'Beta,Canvas 2,Canvas 10'],
      ['Last modified — oldest first', 'Oldest', 'Canvas 2,Canvas 10,Beta'],
      ['Name — A to Z', 'A to Z', 'Beta,Canvas 2,Canvas 10'],
      ['Name — Z to A', 'Z to A', 'Canvas 10,Canvas 2,Beta'],
    ]
    await sort(p).click()
    await expect(p.getByRole('option')).toHaveText(orders.map(([full]) => full))
    await p.keyboard.press('Escape')
    for (const [full, short, order] of orders) {
      await sortBy(p, full)
      await expect(sort(p)).toHaveText(short)
      await expect(names(p)).toHaveText(order.split(','))
      expect(await sort(p).boundingBox()).toEqual(size)
      await expect(sort(p).getByRole('img', { name: full })).toHaveCount(1)
    }
    if (browserName !== 'chromium') return
    const session = await context.newCDPSession(p)
    const { nodes } = await session.send('Accessibility.getFullAXTree')
    const control = nodes.find(
      (node) =>
        node.role?.value === 'combobox' && node.name?.value === 'Sort projects',
    )
    expect(control?.value?.value).toBe('Name — Z to A')
  })
})

test.describe('thumbnails', () => {
  test('show the whole artwork, or a placeholder, in frames of one size', async ({
    page: p,
    context,
  }) => {
    const shapes = {
      Portrait: [30, 60],
      Tall: [8, 40],
      Wide: [80, 20],
      Transparent: [40, 40],
    }
    await seed(context, [
      ...Object.entries(shapes).map(([title, [width, height]]) =>
        row(title, { width, height, preview: pngUrl(width, height) }),
      ),
      row('Missing', { preview: undefined }),
      row('Damaged', { preview: 'data:image/jpeg;base64,AAAA' }),
    ])
    for (const width of [1440, 390]) {
      await p.setViewportSize({ width, height: 900 })
      await openLibrary(p)
      const frame = (name: string) =>
        card(p, name).locator('.thumbnail, .placeholder')
      await expect(card(p, 'Damaged').locator('.placeholder')).toBeVisible()
      await expect(card(p, 'Missing').locator('.placeholder')).toBeVisible()
      const first = (await frame('Missing').boundingBox())!
      expect(first.width / first.height).toBeCloseTo(1.6, 1)
      const cardSize = (await card(p, 'Missing').boundingBox())!
      for (const name of [...Object.keys(shapes), 'Damaged']) {
        const box = (await frame(name).boundingBox())!
        expect(box.width).toBeCloseTo(first.width, 0)
        expect(box.height).toBeCloseTo(first.height, 0)
        const whole = (await card(p, name).boundingBox())!
        expect(whole.height).toBeCloseTo(cardSize.height, 0)
      }
      for (const [name, [w, h]] of Object.entries(shapes)) {
        const image = (await card(p, name).locator('img').boundingBox())!
        const box = (await frame(name).boundingBox())!
        expect(image.width / image.height).toBeCloseTo(w / h, 1)
        expect(image.width).toBeLessThanOrEqual(box.width + 0.5)
        expect(image.height).toBeLessThanOrEqual(box.height + 0.5)
        // As large as the frame allows.
        expect(
          Math.min(box.width - image.width, box.height - image.height),
        ).toBeLessThan(1)
      }
      await expect(card(p, 'Transparent').locator('img')).toHaveCSS(
        'background-image',
        /conic-gradient/,
      )
    }
    await manage(p, 'Damaged')
    await expect(p.getByRole('dialog').locator('.placeholder')).toBeVisible()
  })

  const TALL = { width: 80, height: 400 }
  const damaged = 'data:image/jpeg;base64,AAAA'
  const sizeOf = (p: Page, url: string) =>
    p.evaluate(async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, url)

  test('are made again on opening when they are missing, damaged or squashed, and nothing else changes', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      fullRow('missing', { preview: undefined }),
      fullRow('damaged', { preview: damaged }),
      fullRow('squashed', { ...TALL, preview: pngUrl(36, 72) }, TALL),
      fullRow('healthy'),
    ])
    const before = await storedProjects(tool)
    await countWork(p)
    await openLibrary(p)
    await expect(names(p)).toHaveCount(4)
    for (const [name, size, expected] of [
      [
        'missing',
        [360, 270],
        { entries: 1, files: 1, unpacked: 1, writes: 1, pictures: 1 },
      ],
      [
        'damaged',
        [360, 270],
        { entries: 1, files: 1, unpacked: 1, writes: 1, pictures: 1 },
      ],
      [
        'squashed',
        [144, 720],
        { entries: 1, files: 1, unpacked: 1, writes: 1, pictures: 1 },
      ],
    ] as const) {
      const old = before.find((r) => r.id === name)!
      const used = await workOf(p, async () => {
        await openCard(p, name)
        await isSaved(p)
        await expect
          .poll(
            async () =>
              (await storedProjects(tool)).find((r) => r.id === name)?.preview,
          )
          .toMatch(/^data:image\/jpeg;base64,.{100}/)
      })
      // The studio shows the same picture in its navigator and makes one per layer.
      expect({ ...used, pictures: 1 }).toEqual(expected)
      const now = (await storedProjects(tool)).find((r) => r.id === name)!
      expect({ ...now, preview: old.preview }).toEqual({
        preview: undefined,
        ...old,
      })
      expect(await sizeOf(tool, now.preview!)).toEqual(size)
      await menu(p, 'Library')
      await expect(card(p, name).locator('.thumbnail img')).toHaveAttribute(
        'src',
        now.preview!,
      )
    }
    const used = await workOf(p, async () => {
      await openCard(p, 'healthy')
      await isSaved(p)
      await expect(title(p, 'Close healthy')).toBeVisible()
      await menu(p, 'Library')
      await expect(card(p, 'healthy')).toBeVisible()
    })
    expect(used).toMatchObject({ files: 1, unpacked: 1 })
    expect(used).not.toHaveProperty('writes')
  })

  const meanwhile: Record<string, (p: Page) => Promise<unknown>> = {
    'another project is opened': async (p) => {
      await menu(p, 'Library')
      await openCard(p, 'other')
      await expect(title(p, 'Close other')).toBeVisible()
      await isSaved(p)
    },
    'the document is left': async (p) => {
      await menu(p, 'Library')
      await expect(card(p, 'broken')).toBeVisible()
    },
  }
  for (const [name, happen] of Object.entries(meanwhile))
    test(`are not repaired when ${name} before the picture is taken`, async ({
      page: p,
      context,
    }) => {
      const tool = await seed(context, [
        fullRow('broken', { preview: damaged }),
        fullRow('other', {}, { background: '#ff0000' }),
      ])
      const before = await storedProjects(tool)
      await openLibrary(p)
      const check = await holdImage(p, ',AAAA')
      await openCard(p, 'broken')
      await check.asked()
      await happen(p)
      await check.release()
      // A repair would write before this change of the same store.
      await p.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => done(null))),
      )
      await p.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const open = indexedDB.open('inkspace-local')
            open.onsuccess = () => {
              const tx = open.result.transaction('entries', 'readwrite')
              tx.objectStore('entries').get('x')
              tx.oncomplete = () => {
                open.result.close()
                resolve()
              }
            }
          }),
      )
      expect(await storedProjects(tool)).toEqual(before)
    })

  test('drawing, renaming or a copy during the check store their own picture only', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      fullRow('broken', { preview: damaged }),
      fullRow('renamed', { preview: damaged }),
    ])
    await openLibrary(p)
    let check = await holdImage(p, ',AAAA')
    await openCard(p, 'broken')
    await check.asked()
    await draw(p)
    await isSaved(p)
    const saved = (await storedProjects(tool)).find((r) => r.id === 'broken')!
    expect(saved.preview).not.toBe(damaged)
    expect(saved.revision).not.toBe('first')
    await check.release()

    await p.goto('/')
    await openLibrary(p)
    check = await holdImage(p, ',AAAA')
    await openCard(p, 'renamed')
    await check.asked()
    await title(p, 'Studio menu').click()
    await p.getByLabel('Document title').fill('New name')
    await p.keyboard.press('Tab')
    await p.keyboard.press('Escape')
    await isSaved(p)
    await check.release()
    await menu(p, 'Library')
    await expect(card(p, 'New name')).toBeVisible()
    const rows = await storedProjects(tool)
    expect(rows.find((r) => r.id === 'broken')).toEqual(saved)
    expect(rows.find((r) => r.id === 'renamed')).toMatchObject({
      title: 'New name',
      preview: expect.stringMatching(/^data:image\/jpeg;base64,.{100}/),
    })
  })

  test('of a project that opens only as a copy stay as they are', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [
      fullRow('plus', { preview: damaged }, { palette: ['#123456'] }),
    ])
    const [before] = await storedProjects(tool)
    await openLibrary(p)
    p.once('dialog', (question) => question.accept())
    await openCard(p, 'plus')
    await isSaved(p)
    const rows = await storedProjects(tool)
    expect(rows).toHaveLength(2)
    expect(rows).toContainEqual(before)
  })

  test('that cannot be stored disturb nothing', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [fullRow('broken', { preview: damaged })])
    const before = await storedProjects(tool)
    await openLibrary(p)
    await p.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function () {
        IDBObjectStore.prototype.put = put
        Object.assign(window, { failed: true })
        throw new DOMException('Full', 'QuotaExceededError')
      }
    })
    await openCard(p, 'broken')
    await p.waitForFunction(() => 'failed' in window)
    await isSaved(p)
    await expect(p.getByRole('alert')).toHaveCount(0)
    expect(await storedProjects(tool)).toEqual(before)
    await draw(p)
    await expect(title(p, 'Undo')).toBeEnabled()
    await isSaved(p)
    expect(await storedProjects(tool)).not.toEqual(before)
  })
})

test.describe('opening', () => {
  test('uses the last of several clicked projects', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [fullRow('a'), fullRow('b'), fullRow('c')])
    const before = await storedProjects(tool)
    await openLibrary(p)
    await p.evaluate(() =>
      ['a', 'b', 'c'].forEach((name) =>
        [...document.querySelectorAll<HTMLElement>('.work')]
          .find((work) => work.textContent!.trim().startsWith(name))!
          .click(),
      ),
    )
    await isSaved(p)
    await expect(title(p, 'Close c')).toBeVisible()
    await expect(p.getByTitle(/^Close [ab]$/)).toHaveCount(0)
    // Its tab is shown again instead of a second one.
    await menu(p, 'Library')
    await openCard(p, 'c')
    await isSaved(p)
    await expect(p.getByTitle(/^Close c$/)).toHaveCount(1)
    expect(await storedProjects(tool)).toEqual(before)
  })

  test('a project that is gone says so and removes its card', async ({
    page: p,
    context,
  }) => {
    const tool = await seed(context, [fullRow('a'), fullRow('b')])
    await p.addInitScript(() =>
      Reflect.deleteProperty(window, 'BroadcastChannel'),
    )
    await openLibrary(p)
    await expect(card(p, 'a')).toBeVisible()
    await tool.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const open = indexedDB.open('inkspace-local')
          open.onsuccess = () => {
            const tx = open.result.transaction(
              ['entries', 'files'],
              'readwrite',
            )
            tx.objectStore('entries').delete('a')
            tx.objectStore('files').delete('a')
            tx.oncomplete = () => {
              open.result.close()
              resolve()
            }
          }
        }),
    )
    await openCard(p, 'a')
    await expect(p.getByText('“a” is no longer in this browser.')).toBeVisible()
    await expect(card(p, 'a')).toHaveCount(0)
    await expect(card(p, 'b')).toBeVisible()
    await expect(canvas(p)).toBeHidden()
  })

  test('leaving again and again leaves no listeners or object addresses behind', async ({
    page: p,
    context,
  }) => {
    await seed(context, [fullRow('a'), row('b')])
    await p.addInitScript(() => {
      const kept = { listeners: 0, urls: 0 }
      Object.assign(window, { kept })
      // Code may also remove listeners that were never added.
      const active = new Map<object, Set<string>>()
      const numbers = new Map<unknown, number>()
      const keyOf = ([type, listener]: unknown[]) => {
        if (!numbers.has(listener)) numbers.set(listener, numbers.size)
        return `${type} ${numbers.get(listener)}`
      }
      const count = () =>
        (kept.listeners = [...active.values()].reduce((n, s) => n + s.size, 0))
      for (const target of [window, document, BroadcastChannel.prototype]) {
        const { addEventListener, removeEventListener } = target
        target.addEventListener = function (...args: unknown[]) {
          const owner = this ?? target
          active.set(owner, (active.get(owner) ?? new Set()).add(keyOf(args)))
          count()
          return Reflect.apply(addEventListener, owner, args)
        }
        target.removeEventListener = function (...args: unknown[]) {
          const owner = this ?? target
          active.get(owner)?.delete(keyOf(args))
          count()
          return Reflect.apply(removeEventListener, owner, args)
        }
      }
      const { createObjectURL, revokeObjectURL } = URL
      URL.createObjectURL = (...args) => {
        kept.urls++
        return createObjectURL.apply(URL, args)
      }
      URL.revokeObjectURL = (...args) => {
        kept.urls--
        return revokeObjectURL.apply(URL, args)
      }
    })
    const kept = () =>
      p.evaluate(() => ({
        ...(window as unknown as { kept: Record<string, number> }).kept,
        canvases: document.querySelectorAll('canvas').length,
      }))
    const visit = async () => {
      await openCard(p, 'a')
      await isSaved(p)
      await menu(p, 'Library')
      await expect(card(p, 'b')).toBeVisible()
      await button(p, 'Home').click()
      await p.getByRole('button', { name: 'Library', exact: true }).click()
      await expect(card(p, 'b')).toBeVisible()
    }
    await openLibrary(p)
    await visit()
    const first = await kept()
    for (let i = 0; i < 9; i++) await visit()
    expect(await kept()).toEqual(first)
  })
})

test('each operation gives a new date or keeps the old one', async ({
  page: p,
  context,
}) => {
  const OLD = Date.UTC(2020, 0, 2, 12)
  const tool = await seed(context, [
    fullRow('a', { title: 'Study', updatedAt: OLD, preview: undefined }),
  ])
  const dates = async () =>
    Object.fromEntries(
      (await databaseContent(tool)).entries.map((r) => [
        r.title,
        r.updatedAt === OLD ? 'old' : 'new',
      ]),
    )
  const shown = (name: string) =>
    expect(card(p, name)).toContainText(/Modified 1\/2\/2020/)
  await openLibrary(p)
  await shown('Study')
  await test.step('opening, repairing the picture, saving without a change and exporting keep it', async () => {
    await openCard(p, 'Study')
    await isSaved(p)
    await expect
      .poll(async () => (await databaseContent(tool)).entries[0].preview)
      .toBeTruthy()
    const before = await databaseContent(tool)
    await menu(p, 'Save locally')
    await isSaved(p)
    await menu(p, 'Library')
    await shown('Study')
    await manage(p, 'Study')
    await downloadFrom(p, () => button(p, 'Export').click())
    await p.keyboard.press('Escape')
    expect(await databaseContent(tool)).toEqual(before)
  })
  await test.step('duplicating gives only the copy a new one', async () => {
    await manage(p, 'Study')
    await button(p, 'Duplicate').click()
    await expect(card(p, 'Study copy')).toBeVisible()
    expect(await dates()).toEqual({ Study: 'old', 'Study copy': 'new' })
    await shown('Study')
  })
  await test.step('renaming and drawing give a new one', async () => {
    await manage(p, 'Study')
    await p.getByLabel('Project name').fill('Renamed')
    await p.keyboard.press('Enter')
    await expect(card(p, 'Renamed')).toBeVisible()
    await expect(card(p, 'Renamed')).not.toContainText('2020')
    expect(await dates()).toEqual({ Renamed: 'new', 'Study copy': 'new' })
    const before = (await databaseContent(tool)).entries.find(
      (r) => r.title === 'Renamed',
    )!
    await openCard(p, 'Renamed')
    await expect(canvas(p)).toBeVisible()
    await draw(p)
    await isSaved(p)
    const after = (await databaseContent(tool)).entries.find(
      (r) => r.id === before.id,
    )!
    expect(after.updatedAt).toBeGreaterThan(before.updatedAt)
  })
})

test.describe('the focus', () => {
  const three = () => [
    fullRow('a', { title: 'First', updatedAt: 3 }),
    fullRow('b', { title: 'Second', updatedAt: 2 }),
    fullRow('c', { title: 'Third', updatedAt: 1 }),
  ]

  test('returns to the project after closing, renaming and duplicating, also when its card moved', async ({
    page: p,
    context,
  }) => {
    await seed(context, three())
    await openLibrary(p)
    // Everything here works by keyboard.
    const openOptions = async (name: string) => {
      await options(p, name).focus()
      await p.keyboard.press('Enter')
      await expect(dialog(p, 'Project information')).toBeVisible()
    }
    await openOptions('Third')
    await p.keyboard.press('Escape')
    await expect(options(p, 'Third')).toBeFocused()

    await openOptions('Third')
    await p.getByLabel('Project name').fill('Moved up')
    await p.keyboard.press('Enter')
    await expect(names(p)).toHaveText(['Moved up', 'First', 'Second'])
    await expect(options(p, 'Moved up')).toBeFocused()

    await openOptions('First')
    await button(p, 'Duplicate').focus()
    await p.keyboard.press('Enter')
    await expect(names(p).first()).toHaveText('First copy')
    await expect(options(p, 'First')).toBeFocused()
  })

  test('goes to the next, the previous, or the button for a new canvas after deleting', async ({
    page: p,
    context,
  }) => {
    await seed(context, three())
    await openLibrary(p)
    const remove = async (name: string) => {
      await manage(p, name)
      await button(p, 'Delete').focus()
      await p.keyboard.press('Enter')
      await expect(button(p, 'Keep project')).toBeFocused()
      await p.keyboard.press('Tab')
      await p.keyboard.press('Enter')
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await expect(card(p, name)).toHaveCount(0)
    }
    await remove('Second')
    await expect(options(p, 'Third')).toBeFocused()
    await remove('Third')
    await expect(options(p, 'First')).toBeFocused()
    await remove('First')
    await expect(
      p.locator('.library-title').getByRole('button', { name: 'New canvas' }),
    ).toBeFocused()
  })

  test('stays on a card that another tab moves', async ({
    page: p,
    context,
  }) => {
    await seed(context, three())
    await openLibrary(p)
    await options(p, 'First').focus()
    const kept = await markCards(p)
    const q = await context.newPage()
    await openLibrary(q)
    await manage(q, 'Third')
    await q.getByLabel('Project name').fill('Changed')
    await q.keyboard.press('Enter')
    await expect(names(p)).toHaveText(['Changed', 'First', 'Second'])
    await expect(options(p, 'First')).toBeFocused()
    expect(await kept()).toEqual(['Changed', 'First', 'Second'])
    await manage(q, 'First')
    await confirmDelete(q)
    await expect(names(p)).toHaveText(['Changed', 'Second'])
    await expect(options(p, 'Second')).toBeFocused()
  })
})

test('everything in the library works offline and without the server', async ({
  page: p,
  context,
}) => {
  await seed(context, [fullRow('a', { title: 'Study' })])
  await p.route('**/api/**', (route) => route.abort())
  await openLibrary(p)
  await expect(card(p, 'Study')).toBeVisible()
  await context.setOffline(true)
  await manage(p, 'Study')
  await button(p, 'Duplicate').click()
  await expect(card(p, 'Study copy')).toBeVisible()
  await manage(p, 'Study')
  await p.getByLabel('Project name').fill('Sketch')
  await p.keyboard.press('Enter')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await search(p).fill('study')
  await expect(names(p)).toHaveText(['Study copy'])
  await manage(p, 'Study copy')
  await confirmDelete(p)
  await expect(p.getByText('No matches')).toBeVisible()
  await search(p).fill('')
  await openCard(p, 'Sketch')
  await isSaved(p)
  await menu(p, 'Library')
  await openCard(p, 'Sketch')
  await isSaved(p)
  await context.setOffline(false)
})

for (const colorScheme of ['light', 'dark'] as const)
  test(`the library, its dialog and the delete question fit and are accessible (${colorScheme})`, async ({
    page: p,
    context,
    browserName,
  }) => {
    const LONG = 'A project with a rather long title that '.repeat(3).trim()
    await seed(context, [
      row('a', { title: LONG }),
      row('b', { preview: undefined }),
    ])
    await p.emulateMedia({ colorScheme })
    const fits = async (width: number) =>
      expect(
        await p.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width)
    const scan = async () => {
      if (browserName !== 'chromium') return
      const { violations } = await new AxeBuilder({ page: p })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
        .analyze()
      expect(
        violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      ).toEqual([])
    }
    for (const width of [360, 390, 768, 1024, 1440]) {
      await p.setViewportSize({ width, height: 800 })
      await openLibrary(p)
      await expect(names(p)).toHaveCount(2)
      await fits(width)
      await scan()
      if (width <= 720)
        for (const control of await p
          .locator('.gallery')
          .getByRole('button')
          .all())
          expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(
            44,
          )
      await options(p, LONG).click()
      const box = dialog(p, 'Project information')
      const check = async () => {
        const size = (await box.boundingBox())!
        expect(size.x).toBeGreaterThanOrEqual(0)
        expect(size.x + size.width).toBeLessThanOrEqual(width)
        expect(size.y + size.height).toBeLessThanOrEqual(800)
        expect(
          await box.evaluate((e) => e.scrollWidth - e.clientWidth),
        ).toBeLessThanOrEqual(0)
        if (width <= 720)
          for (const control of await box.getByRole('button').all())
            expect(
              (await control.boundingBox())!.height,
            ).toBeGreaterThanOrEqual(44)
        await scan()
      }
      await check()
      await button(p, 'Delete').click()
      await expect(button(p, 'Keep project')).toBeFocused()
      await check()
      await keepProject(p)
      await expect(button(box, 'Rename')).toBeVisible()
      await p.keyboard.press('Escape')
      await expect(p.getByRole('dialog')).toHaveCount(0)
    }
  })
