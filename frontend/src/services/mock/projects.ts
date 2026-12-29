import {
  blankDocument,
  withoutCloudLink,
} from '../../editor/document/drawing-document'
import { readProject } from '../../persistence/project-files/project-reader'
import { samples } from '../sample-artworks'
import type { Item, ProjectService } from '../contracts'
import { remote } from './remote'

export const mockProjects: ProjectService = {
  async list(account) {
    if (!account) return []
    if (!navigator.onLine) throw Error('Mock cloud unavailable offline')
    return [
      ...remote.values(),
      ...samples
        .slice(0, 2)
        .map((s): Item => ({ ...s, id: 'demo-' + s.id, source: 'Mock cloud' })),
    ]
  },
  async open(item) {
    if (item.file) {
      const { document } = await readProject(item.file, () => true)
      // The upload may hold the title of the project it was recovered from.
      return {
        ...withoutCloudLink(document),
        id: crypto.randomUUID(),
        title: item.title,
      }
    }
    const img = new Image()
    img.src = item.preview!
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    c.getContext('2d')!.drawImage(img, 0, 0)
    const doc = blankDocument()
    doc.layers.unshift({
      ...doc.layers[0],
      id: crypto.randomUUID(),
      name: item.title,
      locked: true,
      png: c.toDataURL(),
    })
    return { ...doc, title: item.title, width: c.width, height: c.height }
  },
}
