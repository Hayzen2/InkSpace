// Earlier builds stay open in tabs while this version moves their projects. Their
// saves must never reach what this version stores.
// Runs only when EARLIER_BUILDS_URL points at a build server (see test-support) that
// serves this build first, then the builds named in EARLIER_BUILDS.
import { expect, test } from '@playwright/test'
import { databaseContent } from './test-support/project-database'
import {
  button,
  card,
  draw,
  isSaved,
  manage,
  openLibrary,
  openProject,
} from './test-support/studio-actions'

test.use({ baseURL: process.env.EARLIER_BUILDS_URL })

for (const build of (process.env.EARLIER_BUILDS ?? '')
  .split(',')
  .filter(Boolean))
  test(`${build} keeps to its own store`, async ({
    page: p,
    context,
    browserName,
  }) => {
    test.skip(
      build === '31e7896' && browserName === 'webkit',
      'This build stores Blobs, which WebKit refuses in a test profile',
    )
    const old = await context.newPage()
    const drawing = old.getByLabel(/^(Artwork|Drawing canvas)$/)
    async function startOld() {
      await old.goto('/?build=' + build)
      // The first build opens with a canvas instead of a start page.
      if (build === '31e7896') {
        await expect(old.getByText('Opening studio...')).toHaveCount(0)
        await old.waitForTimeout(500)
        await draw(old, 0.3, drawing)
      } else await button(old, 'Start drawing').click()
      await oldSaved()
    }
    const oldSaved = async () => {
      // The save of the last change, not of an earlier one.
      await old.waitForTimeout(1500)
      await expect(old.getByText(/Saved (locally|on this device)/)).toBeVisible(
        {
          timeout: 15000,
        },
      )
    }
    await startOld()
    await draw(old, 0.4, drawing)
    await oldSaved()
    const [original] = (await databaseContent(old)).projects

    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(1)
    const moved = await databaseContent(p)
    expect(moved.projects).toEqual([])
    expect(moved.files).toEqual([{ id: original.id, file: original.file }])

    // The old tab goes on, on top of the new database.
    await draw(old, 0.6, drawing)
    await oldSaved()
    const { projects: late, ...after } = await databaseContent(p)
    expect(late.map((row) => row.id)).toEqual([original.id])
    expect(late[0].file).not.toEqual(original.file)
    expect({ ...after, projects: [] }).toEqual(moved)

    // A project deleted here does not come back through the old tab.
    await openProject(p, original.title)
    await openLibrary(p)
    await manage(p, original.title)
    p.once('dialog', (question) => question.accept())
    await button(p, 'Delete').click()
    await expect(p.getByRole('article')).toHaveCount(0)
    await draw(old, 0.7, drawing)
    await oldSaved()
    await openLibrary(p)
    await expect(p.getByText('Your first canvas awaits')).toBeVisible()
    await button(p, 'Recover as copies').click()
    await expect(card(p, original.title + ' (older tab)')).toBeVisible()

    // The old build still starts, sees no moved project, and keeps the version.
    const before = await databaseContent(p)
    await startOld()
    const end = await databaseContent(p)
    expect(end.projects).toHaveLength(1)
    expect({ ...end, projects: [] }).toEqual(before)
    expect(end.version).toBe(20)
    // Its new project is an ordinary one, and moves at the next visit.
    await openLibrary(p)
    await expect(p.getByRole('article')).toHaveCount(2)
    await openProject(p, original.title)
    await isSaved(p)
  })
