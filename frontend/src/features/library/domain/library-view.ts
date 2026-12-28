import { reactive } from 'vue'
import type { Item } from '../../../services'
import { shownTitle } from '../../../shared/shown-title'
import { comparable } from './project-title'

export const FILTERS = ['Recent', 'Local', 'Mock cloud', 'Samples'] as const
export type Filter = (typeof FILTERS)[number]

export const ORDERS = ['newest', 'oldest', 'a-z', 'z-a'] as const
export type Order = (typeof ORDERS)[number]

export interface LibraryView {
  filter: Filter
  query: string
  order: Order
}

// Kept while the user visits other pages, until the page is reloaded.
export const libraryView = reactive<LibraryView & { list: boolean }>({
  filter: 'Recent',
  query: '',
  order: 'newest',
  list: false,
})

type Compare = (a: Item, b: Item) => number

// In the language of the browser, with numbers by value.
const names = new Intl.Collator(undefined, { numeric: true })
const byName: Compare = (a, b) =>
  names.compare(shownTitle(a.title), shownTitle(b.title))
const byDate: Compare = (a, b) => a.updatedAt - b.updatedAt

// Uses the first rule that tells two projects apart. The id comes last, so the order
// never depends on how the projects were read.
const by =
  (...rules: Compare[]): Compare =>
  (a, b) => {
    for (const rule of rules) {
      const result = rule(a, b)
      if (result) return result
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  }
const reversed =
  (rule: Compare): Compare =>
  (a, b) =>
    rule(b, a)
// Samples have no date, so they stay in the order they are given in.
const dated =
  (rule: Compare): Compare =>
  (a, b) =>
    a.source === 'Sample' && b.source === 'Sample' ? 0 : rule(a, b)

export const byNewest = dated(by(reversed(byDate), byName))
const compare: Record<Order, Compare> = {
  newest: byNewest,
  oldest: dated(by(byDate, byName)),
  'a-z': by(byName, reversed(byDate)),
  'z-a': by(reversed(byName), reversed(byDate)),
}

const belongsTo: Record<Filter, (item: Item) => boolean> = {
  Recent: (item) => item.source !== 'Sample',
  Local: (item) => item.source === 'Local',
  'Mock cloud': (item) => item.source === 'Mock cloud',
  Samples: (item) => item.source === 'Sample',
}

export function findProjects(
  items: readonly Item[],
  { filter, query, order }: LibraryView,
): Item[] {
  const text = comparable(query)
  return items
    .filter(
      (item) =>
        belongsTo[filter](item) &&
        comparable(shownTitle(item.title)).includes(text),
    )
    .sort(compare[order])
}
