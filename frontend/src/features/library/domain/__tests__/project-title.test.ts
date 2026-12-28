import { describe, expect, it } from 'vitest'
import { cleanTitle, comparable, copyTitle, isNewTitle } from '../project-title'
import { shownTitle } from '../../../../shared/shown-title'

describe('cleanTitle', () => {
  it.each([
    ['  Study  ', 'Study'],
    ['A   long\t name', 'A long name'],
    ['Two\r\nlines', 'Two lines'],
    ['Cafe\u0301', 'Caf\u00e9'],
    [' \n ', ''],
    ['🎨 Ünïcode <b>', '🎨 Ünïcode <b>'],
    ['مشروع', 'مشروع'],
  ])('turns %j into %j', (text, cleaned) =>
    expect(cleanTitle(text)).toBe(cleaned),
  )
})

describe('isNewTitle', () => {
  it.each([
    ['', false],
    ['   ', false],
    ['Study', false],
    ['  Study ', false],
    ['study', true],
    ['Study 2', true],
    ['x'.repeat(100), true],
    ['x'.repeat(101), false],
    [' ' + 'x'.repeat(100) + ' ', true],
    // Counted as the text field counts: an emoji is two.
    ['🎨'.repeat(50), true],
    ['🎨'.repeat(51), false],
  ])('for %j is %s', (text, expected) =>
    expect(isNewTitle(text, 'Study')).toBe(expected),
  )

  it('leaves a longer imported name alone until it is changed', () => {
    const long = 'y'.repeat(140)
    expect(isNewTitle(long, long)).toBe(false)
    expect(isNewTitle('y'.repeat(99), long)).toBe(true)
  })
})

it('shows a project without a name as Untitled', () => {
  expect(shownTitle('')).toBe('Untitled')
  expect(shownTitle('  ')).toBe('Untitled')
  expect(shownTitle('Study')).toBe('Study')
})

it('compares without case, extra spaces and Unicode form, but with accents', () => {
  expect(comparable('  CAFE\u0301  Noir')).toBe(comparable('caf\u00e9 noir'))
  expect(comparable('cafe')).not.toBe(comparable('caf\u00e9'))
})

describe('copyTitle', () => {
  it.each<[string, string[], string]>([
    ['Name', [], 'Name copy'],
    ['Name', ['Name', 'Name copy'], 'Name copy 2'],
    ['Name', ['Name copy', 'Name copy 2'], 'Name copy 3'],
    // The first free name, also when it lies in a gap.
    ['Name', ['Name copy', 'Name copy 3'], 'Name copy 2'],
    ['Name copy', ['Name', 'Name copy'], 'Name copy 2'],
    ['Name copy 2', ['Name copy', 'Name copy 2'], 'Name copy 3'],
    // The list may not know the project that is copied yet.
    ['Hard copy', [], 'Hard copy 2'],
    ['Copy', [], 'Copy copy'],
    ['copy', [], 'copy copy'],
    ['Name copy 1', [], 'Name copy 1 copy'],
    ['', [], 'Untitled copy'],
  ])('names the copy of %j beside %j', (title, used, expected) =>
    expect(copyTitle(title, used)).toBe(expected),
  )

  it('shortens a long name to fit', () => {
    const long = 'x'.repeat(100)
    const first = copyTitle(long, [long])
    expect(first).toBe('x'.repeat(95) + ' copy')
    const second = copyTitle(first, [long, first])
    expect(second).toBe('x'.repeat(93) + ' copy 2')
    expect(copyTitle('y'.repeat(300), [])).toHaveLength(100)
  })

  it('never splits a character or leaves a space before the ending', () => {
    // Five code points that show as one picture, eight units long.
    const family = '👨‍👩‍👧'
    const copy = copyTitle(family.repeat(20), [])
    expect(copy).toBe(family.repeat(11) + ' copy')
    expect(copyTitle('x'.repeat(94) + ' ' + 'y'.repeat(20), [])).toBe(
      'x'.repeat(94) + ' copy',
    )
  })
})
