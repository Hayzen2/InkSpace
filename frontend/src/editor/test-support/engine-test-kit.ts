// A drawing engine with small fake canvases and a decoder the test settles by hand.
import { expect } from 'vitest'
import { DrawingEngine, type SessionChange } from '../engine/drawing-engine'
import type { DrawingDocument } from '../document/drawing-document'
import type { Layer } from '../document/document-state'
import type { Point } from '../geometry'
import { markLayerChanged } from '../raster/layer-image'
import {
  asCanvas,
  asContainer,
  canvasContainer,
  pixelCanvas,
  type PixelCanvas,
} from './pixel-canvas'
import { deferredDecode, fakePng } from './fake-decoder'
import { fakeRasterFactory, type FakeCanvasOptions } from './fake-rasters'
import { manualScheduler } from './scheduling'

export const W = 8
export const H = 6

export function project(
  id: string,
  colors: string[],
  size = { width: W, height: H },
): DrawingDocument {
  return {
    version: 1,
    id,
    title: `Project ${id}`,
    width: size.width,
    height: size.height,
    background: '#ffffff',
    layers: colors.map((color, i) => ({
      id: `${id}-L${i + 1}`,
      name: `Layer ${i + 1}`,
      visible: true,
      opacity: 1,
      png: color ? fakePng(size.width, size.height, color) : '',
    })),
  }
}

type Client = { clientX: number; clientY: number }

export function setup(options: FakeCanvasOptions & { budget?: number } = {}) {
  const rasterOptions = { ...options }
  const rasters = fakeRasterFactory(rasterOptions)
  const container = canvasContainer()
  // Shown at one screen pixel per document pixel. Tests may change the mapping.
  const view: { toDocument(client: Client): Point | null } = {
    toDocument: ({ clientX, clientY }) => ({ x: clientX, y: clientY }),
  }
  const decoder = deferredDecode()
  const scheduler = manualScheduler()
  const engine = new DrawingEngine(asContainer(container), {
    toDocument: (client) => view.toDocument(client),
    rasters,
    scheduler,
    decode: decoder.decode,
    createDisplay: () => asCanvas(pixelCanvas(1, 1)),
    instrument: 'off',
    checkInvariants: true,
  })
  const docEvents: string[] = []
  const sessionEvents: SessionChange[] = []
  engine.onDocumentChange = (c) => docEvents.push(c.kind)
  engine.onSessionChange = (c) => sessionEvents.push(c)
  const notices: string[] = []
  engine.onNotice = (m) => notices.push(m)
  // Makes the n-th allocation from now fail.
  const failAllocation = (n = 1) => {
    rasterOptions.failOn = rasters.fake.count() + n
  }
  return {
    engine,
    view,
    rasters,
    container,
    // The canvas on the screen, which the engine may exchange.
    get display() {
      return container.children[0]
    },
    decoder,
    scheduler,
    docEvents,
    sessionEvents,
    notices,
    failAllocation,
  }
}

// Which kind of work the engine does, as its rules see it.
export const stateOf = (engine: DrawingEngine) => engine['_state']

export async function openNow(
  t: EngineSetup,
  data: DrawingDocument,
  options?: Parameters<DrawingEngine['open']>[1],
) {
  const result = t.engine.open(data, options)
  await t.decoder.drain()
  return result
}

export function pen(x: number, y: number) {
  return {
    clientX: x,
    clientY: y,
    pointerType: 'pen',
    pressure: 1,
    button: 0,
  } as unknown as PointerEvent
}

export const brush = {
  color: '#0000ff',
  size: 4,
  opacity: 100,
  stabilize: 0,
  eraser: false,
  curve: 1,
  pressure: false,
  spacing: 25,
  hardness: 100,
}

export function stroke(t: EngineSetup) {
  expect(t.engine.begin(pen(2, 2), brush)).toBe(true)
  t.engine.move(pen(5, 3))
  t.engine.end()
}

// Gives a layer different pixels everywhere, so that a wrong position is noticed.
export function fillWithNumbers({ raster }: Layer, n: number) {
  markLayerChanged(raster)
  const { data } = raster.canvas as unknown as PixelCanvas
  for (let i = 0; i < data.length; i++) data[i] = (i * 7 + n * 31) % 256
  // A transparent pixel has no color.
  for (let i = 3; i < data.length; i += 4) if (!data[i]) data.fill(0, i - 3, i)
}

export const pixels = (t: EngineSetup, layer: number) =>
  t.engine.preview(t.engine.list()[layer].id, W)

export type EngineSetup = ReturnType<typeof setup>
