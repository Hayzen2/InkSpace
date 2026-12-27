// Small stored projects for the library specs.
import type { BrowserContext } from '@playwright/test'
import {
  archiveOf,
  pngUrl,
} from '../../src/persistence/test-support/project-samples'
import { createDatabase, type ProjectRow } from './project-database'

export function projectFile(id: string, name: string, changes: object = {}) {
  const { width = 40, height = 30 } = changes as {
    width?: number
    height?: number
  }
  return archiveOf({
    version: 1,
    id,
    title: name,
    width,
    height,
    background: '#ffffff',
    layers: [
      {
        id: 'layer',
        name: 'Layer 1',
        visible: true,
        opacity: 1,
        png: pngUrl(width, height),
      },
    ],
    ...changes,
  })
}

const small = [...projectFile('small', 'Small')]
const picture = pngUrl(40, 30)

// A project with a good thumbnail. The file is that of another project when nothing
// about it matters.
export const row = (
  id: string,
  changes: Partial<ProjectRow> = {},
): ProjectRow => ({
  id,
  title: id,
  updatedAt: Date.UTC(2026, 0, 2, 12),
  preview: picture,
  width: 40,
  height: 30,
  file: small,
  ...changes,
})
export const fullRow = (
  id: string,
  changes: Partial<ProjectRow> = {},
  content: object = {},
) =>
  row(id, {
    file: [...projectFile(id, changes.title ?? id, content)],
    ...changes,
  })

// A page of the app's origin that does not run the app.
export async function outside(context: BrowserContext) {
  const page = await context.newPage()
  await page.goto('/ink.svg')
  return page
}
export async function seed(context: BrowserContext, rows: ProjectRow[]) {
  const tool = await outside(context)
  await createDatabase(tool, rows)
  return tool
}
