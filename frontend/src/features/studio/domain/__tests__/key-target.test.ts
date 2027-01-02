import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { keyTarget, usesEnter } from '../key-target'

// Just enough of an element to be found by simple selectors.
class FakeElement {
  constructor(
    readonly selectors: string[],
    readonly parent?: FakeElement,
  ) {}
  matches(list: string) {
    return list.split(',').some((selector) => {
      if (!/^[\w.-]*(\[[\w-]+(=[\w-]+)?\])?$/.test(selector))
        throw new Error(`Unsupported selector ${selector}`)
      return this.selectors.includes(selector)
    })
  }
  closest(list: string): FakeElement | null {
    return this.matches(list) ? this : (this.parent?.closest(list) ?? null)
  }
}
beforeEach(() => vi.stubGlobal('Element', FakeElement))
afterEach(() => vi.unstubAllGlobals())

const target = (selectors: string[], parent?: FakeElement) =>
  new FakeElement(selectors, parent) as unknown as EventTarget
const input = (type: string) => target(['input', `input[type=${type}]`])

it('sorts every kind of focused element', () => {
  const page = new FakeElement(['body'])
  const viewport = new FakeElement(['.viewport'], page)
  const kinds = {
    canvas: [null, page, viewport] as unknown[],
    control: [
      target(['button'], page as never),
      target(['button', '[role=tab]']),
      input('checkbox'),
      input('radio'),
      input('range'),
      // The edge of the inspector.
      target(['[role=separator]']),
      // The crop frame lies over the canvas and has arrow keys of its own.
      target(['[role=group]'], viewport),
    ] as unknown[],
    text: [
      input('text'),
      target(['input']),
      input('number'),
      input('color'),
      target(['textarea']),
      target(['button', '[role=combobox]']),
      target(['[role=option]'], new FakeElement(['[role=listbox]'])),
    ] as unknown[],
  }
  for (const [kind, targets] of Object.entries(kinds))
    for (const each of targets)
      expect([each, keyTarget(each as EventTarget | null)]).toEqual([
        each,
        kind,
      ])
})

it('leaves Enter to the elements that react to it', () => {
  const summary = target(['summary'])
  for (const each of [target(['button']), target(['a']), summary])
    expect(usesEnter(each)).toBe(true)
  // An icon inside a button.
  expect(usesEnter(target(['svg'], summary as never))).toBe(true)
  for (const each of [null, target(['body']), input('range')])
    expect(usesEnter(each)).toBe(false)
  expect(usesEnter(target(['[role=group]']))).toBe(false)
})
