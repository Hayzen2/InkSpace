import { blankDocument, type DrawingDocument } from '../editor/model'
import { unpackDocument, type LocalProject } from './projects'

export type Item = Omit<LocalProject, 'file'> & {
  file?: Blob
  source: 'Local' | 'Sample' | 'Mock cloud'
  author?: string
}
export const samples: Item[] = [
  ['1', 'Red Fuji', 'Katsushika Hokusai', 1001],
  ['6', 'Almond Blossom', 'Vincent van Gogh', 1185],
  ['wave', 'The Great Wave', 'Katsushika Hokusai', 1035],
  ['3', 'Plum Garden', 'Hiroshige · Van Gogh', 993],
].map(([id, title, author, height]) => ({
  id: String(id),
  title: String(title),
  author: String(author),
  preview: '/' + id + '.jpg',
  width: 1500,
  height: Number(height),
  updatedAt: 0,
  source: 'Sample',
}))

export interface AuthService {
  login(email: string, register: boolean): Promise<string>
  logout(): void
}
export const mockAuth: AuthService = {
  async login(email, register) {
    if (!navigator.onLine) throw Error('Offline. Use the local studio.')
    if (email === 'error@example.com')
      throw Error(
        register ? 'Demo account already exists' : 'Demo sign-in failed',
      )
    return email
  },
  logout() {
    remote.clear()
  },
}
export interface ProjectService {
  list(account: string): Promise<Item[]>
  open(item: Item): Promise<DrawingDocument>
}
const remote = new Map<string, Item>()
export const projects: ProjectService = {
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
      const doc = await unpackDocument(item.file)
      if (item.source !== 'Local') {
        doc.id = crypto.randomUUID()
        delete doc.cloudId
      }
      return doc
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
export interface SyncService {
  upload(
    item: LocalProject,
    replace: boolean,
  ): Promise<'Pending' | 'Conflict' | 'Simulated'>
}
export const sync: SyncService = {
  async upload(item, replace) {
    if (!navigator.onLine) return 'Pending'
    if (remote.has(item.id) && !replace) return 'Conflict'
    remote.set(item.id, { ...item, source: 'Mock cloud' })
    return 'Simulated'
  },
}
export function download(data: Blob | string, name: string) {
  const link = document.createElement('a')
  link.href = typeof data === 'string' ? data : URL.createObjectURL(data)
  link.download = name
  link.click()
  if (typeof data !== 'string')
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
