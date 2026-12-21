import type { Item } from './services/contracts'

/** Sample artworks shown on the welcome page and in the library. Product content, not a mock. */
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
