import { describe, expect, it } from 'vitest'
import { EditHistory, type EditStep } from '../edit-history'

const whole = { x: 0, y: 0, width: 8, height: 6 }
const stroke = (name: string): EditStep => ({
  kind: 'stroke',
  layerId: 'layer',
  before: `before ${name}`,
  after: `after ${name}`,
  region: whole,
  paintedBefore: null,
})
const dpi = (before: number, after: number): EditStep => ({
  kind: 'properties',
  before: { dpi: before },
  after: { dpi: after },
})

describe('EditHistory', () => {
  it('goes back and forth through steps of every kind in their order', () => {
    const history = new EditHistory()
    const steps = [stroke('1'), dpi(96, 300), stroke('2')]
    for (const step of steps) history.add(step)
    for (const step of [...steps].reverse()) {
      expect(history.nextUndo()).toBe(step)
      history.confirmUndo()
    }
    expect(history.canUndo).toBe(false)
    expect(history.nextUndo()).toBeUndefined()
    for (const step of steps) {
      expect(history.nextRedo()).toBe(step)
      history.confirmRedo()
    }
    expect(history.canRedo).toBe(false)
    expect(history.entries).toEqual(steps)
  })

  it('the thirteenth step of any kind removes the oldest', () => {
    const history = new EditHistory()
    const first = stroke('first')
    const second = dpi(96, 97)
    history.add(first)
    history.add(second)
    for (let i = 3; i <= 12; i++)
      history.add(i % 2 ? stroke(`${i}`) : dpi(i, i + 1))
    expect(history.entries).toHaveLength(12)
    expect(history.entries[0]).toBe(first)
    history.add(dpi(1, 2))
    expect(history.entries).toHaveLength(12)
    expect(history.entries[0]).toBe(second)
  })

  it('a new step removes redo', () => {
    const history = new EditHistory()
    history.add(stroke('1'))
    history.confirmUndo()
    expect(history.canRedo).toBe(true)
    history.add(dpi(96, 300))
    expect(history.canRedo).toBe(false)
    expect(history.entries).toHaveLength(1)
  })

  it('names the images of strokes only', () => {
    const history = new EditHistory()
    history.add(stroke('1'))
    history.add(dpi(96, 300))
    history.add(stroke('2'))
    history.confirmUndo()
    expect(history.images()).toEqual([
      'before 1',
      'after 1',
      'before 2',
      'after 2',
    ])
    history.clear()
    expect(history.images()).toEqual([])
    expect([history.canUndo, history.canRedo]).toEqual([false, false])
  })
})
