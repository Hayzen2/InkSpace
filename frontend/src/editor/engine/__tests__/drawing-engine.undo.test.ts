import { describe, expect, it } from 'vitest'
import {
  openNow,
  pixels,
  project,
  setup,
  stroke,
  stateOf,
} from '../../test-support/engine-test-kit'
import { RasterAllocationError } from '../../raster/raster-factory'

describe('DrawingEngine undo and redo', () => {
  it('restores the earlier pixels through a new raster', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const before = pixels(t, 0)
    stroke(t)
    const after = pixels(t, 0)
    expect(after).not.toBe(before)
    const original = t.rasters.fake.created[0]
    const undo = t.engine.undo()
    expect(stateOf(t.engine)).toBe('restoring')
    // The entry stays in history until the restore commits.
    expect(t.engine.strokes()).toHaveLength(1)
    await t.decoder.drain()
    await undo
    expect(stateOf(t.engine)).toBe('idle')
    expect(pixels(t, 0)).toBe(before)
    expect(t.engine.canRedo()).toBe(true)
    expect(original.data.length).toBe(0)
    expect(t.rasters.live).toBe(1)
    const redo = t.engine.redo()
    await t.decoder.drain()
    await redo
    expect(pixels(t, 0)).toBe(after)
  })

  it('keeps the layer and the history entry when decoding the snapshot fails', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const drawn = pixels(t, 0)
    const undo = t.engine.undo()
    t.decoder.reject(0)
    await expect(undo).rejects.toThrow('Could not decode')
    expect(stateOf(t.engine)).toBe('idle')
    expect(pixels(t, 0)).toBe(drawn)
    expect(t.engine.strokes()).toHaveLength(1)
    expect(t.engine.canUndo()).toBe(true)
    expect(t.rasters.live).toBe(1)
  })

  it('keeps the layer when the temporary raster cannot be allocated', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const drawn = pixels(t, 0)
    t.failAllocation()
    const undo = t.engine.undo()
    t.decoder.resolve(0)
    await expect(undo).rejects.toBeInstanceOf(RasterAllocationError)
    expect(pixels(t, 0)).toBe(drawn)
    expect(t.engine.strokes()).toHaveLength(1)
    expect(t.rasters.live).toBe(1)
  })

  it('restores a blank layer without decoding', async () => {
    const t = setup()
    await openNow(t, project('a', ['']))
    const blank = pixels(t, 0)
    stroke(t)
    await t.engine.undo()
    expect(t.decoder.pending).toBe(0)
    expect(pixels(t, 0)).toBe(blank)
  })

  it('a restore overtaken by an open changes nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    const a = t.engine.activeDocument!
    stroke(t)
    const drawn = pixels(t, 0)
    const undo = t.engine.undo()
    const open = t.engine.open(project('b', ['']))
    await expect(open).resolves.toBe('opened')
    t.decoder.resolve(0)
    await undo
    expect(t.engine.activeDocument?.meta()?.id).toBe('b')
    expect(t.engine.canRedo()).toBe(false)
    expect(stateOf(t.engine)).toBe('idle')
    expect(t.rasters.live).toBe(2)
    t.engine.show(a)
    expect(pixels(t, 0)).toBe(drawn)
    expect(t.engine.canUndo()).toBe(true)
  })

  it('a restore overtaken by dispose changes nothing', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    const undo = t.engine.undo()
    t.engine.dispose()
    t.decoder.resolve(0)
    await expect(undo).resolves.toBeUndefined()
    expect(t.rasters.live).toBe(0)
  })

  it('ignores undo while a restore is running', async () => {
    const t = setup()
    await openNow(t, project('a', ['#ff0000']))
    stroke(t)
    stroke(t)
    const first = t.engine.undo()
    await t.engine.undo()
    expect(t.decoder.pending).toBe(1)
    await t.decoder.drain()
    await first
    expect(t.engine.strokes()).toHaveLength(1)
  })
})
