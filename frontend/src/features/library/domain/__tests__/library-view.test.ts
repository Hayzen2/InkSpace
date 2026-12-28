import { describe, expect, it } from 'vitest'
import type { Item } from '../../../../services'
import { samples } from '../../../../services/sample-artworks'
import { byNewest, findProjects, type Order } from '../library-view'

const item = (
  title: string,
  updatedAt = 1,
  id = title,
  source: Item['source'] = 'Local',
): Item => ({ id, title, updatedAt, source })
const names = (items: Item[]) => items.map((i) => i.title)
const find = (items: Item[], query = '', order: Order = 'newest') =>
  findProjects(items, { filter: 'Recent', query, order })

function permutations<T>(list: T[]): T[][] {
  if (list.length < 2) return [list]
  return list.flatMap((first, i) =>
    permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [
      first,
      ...rest,
    ]),
  )
}

describe('search', () => {
  const items = [
    item('Cafe\u0301 Noir'),
    item('Untitled illustration'),
    item(''),
  ]
  it.each([
    [' untitled ', ['Untitled illustration', '']],
    ['   ', ['', 'Cafe\u0301 Noir', 'Untitled illustration']],
    ['Caf\u00e9', ['Cafe\u0301 Noir']],
    ['caf\u00e9   noir', ['Cafe\u0301 Noir']],
    ['cafe', []],
    ['ILLU', ['Untitled illustration']],
  ])('%j finds %j', (query, found) =>
    expect(names(find(items, query)).sort()).toEqual([...found].sort()),
  )
})

it('filters by source', () => {
  const items = [
    item('Here'),
    item('Away', 1, 'a', 'Mock cloud'),
    item('Shown', 0, 's', 'Sample'),
  ]
  const shown = (filter: 'Recent' | 'Local' | 'Mock cloud' | 'Samples') =>
    names(findProjects(items, { filter, query: '', order: 'a-z' }))
  expect(shown('Recent')).toEqual(['Away', 'Here'])
  expect(shown('Local')).toEqual(['Here'])
  expect(shown('Mock cloud')).toEqual(['Away'])
  expect(shown('Samples')).toEqual(['Shown'])
})

describe('order', () => {
  const items = [
    item('Canvas 10', 3, 'a'),
    item('Canvas 2', 3, 'b'),
    item('Beta', 5, 'c'),
    item('Beta', 7, 'd'),
    item('Beta', 7, 'e'),
  ]
  const expected: Record<Order, string> = {
    newest: 'decba',
    oldest: 'bacde',
    'a-z': 'decba',
    'z-a': 'abdec',
  }
  for (const order of ['newest', 'oldest', 'a-z', 'z-a'] as const)
    it(`${order} is the same for every order the projects were read in`, () => {
      for (const list of permutations(items))
        expect(
          find(list, '', order)
            .map((i) => i.id)
            .join(''),
        ).toBe(expected[order])
    })

  it('orders a project without a name as it is shown', () => {
    expect(
      names(find([item('Zebra'), item(''), item('Apple')], '', 'a-z')),
    ).toEqual(['Apple', '', 'Zebra'])
  })

  it('keeps the given order of samples by date, but not by name', () => {
    const show = (order: Order) =>
      names(findProjects(samples, { filter: 'Samples', query: '', order }))
    expect(show('newest')).toEqual(names(samples))
    expect(show('oldest')).toEqual(names(samples))
    expect(show('a-z')[0]).toBe('Almond Blossom')
    expect(show('z-a')[0]).toBe('The Great Wave')
  })

  it('does not change the list it is given', () => {
    const list = Object.freeze([...items]) as Item[]
    find(list)
    expect([...list].sort(byNewest).map((i) => i.id)).toEqual([...'decba'])
  })
})
