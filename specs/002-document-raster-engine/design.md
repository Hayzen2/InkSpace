# F002 — Document and Raster Rendering Engine: Technical Design

| Field | Value |
|---|---|
| Specification | [spec.md](spec.md) |
| Plan | [implementation-plan.md](implementation-plan.md) |
| Baseline | `main` at `c86eec7` |
| Status | Revision 4: matches the implementation. D1–D9 approved on 2026-12-21. Under the scope adjustment of 2026-12-22 (spec §16), `B_max` is the approved provisional 1 GiB ceiling and the §6.4 calibration moves to F029. |

Diagram convention: **solid** nodes exist in `c86eec7`; **dashed** nodes are proposed by F002.

---

## 1. Architecture overview

F002 keeps the editor's shape (Vue → `DrawingEngine` facade → Canvas 2D, with the WASM brush as an optional accelerator) and splits the 530-line engine along responsibilities that are present today but tangled:

| Module | Responsibility | DOM needed |
|---|---|---|
| `editor/model.ts` (existing, extended) | `DrawingDocument` v1, limits, file validation, layer normalization | No |
| `editor/geometry.ts` (new) | Rectangles, brush footprint bounds, client → document conversion | No |
| `editor/raster.ts` (new) | Raster interface, Canvas 2D factory, accounting, memory estimates, budget | Factory only |
| `editor/document.ts` (new) | In-memory document, active layer, validated mutations, change descriptors, invariants | No |
| `editor/renderer.ts` (new) | Region compositing, dirty rectangle, frame scheduling, preview cache | Display only |
| `editor/engine.ts` (existing, slimmed) | Facade: lifecycle state machine, open/serialize, strokes and history, notifications, WASM fallback | Yes |
| `editor/wasm-brush.ts` (existing) | WASM adapter with the two-phase patch contract | Yes |
| `lib/save-queue.ts` (new) | Per-project write queue with sequence numbers, so older snapshots never overwrite newer ones | No |

### Diagram 1 — Component architecture

```mermaid
flowchart LR
  subgraph Vue["Vue editor (existing)"]
    App["App.vue<br/>open · import · export · rename"]
    WS["Workspace.vue<br/>canvas · navigator · footer"]
    LP["Layers.vue"]
    IN["input.ts"]
    ST["lib/studio.ts<br/>engine · doc · revision · session · autosave"]
  end
  subgraph Engine["Drawing engine"]
    FA["engine.ts facade<br/>lifecycle · strokes · history"]
    DOC["document.ts<br/>DocumentState"]:::new
    REN["renderer.ts<br/>Renderer · compositeRegion"]:::new
    RAS["raster.ts<br/>factory · estimates · budget"]:::new
    GEO["geometry.ts"]:::new
    MOD["model.ts<br/>v1 · validate"]
  end
  subgraph Browser
    C2D["Canvas 2D"]
    WB["wasm-brush.ts"]
    RS["Rust paint_patch"]
  end
  PJ["lib/projects.ts<br/>.inkproj · IndexedDB"]
  App --> ST
  WS --> FA
  LP --> FA
  IN --> FA
  ST --> FA
  FA -->|"onDocumentChange"| ST
  FA -->|"onSessionChange"| ST
  FA --> DOC
  FA --> REN
  FA --> GEO
  DOC --> RAS
  FA --> MOD
  REN --> DOC
  RAS --> C2D
  REN --> C2D
  FA -->|"if loaded"| WB --> RS
  FA -->|"fallback"| C2D
  ST --> PJ
  classDef new stroke-dasharray: 5 5
```

The two notification edges replace today's single `onChange`.

## 2. Component responsibilities

- **Vue**: UI state, event wiring, metadata display, confirmations and notices. Never holds pixel data.
- **`lib/studio.ts`**: `engine` (shallow ref), `doc` (metadata), `revision` (document changes), `session` (session changes), autosave with id/revision isolation.
- **Facade**: the only API Vue calls; owns lifecycle state, generation, `DocumentState`, `Renderer`, `RasterFactory`, stroke, history, WASM handle; turns change descriptors into invalidations and notifications.
- **`DocumentState`**: metadata, ordered layers, active layer, validation, invariants. Synchronous only.
- **`RasterFactory`**: creation with probe, release, counting, estimates, budget.
- **`Renderer`**: display context, pending rectangle, single frame, compositing, preview cache.
- **Rust/WASM**: brush kernel only (unchanged).

## 3. Module and directory structure

```text
frontend/src/editor/
├── model.ts / model.test.ts         existing · + normalizeLayer, denormalizeLayer, compatibility tests
├── fixtures/                         new · baseline-v1.inkproj and baseline-v1.pixels.json (captured from c86eec7),
│                                           baseline-validate.ts (frozen copy of the c86eec7 validator, tests only)
├── geometry.ts / .test.ts            new
├── raster.ts / .test.ts              new
├── document.ts / .test.ts            new
├── renderer.ts / .test.ts            new
├── engine.ts                         existing · refactored
├── engine.lifecycle.test.ts          new · state table, generations, atomicity, dispose, notifications
├── engine.strokes.test.ts            new · regions, no-op strokes, WASM contract
├── wasm-brush.ts / .test.ts          existing / new · two-phase contract, load failures
├── test-support.ts                   new · fakes (imported only by tests)
frontend/src/lib/
├── save-queue.ts / .test.ts          new · per-project write ordering
frontend/tests/
├── engine.spec.ts                    new · cross-browser engine behaviour
├── compat.spec.ts                    new · opt-in, runs against a baseline build (COMPAT_BASE_URL)
├── stack/wasm.spec.ts                new · Docker stack, actual WASM drawing
└── perf/engine.spec.ts               new · opt-in performance and capacity (PERF=1)
```

## 4. Document domain model

```ts
export type BlendMode = 'source-over' | 'multiply' | 'screen' | 'overlay'
export type Background = 'transparent' | `#${string}`

export interface DocumentMeta {
  readonly id: string
  readonly cloudId?: string
  readonly title: string
  readonly width: number
  readonly height: number
  readonly dpi: number
  readonly background: Background
}
export interface LayerProps { name: string; visible: boolean; opacity: number; locked: boolean; blend: BlendMode }
export interface Layer extends Readonly<LayerProps> {
  readonly id: string
  readonly raster: RasterSurface
  readonly version: number          // increases on pixel or property change
}
export type LayerInfo = { id: string } & LayerProps   // plain copy for Vue
```

| Category | Owner | Persisted | Notification | Examples |
|---|---|---|---|---|
| Document | `DocumentState` | yes (v1) | `onDocumentChange` → revision, unsaved, autosave | metadata, layer props, pixels, order |
| Editing session | facade | no | `onSessionChange` → `session` | active layer, state, history availability, brush mode, integrity, document session number |
| Render | `Renderer` | no | none | pending rectangle, frame, preview cache |
| UI | Vue / Pinia | preferences only | Vue reactivity | tool, brush, zoom, pan, panels, theme |

### Diagram 2 — Document and layer data relationships

```mermaid
classDiagram
  class DrawingDocument_v1 {
    version: 1
    id, cloudId?, title
    width, height, dpi?, background?
    layers: SavedLayer[]
  }
  class SavedLayer {
    id, name, visible, opacity
    locked?, blend?
    png: data URL or empty
  }
  class DocumentState {
    meta: DocumentMeta
    layers: Layer[] bottom→top
    activeId
    visualVersion
  }
  class Layer {
    id
    LayerProps
    version
  }
  class RasterSurface {
    width, height, bytes
    ctx
    release()
  }
  class RasterFactory {
    live, liveBytes, budget
    create(w, h)
    estimate(request)
  }
  DrawingDocument_v1 "1" o-- "1..40" SavedLayer
  DocumentState "1" o-- "1..40" Layer
  Layer "1" --> "1" RasterSurface : owns
  RasterFactory ..> RasterSurface : creates, counts
  DrawingDocument_v1 ..> DocumentState : open decodes
  DocumentState ..> DrawingDocument_v1 : serialize encodes
```

Only `DrawingDocument_v1` and `SavedLayer` exist today.

## 5. Lifecycle state model

### 5.1 States and transitions

`state ∈ { empty, idle, opening, drawing, restoring, disposed }`, plus `document: DocumentState | null` and `generation: number`. The permitted-operation table is spec FR-LIFE-02; the facade implements it with one guard per operation kind.

```ts
type EngineState = 'empty' | 'idle' | 'opening' | 'drawing' | 'restoring' | 'disposed'
type OpenResult = 'opened' | 'superseded' | 'disposed'
const BUSY = 'Wait for the current edit to finish'
```

### Diagram 8 — Engine lifecycle and disposal

```mermaid
stateDiagram-v2
  [*] --> empty: new DrawingEngine(display)
  empty --> opening: open()
  idle --> opening: open()
  drawing --> opening: open() commits the stroke first
  restoring --> opening: open() cancels the restore
  opening --> opening: newer open() supersedes
  opening --> idle: newest open swaps in
  opening --> idle: open fails, previous document kept
  opening --> empty: open fails, no previous document
  idle --> drawing: begin()
  drawing --> idle: end() or stroke aborted
  idle --> restoring: undo() or redo()
  restoring --> idle: restore committed or failed
  drawing --> restoring: brush write failed, restore from stroke start
  empty --> disposed: dispose()
  idle --> disposed: dispose()
  opening --> disposed: dispose()
  drawing --> disposed: dispose()
  restoring --> disposed: dispose()
  disposed --> [*]
```

All of it is proposed; today only a `busy` flag for undo/redo exists. A continuation whose generation is stale has no transition: it never moves the state, because the newer operation owns it.

### 5.2 Open with generations

```text
async open(data, { growth = false, allowOverBudget = false }) → OpenResult
  if state == disposed: throw
  if state == drawing: end()                              // commit as a normal stroke
  gen = ++generation                                      // supersedes an older open or a restore
  releaseInflight()                                       // synchronously frees the superseded open's rasters
  state = 'opening'; emitSession('state')
  try:
    validateDocument(data); normalized = normalize(data)
    est = factory.estimate({ kind: growth ? 'new' : 'open', next })   // live bytes read inside
    if est.over and (growth or not allowOverBudget): throw RasterBudgetError(est)
    inflight = { gen, rasters: [] }
    for layer in normalized.layers:
      r = factory.create(w, h); inflight.rasters.push(r)
      image = await decodeImage(layer.png)                // may resolve or reject late
      if stale(gen): return staleResult()                 // nothing to release: the superseder did it
      drawInto(r, image)
    next = DocumentState.fromLayers(meta, layersWith(inflight.rasters)); inflight = null
    old = document
    try renderer.attach(next)                             // cancels old frame, drops pending rect, resizes, renders
    catch e: renderer.attach(old); release(next rasters); throw e    // attach(null) clears the display
    document = next; history = []; future = []; release(old rasters)
    session++; integrity = 'ok'
    state = 'idle'; emitSession('state', 'active-layer', 'history', 'session', 'integrity')
    return 'opened'
  catch e:
    if stale(gen): return staleResult()                   // a late rejection is not an error any more
    releaseInflight()
    state = document ? 'idle' : 'empty'; emitSession('state')
    throw e

stale(gen)    = gen != generation or state == disposed
staleResult() = state == disposed ? 'disposed' : 'superseded'
releaseInflight(): if inflight: release(inflight.rasters); inflight = null
```

A stale open never touches `state`, `document`, history, the renderer or notifications; the operation that moved the generation owns them. `dispose()` also calls `releaseInflight()`, so a superseded or disposed open's rasters are freed at once, not when its decode finally settles.

### 5.3 Atomic merge and restore

```text
merge():  guard idle; lock, visibility and blend rules; estimate({kind:'grow'}) not over budget
  result = factory.create(w, h, 'temp')                // may throw; nothing changed yet
  try compositeRegion(result.ctx, [lower, upper], 'transparent', full)
  catch: result.release(); throw
  old = doc.replaceRaster(lower.id, result); doc.removeLayer(upper.id)   // one synchronous step
  old.release(); upper.raster.release(); history = []
  renderer.invalidate(); emitDocument(structure); emitSession('history', 'active-layer')

restore(entry, from, to) → boolean                     // undo: from = history, to = future; redo mirrors
  gen = ++generation; state = 'restoring'; emitSession('state')
  try image = await decodeImage(entry.png)            // entry stays on `from` meanwhile
  catch e:
    if stale(gen): return false
    state = 'idle'; emitSession('state'); throw e      // layer and both stacks unchanged
  if stale(gen): return false                           // no state change: the newer operation owns it
  temp = null
  try temp = factory.create(w, h, 'temp'); drawInto(temp, image)
  catch e: temp?.release(); state = 'idle'; emitSession('state'); throw e
  old = doc.replaceRaster(entry.layerId, temp)         // commit: one synchronous step
  old.release(); from.remove(entry); to.push(entry)
  state = 'idle'; renderer.invalidate(); emitDocument(pixels); emitSession('state', 'history')
  return true
```

The peak estimate for a restore counts the temporary raster and the decoded image (spec FR-MEM-01). `replaceRaster` refuses a locked layer for merge, but a restore must succeed on a layer that was locked after the stroke, so `replaceRaster` takes an option that skips the lock check for restores.

After a failed brush write, the engine calls `restore` with the stroke's start snapshot as the entry, outside the history stacks. If it returns `true`, the stroke is reported as undone. If it throws, the engine sets `integrity = 'suspect'` and emits `integrity` (§13).

### 5.4 Dispose

```text
dispose(): if disposed return
  generation++; state = 'disposed'
  renderer.dispose()                    // cancel frame, drop pending, clear preview cache
  stroke = null; history = []; future = []
  release(document rasters); document = null
  releaseInflight()                     // a pending open's rasters go now, not when its decode settles
  onDocumentChange = onSessionChange = null
  // pending opens resolve 'disposed', pending restores resolve false, even if their awaits reject
```

## 6. Raster storage and memory

### 6.1 Representation (D1, approved)

One Canvas 2D buffer per layer behind `RasterSurface`. Typed arrays, tiles and mirrored buffers were evaluated in revision 1 and rejected; tiles remain the F029 route if measurements demand them.

### 6.2 Interface

```ts
type Size = { width: number; height: number }
type DocSize = Size & { layers: number }
export interface RasterSurface {
  readonly width: number; readonly height: number; readonly bytes: number
  readonly canvas: HTMLCanvasElement
  readonly ctx: CanvasRenderingContext2D
  readonly released: boolean
  release(): void
}
export type CapacityRequest =
  | { kind: 'open' | 'new' | 'resize'; current: DocSize | null; next: DocSize }
  | { kind: 'grow' | 'restore' | 'export'; current: DocSize }
export interface CapacityEstimate { live: number; steady: number; peak: number; budget: number; over: boolean }
export interface RasterFactory {
  create(width: number, height: number, purpose?: 'layer' | 'temp'): RasterSurface
  estimate(request: CapacityRequest): CapacityEstimate      // spec FR-MEM-01 table over liveBytes + display
  readonly live: number; readonly liveBytes: number; readonly budget: number
}
export class RasterAllocationError extends Error {}
export class RasterBudgetError extends Error { constructor(readonly estimate: CapacityEstimate) }
export function budgetFor(maxBytes: number, deviceMemoryGiB?: number): number
// The canvas source and the budget are injected, so tests run the real
// accounting with fake canvases and budgets of a few kilobytes.
export type CanvasSource = (width: number, height: number) => { canvas: CanvasLike; ctx: ContextLike } | null
export function createRasterFactory(options: { budget: number; createCanvas: CanvasSource }): RasterFactory
export function createCanvasRasterFactory(budget: number): RasterFactory   // document.createElement('canvas')
export const RASTER_BUDGET_CEILING: number   // 1 GiB: approved provisional ceiling, not a measured safe limit
```

Allocation probe: create the canvas, check the context and size, write and read back the far-corner pixel, clear it; on failure set the canvas to 0 × 0 and throw. One 1-pixel readback per allocation.

`estimate()` starts from `liveBytes` (every raster the factory has not released, temporary and in-flight ones included) plus the display, which the renderer reports to the factory when it resizes. The table in spec FR-MEM-01 adds the operation's own rasters. Because the estimate reads the live count at check time, an export canvas or a not-yet-released open is never left out.

### 6.3 Estimates versus reality

`estimate()` returns *estimated raster bytes* for the spec FR-MEM-01 table. They count pixel buffers only and are not memory measurements: browsers may keep both a GPU texture and a CPU copy of a canvas (especially after `getImageData`), allocate decode buffers, keep history PNG strings (reported separately in `stats().historyBytes`) and add their own overhead. A browser can also end the tab before any JavaScript check runs; the probe only catches failures the browser reports. The budget reduces risk; it cannot guarantee safety.

### 6.4 Choosing `B_max`

**Current value.** `B_max` is 1 GiB, an approved provisional engineering decision (spec §16). The calibration below is the method for F029, where it is deferred; F002 ships without it. The harness keeps W5 so F029 can run it unchanged.

Plan T02 runs W5, a bounded capacity workload, in each browser on the reference machine. It never tries to exhaust the browser or the host.

- **Steps.** First, representative documents built through the real factory code path: 1280 × 800 × 4 layers, 2560 × 1440 × 8, 4096² × 4, 4096² × 8 and 4096² × 12 (832 MiB estimated with the display). Then 2048² rasters (16 MiB each) added in 128 MiB steps. Each document is released before the next one is built.
- **Ceiling.** No step goes above 1 GiB of estimated raster bytes, the evaluation ceiling.
- **Host safety floor.** Before each step, the harness reads the host's available memory (`os.freemem()`). It stops if the step's estimated bytes, multiplied by the largest measured-to-estimated ratio seen so far (at least 2), would leave less than 25 % of total host memory or 2 GiB free, whichever is larger.
- **Per step, the harness records:**
  - estimated bytes;
  - allocation and probe results;
  - time to allocate;
  - measured memory growth of the browser's processes, from the working set summed over the browser's process tree, read with the operating system's process list (where that is unavailable, the growth of the host's used memory);
  - the ratio of measured to estimated growth;
  - any page crash.

A step is *safe* in a browser if every allocation and probe succeeded, the page did not crash, and measured growth stayed under the host floor. `S_browser` is the largest safe step, and `r_browser` is the largest ratio observed up to it.

`B_max = roundDown256MiB(min(S_chromium, S_firefox, S_webkit, 1 GiB))`

- **No minimum clamp.** If the result is lower than a default canvas needs, F029 reports it to the user rather than raising it.
- **No headroom beyond the ceiling.** Raising `B_max` above 1 GiB needs new measurements and the user's approval.
- **What the user receives.** The ratios `r_browser` go to the user with the value, so the user can see how much real memory a budget of `B_max` implies (about `r × B_max`).
- **Device memory.** Where `navigator.deviceMemory` exists (Chromium), `budgetFor` lowers *B* to a quarter of that rough, capped device indicator. It is not a reading of free memory.
- **Not measurable.** Mobile Safari's total canvas limit cannot be measured in Playwright; that remains a documented limitation.

### 6.5 Oversized policy

| Case | Behaviour |
|---|---|
| Growth (new, resize, add, duplicate, merge) with peak > B | `RasterBudgetError` before any preparation; UI shows the FR-MEM-03 message |
| Open existing with peak > B | Vue calls `estimateOpen(data)`, asks the FR-MEM-04 confirmation, then `open(data, { allowOverBudget: true })`; `open` without the flag throws, so there is no silent path |
| Over-budget document open | Growth still refused; export allowed (probe still applies) |
| Any failure | Current document and stored projects unchanged (the pre-switch save of the current document is the only write an open may cause) |
| Brush write fails and its restore fails | Integrity `suspect`; no storage writes for this document session; export and download allowed |

## 7. Mutation contracts and notifications

```ts
export type DocumentChange =
  | { kind: 'pixels'; layerId: string; rect: Rect }
  | { kind: 'layer'; layerId: string; keys: (keyof LayerProps)[] }
  | { kind: 'structure' }
  | { kind: 'meta'; keys: ('title' | 'cloudId')[] }
export type SessionChange = 'active-layer' | 'state' | 'history' | 'brush-mode' | 'integrity' | 'session'

export class DocumentState {
  static fromLayers(meta: DocumentMeta, layers: Layer[]): DocumentState
  readonly meta: DocumentMeta
  get layers(): readonly Layer[]
  get activeLayer(): Layer
  get visualVersion(): number                 // any change that affects the composite
  setActive(id: string): boolean
  updateLayer(id: string, patch: Partial<LayerProps>): DocumentChange | null
  updateMeta(patch: { title?: string; cloudId?: string | null }): DocumentChange | null
  insertLayer(layer: Layer, index: number): DocumentChange
  removeLayer(id: string): { change: DocumentChange; removed: Layer }
  moveLayer(id: string, index: number): DocumentChange | null
  replaceRaster(id: string, raster: RasterSurface): { change: DocumentChange; old: RasterSurface }
  markPixels(id: string, rect: Rect): DocumentChange | null
  checkInvariants(factory?: RasterFactory): void
  info(): LayerInfo[]
}
```

Facade dispatch:

```text
pixels            → renderer.invalidate(rect)        per segment; no Vue notification
layer, structure  → renderer.invalidate()            whole document
meta              → no render
onDocumentChange  → property, structure and meta edits: immediately
                    strokes: once at end(), only if the stroke union is not empty
                    undo/redo: when the restore is applied
onSessionChange   → active layer, state, history availability, brush mode
```

Facade API: existing methods keep names and signatures, except that `onChange` is replaced by `onDocumentChange` and `onSessionChange`, `open` returns `Promise<OpenResult>` and takes options, and `serialize()` takes no argument (metadata comes from `DocumentState`). Additions: `meta()`, `state()`, `updateMeta()`, `estimateOpen(data)`, `checkCapacity(request)`, `stats()`, `dispose()`, `brushMode()` (`'wasm'` or `'canvas'`, for the footer label) and `onNotice(message)`, the channel for user messages such as the two brush-failure messages of §13.

## 8. Rendering pipeline

```ts
export interface FrameScheduler { request(cb: () => void): number; cancel(handle: number): void }
export class Renderer {
  constructor(display: HTMLCanvasElement,
              options?: { scheduler?: FrameScheduler; fullFrames?: boolean; instrument?: boolean })
  attach(doc: DocumentState | null): void   // cancel frame, drop pending, resize if needed, full render now
  invalidate(rect?: Rect): void
  flush(): void
  preview(doc: DocumentState, layerId: string | undefined, width: number): string
  evict(layerId: string): void
  counters(): { frames: number; compositedPixels: number; encodes: number }
  dispose(): void
}
export function compositeRegion(ctx, layers, background, rect, scale = 1): void
```

### 8.1 Compositing algorithm and state isolation

```text
compositeRegion(ctx, layers, background, r, scale):
  ctx.save()
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  ctx.imageSmoothingEnabled = scale != 1      // 1:1 copies must not resample
  ctx.clearRect(r)
  if background != 'transparent': ctx.fillStyle = background; ctx.fillRect(r)
  for layer in layers bottom→top, visible and opacity > 0:
    ctx.globalAlpha = layer.opacity; ctx.globalCompositeOperation = layer.blend
    ctx.drawImage(layer.raster.canvas, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height)
  ctx.restore()
```

`r` always has integer coordinates inside the document, so source and destination map pixel to pixel. The brush `stamp()` already uses `save()/restore()`; F002 makes it reset the transform explicitly. The WASM adapter uses `getImageData`/`putImageData`, which ignore context state. Unit tests assert that the recording context's state after each operation equals the state before.

Every supported blend mode is a per-pixel function of destination and source at the same coordinates, so compositing a sub-rectangle gives the same pixels as compositing the whole document there (spec FR-REN-05). Tests prove this rather than assume it (§20).

Normal reference (tests only): αo = αs + αd(1 − αs); Co = (Cs·αs + Cd·αd(1 − αs)) / αo.

### Diagram 5 — Layer compositing and canvas rendering

```mermaid
flowchart TD
  F["Frame callback"]:::new --> R{"Pending rect?"}:::new
  R -->|"none"| X["Return"]:::new
  R -->|"rect (integer, clipped)"| SV["save · reset transform, alpha, op"]:::new
  SV --> CL["Clear rect"]
  CL --> B{"Background transparent?"}
  B -->|"no"| BG["Fill background colour"]
  B -->|"yes"| L
  BG --> L["Next layer, bottom to top"]
  L --> V{"Visible and opacity > 0?"}
  V -->|"no"| L
  V -->|"yes"| D["drawImage same sub-rect<br/>alpha = opacity · op = blend"]
  D --> M{"More layers?"}
  M -->|"yes"| L
  M -->|"no"| RS["restore"]:::new
  RS --> S["Display; CSS checkerboard behind transparency"]
  classDef new stroke-dasharray: 5 5
```

Clearing, background fill, per-layer drawing and the checkerboard exist today at full size.

### 8.2 Preview cache

Keys are `layerId|width` or `doc|width`. A layer entry stores the layer `version`; the document entry stores `visualVersion`. `preview()` returns the stored URL when the version matches; otherwise it encodes on a temporary factory raster (released immediately) and replaces the entry. `evict(layerId)` runs on layer removal; `attach()` and `dispose()` clear all entries. Widths in use are 48 (thumbnails) and 360 (navigator and autosave), so the cache holds at most layers × 2 + 2 entries. While a stroke or a restore runs, `engine.preview()` passes `keepCached`, so panels that re-render mid-stroke get the last cached image instead of an encode; the fresh encode happens once, after the document change at the end. This keeps a stroke at one thumbnail and one document preview encode.

## 9. Dirty-region strategy

```ts
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }
export function footprintBounds(from: Point, to: Point, diameter: number): Rect
//   pad = max(2, ceil(diameter / 2) + 2)
//   x = floor(min(from.x, to.x) - pad), right = ceil(max(from.x, to.x) + pad); same for y
//   integer rect; may extend outside the document
export function clipRect(r: Rect, width: number, height: number): Rect | null
export function unionRect(a: Rect | null, b: Rect): Rect
```

- Bounds use the footprint, so a centreline outside the document whose footprint overlaps it yields a non-empty clipped rectangle (FR-CRD-05). The pad covers antialiasing and soft-brush gradients (radius ≤ size/2 because the pressure factor ≤ 1).
- The engine computes the clipped region once per segment and passes it to the brush, so the painted area, the WASM patch and the invalidation agree.
- One pending rectangle (bounding union). Property, structure, restore and open changes invalidate the whole document; `meta` changes invalidate nothing.
- The stroke keeps the union of its clipped regions; if it is `null` at `end()`, the stroke is a no-op (FR-NTF-04).
- `attach()` discards the pending rectangle and cancels the frame (INV-12). Hidden tab: the rectangle waits for the next frame.
- With `fullFrames` (flag `'full'`), every invalidation becomes whole-document; used only for the performance comparison.

### Diagram 6 — Incremental rendering and invalidation

```mermaid
flowchart LR
  P["Pointer sample"] --> G{"Canvas box valid?"}:::new
  G -->|"no"| IG["Ignore sample"]:::new
  G -->|"yes"| FB["footprintBounds → clipRect"]:::new
  FB --> E{"Empty?"}:::new
  E -->|"yes"| N["Nothing painted or scheduled"]:::new
  E -->|"no"| BR["Brush paints region<br/>(WASM two-phase or Canvas 2D)"]
  BR --> SU["Stroke union += region"]:::new
  BR --> U["Pending rect ∪= region"]:::new
  PR["Property · structure · restore"] --> FULL["Pending = whole document"]:::new
  OP["attach(new document)"] --> DROP["Cancel frame, drop pending"]:::new
  FULL --> Q
  U --> Q{"Frame scheduled?"}
  Q -->|"no"| RAF["requestAnimationFrame"]
  Q -->|"yes"| W["Wait"]
  RAF --> CMP["compositeRegion(pending); pending = null"]:::new
  PK["Colour picker"] --> FL["flush()"]:::new --> CMP
  classDef new stroke-dasharray: 5 5
```

## 10. Coordinate conversion

| Space | Unit | Owner |
|---|---|---|
| Document | float px; pixel (i, j) centre (i + 0.5, j + 0.5) | `DocumentState` |
| Display backing store | = document px (INV-07) | `Renderer` |
| Canvas CSS box | `width × zoom / 100` CSS px | `Workspace.vue` |
| Viewport | CSS px; canvas centred, then `translate` pan | `input.ts` (F007) |
| Pointer | `clientX/Y` CSS px | browser |
| Device | CSS px × `devicePixelRatio` | browser rasterization only (D2) |

```ts
export function clientToDocument(client: Point, box: BoxLike, size: Size): Point | null {
  if (!(box.width > 0 && box.height > 0 && Number.isFinite(box.width) && Number.isFinite(box.height)))
    return null
  return { x: ((client.x - box.left) * size.width) / box.width,
           y: ((client.y - box.top) * size.height) / box.height }
}
```

`null` means "ignore this sample" (FR-CRD-04). The bounding box already includes CSS zoom and pan, so no zoom value enters the engine. *(Done: F007 replaced this function with the inverse of the view matrix.)*

## 11. Drawing input to raster update

### Diagram 4 — Drawing input to raster update

```mermaid
sequenceDiagram
  participant I as input.ts
  participant E as engine facade
  participant D as DocumentState
  participant B as Brush
  participant R as Renderer
  participant S as studio.ts
  I->>E: begin(event, settings)
  E->>D: active layer visible and unlocked?
  alt rejected or canvas box invalid
    E-->>I: false
  else accepted
    E->>E: state = drawing, pin layer, snapshot "before"
    E-->>S: onSessionChange('state')
  end
  loop pointermove samples
    I->>E: move(event)
    E->>E: clientToDocument, smoothing, footprintBounds, clipRect
    E->>B: paint(region)
    E->>D: markPixels(layer, region)
    E->>R: invalidate(region)
    Note over E,S: no Vue notification per sample
  end
  I->>E: end()
  alt stroke union empty
    E->>E: no history entry
  else pixels changed
    E->>E: history entry ("after" PNG)
    E-->>S: onDocumentChange(pixels) → revision++, unsaved, autosave timer
  end
  E-->>S: onSessionChange('state', 'history')
```

## 12. Vue state integration

1. **`lib/studio.ts`**
   - `doc = shallowRef<DocumentMeta>()`; `session = ref(0)`.
   - `documentChanged()` (today's `changed()`): revision, dirty, status, autosave timer; wired to `onDocumentChange`.
   - `sessionChanged()`: `session++` only; wired to `onSessionChange`.
   - `save()`: if the engine is drawing or restoring, wait for `engine.whenIdle()` and re-check. If `engine.integrity() === 'suspect'`, set status "Autosave paused" and return. Otherwise capture `{ data: engine.serialize(), id, session: engine.session(), revision, seq }` in one synchronous step and enqueue it on `saveQueue`. When the write settles, update `dirty` and status only if `engine.session()` and `revision` still match the captured values.
   - `cancelAutosave()`: exported; called when a new document session starts.
2. **`lib/save-queue.ts`**: pure, unit tested, no DOM.

   ```ts
   export interface QueuedWrite { id: string; seq: number; write: () => Promise<void> }
   export function createSaveQueue(): {
     nextSeq(): number                       // global, increasing, taken when the snapshot is captured
     enqueue(w: QueuedWrite): Promise<'written' | 'skipped'>
     flush(id: string): Promise<void>        // resolves when every write queued for id has settled
   }
   ```

   Writes for one id run one at a time, in enqueue order. When a write's turn comes, it is `skipped` if a write with a higher `seq` for the same id has been written or is waiting. A rejected write does not block the writes behind it. Library rename and duplicate of projects that are not open, and the pre-switch save, all go through `enqueue`. `App.vue` calls `flush(id)` before it reads a project from storage.
3. **`App.vue`**
   - Open requests: `openRequest(action)` takes `token = ++latestOpen` and sets `busy`. It runs even while an older open request is running, which it supersedes. It passes `current = () => token === latestOpen && !engine.disposed` to the action, and clears `busy` only if its token is still the latest. Each open path checks `current()` after every await and returns quietly when it is false. Non-open actions keep `run()` and its existing rule.
   - `open(data, local, current)`: `finish()`; `await engine.whenIdle()`; check; `await save()` (the pre-switch save); check; `estimateOpen(data)` and the FR-MEM-04 confirmation if over budget; check; `result = await engine.open(data, opts)`; stop unless `result === 'opened'` and `current()`. Then set `doc.value = engine.meta()`, tabs, status, `cancelAutosave()` and fit. A missing engine shows the FR-INT-05 message.
   - `switchTo`, library open: `await saveQueue.flush(id)` before reading the record, then check.
   - `create()` (new canvas, resize): `engine.checkCapacity({ kind: 'new' | 'resize', … })` **before** `snapshot()` or `blankDocument()`; then `open(…, { growth: true })`.
   - Renaming the open project: `engine.updateMeta({ title })`, `doc.value = engine.meta()`, the tab title, then the normal save path. Other projects keep the storage path through the queue.
4. **`Workspace.vue`**: guarded construction with the FR-INT-05 message; wires both callbacks; `mode` follows `brush-mode`; `info` and `preview` depend on `revision` and `session`; `dispose()` on unmount.
5. **`Layers.vue`**: drops its local `selection` counter; `active` depends on `session`. No template or style change.
6. **Pinia store, `input.ts`**: unchanged.

`engine` stays a `shallowRef`; `list()` and `meta()` return fresh plain objects; nothing reactive holds pixels. Facade additions for Vue: `whenIdle(): Promise<void>`, `session(): number`, `integrity(): 'ok' | 'suspect'`, `disposed: boolean`, `cancelPendingOpen(): void`. Every new open request in `App.vue` calls `cancelPendingOpen()` before its first await, so an older request's engine open can never commit, even when the newer request is later cancelled at its confirmation or fails. The request tokens live in `lib/open-requests.ts` and the save decisions in `lib/autosave.ts`; both are DOM-free and unit tested.

## 13. Rust/WASM integration and the atomic patch contract

```ts
export class BrushComputeError extends Error {}   // thrown before any write to the layer
export class BrushCommitError extends Error {}    // thrown when the writeback failed
export interface RasterBrush {
  paint(ctx: CanvasRenderingContext2D, start: BrushSample, end: BrushSample,
        options: BrushOptions, region: Rect): void
}
```

```text
adapter.paint(ctx, start, end, options, region):
  try
    patch = ctx.getImageData(region)               // copy; layer untouched
    module.paint_patch(patch.data, …)              // works on the copy only
  catch e: throw BrushComputeError(e)
  try ctx.putImageData(patch, region.x, region.y)  // the only write for this segment
  catch e: throw BrushCommitError(e)

engine segment:
  try wasm.paint(…)
  catch BrushComputeError: warn once; wasm = null; emitSession('brush-mode'); stamp the segment with Canvas 2D
  catch BrushCommitError:  wasm = null; emitSession('brush-mode'); abortStroke()

abortStroke():                                      // stroke ends without history
  ok = await restore(strokeStart, none, none)       // §5.3, state 'restoring'
  if ok: tell("The brush failed and the stroke was undone.")
  else if not stale: (restore threw) integrity = 'suspect'; emitSession('integrity')
       tell("The brush failed and the stroke could not be undone. Autosave is paused …")
```

The contract does not rely on wasm-bindgen's copy-back behaviour after a trap: the layer is modified only by the single `putImageData`, which runs only after the kernel returned normally. A compute failure therefore cannot double-paint, and the Canvas 2D fallback paints the segment exactly once.

### Diagram 7 — WASM execution and Canvas 2D fallback

```mermaid
flowchart TD
  M["Workspace mounted"] --> L["loadWasmBrush()"]
  L --> H{"Module served and init ok?"}
  H -->|"no"| N["Canvas 2D from start · label Canvas 2D"]
  H -->|"yes"| OK["label Rust / WASM"]
  OK --> SEG{"hardness 100 and spacing 18?"}
  SEG -->|"no"| ST["Canvas 2D stamps in region"]
  SEG -->|"yes"| C["Compute: getImageData copy → paint_patch"]:::new
  C -->|"throws"| CF["Disable WASM · label Canvas 2D<br/>paint same segment once with Canvas 2D"]:::new
  CF --> ST
  C --> W["Commit: one putImageData"]:::new
  W -->|"throws"| AB["Disable WASM · abort stroke<br/>atomic restore from stroke start"]:::new
  AB -->|"committed"| UN["Message: stroke undone"]:::new
  AB -->|"failed"| SU["Integrity suspect · writes paused<br/>message · export allowed"]:::new
  W --> DONE["Region invalidated"]
  ST --> DONE
  classDef new stroke-dasharray: 5 5
```

Rust stays brush-only (D4): compositing in WASM would read every visible layer region from the GPU into WASM memory and back each frame, while `drawImage` composites without copies. Rust changes: tests only.

Actual WASM drawing is verified in the Docker stack (`tests/stack/wasm.spec.ts`). The Rust kernel applies a position-based grain (alpha factor 0.80–1.00), while the Canvas 2D stamp produces uniform alpha inside a hard stroke. The test draws a wide stroke with the default brush and asserts alpha variation across interior pixels, with the footer showing `Rust / WASM`. The same measurement in the preview build (no WASM) must show uniform alpha, which proves the signature tells the paths apart.

## 14. Canvas 2D fallback

Used whenever WASM is missing, fails to initialise, is not selected by brush settings, or failed earlier in the session. It uses the existing `stamp()` inside the engine-supplied region. Covered by the `foundation` spec, `wasm-brush.test.ts` and `engine.strokes.test.ts`.

## 15. Resource ownership and document creation

| Resource | Owner | Released when |
|---|---|---|
| Layer rasters | `Layer` | layer removed, merge-replaced, document replaced, failed or superseded open, dispose |
| Merge result, export canvas, preview canvas | facade / renderer (temporary) | operation ends or fails |
| Display backing store | `Renderer` (element owned by Vue) | element removed |
| Preview data URLs | `Renderer` cache | version change, `evict`, `attach`, `dispose` |
| History PNG strings | facade (≤ 12 entries) | existing rules; cleared on open and dispose |
| Snapshot cache | `WeakMap<canvas, string>` | with the canvas |
| Scheduled frame | `Renderer` | frame runs, `attach`, `dispose` |
| Autosave timer | `studio.ts` | save, start of a new document session |
| Queued writes | `save-queue.ts` | written or skipped; never dropped while a newer one is absent |
| Restore temporary raster | facade | commit (it becomes the layer raster) or failure |

### Diagram 3 — Document creation and initialization

```mermaid
sequenceDiagram
  participant A as App.vue
  participant S as studio.ts
  participant E as engine facade
  participant F as RasterFactory
  participant R as Renderer
  A->>A: token = ++latestOpen
  opt new canvas or resize
    A->>E: checkCapacity (before any preparation)
  end
  A->>E: await whenIdle(); token still latest?
  A->>S: await save() current document (per-project queue); token still latest?
  opt reading a stored project
    A->>S: await flush(id), load record; token still latest?
  end
  A->>E: estimateOpen(data)
  opt existing project over budget
    A->>A: confirm(); cancel stops here
  end
  A->>E: open(data, options)
  E->>E: generation++, state = opening
  loop each layer
    E->>F: create (probe)
    E->>E: await decode; stale → return superseded or disposed (superseder already released)
  end
  E->>R: attach(new) — cancel frame, drop pending, resize, render
  alt attach fails
    E->>R: attach(previous); release new; throw
  end
  E->>E: swap, release previous rasters, clear history, state = idle
  E-->>A: 'opened' (or 'superseded' / 'disposed': stop)
  A->>A: token still latest?
  A->>S: doc = meta(), cancelAutosave(), tabs, status
```

## 16. Architectural decisions

| Id | Decision | Status |
|---|---|---|
| D1 | One Canvas 2D buffer per layer behind `RasterSurface` | Approved |
| D2 | Display backing store at document resolution; no DPR scaling | Approved |
| D3 (rev. 3, budget injected) | Estimated raster bytes: steady state and per-operation peaks over live bytes, so temporary and in-flight rasters count (spec FR-MEM-01); budget `B = min(B_max, deviceMemory ÷ 4)`, with `deviceMemory` a rough device indicator that only lowers *B*; `B_max` from bounded capacity steps by the §6.4 rule, no minimum clamp, 1 GiB ceiling; growth refused before preparation; existing oversized projects open only after an explicit confirmation on every open, with all other protections; export always allowed | Approved with corrections (2026-12-21); 1 GiB approved as provisional `B_max` and calibration deferred to F029 (2026-12-22) |
| D4 | No Rust source change; WASM brush-only | Approved |
| D5 | No workers, OffscreenCanvas rendering or WebGL | Approved |
| D6 | Active layer is session state; removal selects the neighbour | Approved |
| D7 | Keep the facade; split internals (notification callback split in two; `open` returns a result) | Approved |
| D8 | Methods returning change descriptors | Approved |
| D9 (rev. 3) | Flag `localStorage['inkspace:perf']` = `'1'` or `'full'`, read once per engine. Renderer work counters (frames, composited pixels, encodes) are plain integers kept always, with no timing and no entries; they are published only under the flag as `inkspace:stats` marks. `inkspace:composite` measures exist only under the flag and are cleared after 2,000. Long tasks and composites are recorded separately; busy time is their interval union. Baseline comparisons use only metrics both builds produce; composite noise comes from forced-full runs. `'full'` forces full frames for the comparison. Opt-in `tests/perf` (PERF=1, one worker) and `tests/compat.spec.ts` (COMPAT_BASE_URL). `CLAUDE.md` spec table gains `engine`, `compat` and `perf` rows | Approved with corrections (2026-12-21) |

## 17. Performance measurement method

- **Harness**: `tests/perf/engine.spec.ts`, chromium, one worker, against `vite preview` of the build under test. Workloads are built through the UI (custom-size New canvas, Add layer, fills with a large brush).
- **Stroke**: 600 `pointermove` events dispatched one per animation frame along a fixed path.
- **Metrics**
  - Work (deterministic): composited pixels (sum of `drawImage` destination areas into the on-screen canvas) and image encodes (`toDataURL` calls), counted by wrapping those two functions in a separate counting pass. The wrapping works on any build, so these are shared metrics; `inkspace:stats` adds the engine's own counters where present.
  - Execution time: per-frame composite duration (`inkspace:composite`) and long-task durations (`PerformanceObserver` for `longtask`, Chromium), recorded separately. Main-thread busy time is the length of the union of both sets of intervals, so a composite inside a long task is counted once. Stroke-end latency.
  - Frame pacing: rAF intervals (median, p95, count over 33 ms).
  - Memory: `stats()` (live rasters, steady and peak estimates, history bytes); Chromium JS heap through CDP `Performance.getMetrics` after `HeapProfiler.collectGarbage`.
- **Full vs incremental**: every stroke workload runs with the flag `'1'` and `'full'` on the same build. F002 uses W1 and W2; W3 is deferred to F029.
- **Baseline**: T02 runs the harness on the branch before any source change (identical to `c86eec7`). Work counters and composite measures do not exist there, so baseline comparisons use only frame pacing, total long-task duration and stroke-end latency, which both builds produce.
- **Repetitions**: five; medians and coefficient of variation; *N* per spec §8. The composite threshold *N_c* comes from the five forced-full runs of the F002 build.
- **Claims**: only the comparisons in spec NFR-PERF-08 support an improvement claim; everything else is reported as an observation.
- **Record**: raw JSON per run under `specs/002-document-raster-engine/perf/`; environment table in the verification log.
- **Host guard**: a stroke workload or W4 is skipped, and recorded as skipped, when twice its estimated raster bytes exceed half the memory available at its start; W5 uses the stricter floor of §6.4. A skipped workload has no result, and it never counts as a pass.
- **Escalation**: if NFR-PERF-01 fails, record the data and return to the user before continuing. W5 and NFR-PERF-02 belong to F029, which also decides on tiles if the calibrated budget would block representative projects.

## 18. Persistence compatibility

Spec FR-CMP-01…06 define the classes. Implementation:

- `normalizeLayer` applies defaults on open; `denormalizeLayer` omits default `locked`/`blend` on save; `serialize()` always writes `dpi` and `background`, as the baseline does.
- Untouched layers serialize their original data URL through the existing snapshot cache, so unchanged pixels round-trip byte for byte; changed layers are re-encoded by the browser.
- **Baseline → F002**: T03 captures `baseline-v1.inkproj` from the `c86eec7` build through Playwright (transparent background, DPI 300, three layers: one hidden, one locked Multiply at opacity 0.5, one with translucent strokes) plus `baseline-v1.pixels.json` (sampled composite pixels and per-layer decoded hashes). F002 tests open it and compare ids, metadata, properties and pixels.
- **F002 → baseline**: Vitest checks F002 output with the frozen baseline validator; `tests/compat.spec.ts` imports an F002-saved project into a baseline build served from a git worktree (`COMPAT_BASE_URL`) and compares its rendering with F002's (plan T14).

## 19. Error handling

| Failure | Response | State |
|---|---|---|
| Invalid document | validator message | unchanged |
| Corrupt layer PNG (open) | "Could not decode a raster layer" | previous document kept |
| Corrupt history PNG | same message | layer unchanged, entry kept |
| Allocation failure | FR-RAS-04 message | unchanged, partial rasters released |
| Budget (growth) | FR-MEM-03 message | unchanged, no preparation |
| Budget (open) | FR-MEM-04 confirmation | unchanged on cancel |
| Busy | "Wait for the current edit to finish" | unchanged |
| No document | "No document is open" | unchanged |
| Invalid input | specific message | unchanged |
| Renderer attach failure | message | previous document re-attached |
| WASM compute failure | console warning; label | stroke continues on Canvas 2D |
| WASM commit failure, restore committed | "The brush failed and the stroke was undone." | layer restored |
| WASM commit failure, restore failed | "The brush failed and the stroke could not be undone. Autosave is paused …" | layer as is; integrity suspect; no writes |
| Late result of a stale operation | none | unchanged |
| Older snapshot reaches the queue after a newer one | none (skipped) | newer snapshot stays stored |
| No Canvas 2D | FR-INT-05 message | no engine; library usable |
| Invariant breach (dev, tests) | throws | n/a |

## 20. Testing strategy

| Level | Tool | Scope | Location |
|---|---|---|---|
| Unit | Vitest (Node) | geometry, model and compatibility classes, raster accounting and estimates, document state, renderer, lifecycle table, generations and late results, atomicity, notifications, strokes, WASM contract | `src/editor/*.test.ts` |
| Unit | Vitest (Node) | save ordering | `src/lib/save-queue.test.ts` |
| Rust | Cargo | outside and edge-overlapping footprints | `rust/ink-brush/src/lib.rs` |
| Browser integration | Playwright, 3 browsers | `engine.spec.ts` | `tests/` |
| Stack | Playwright against Docker | WASM drawing signature | `tests/stack/wasm.spec.ts` |
| Compatibility | Playwright, opt-in | F002 project in the baseline build | `tests/compat.spec.ts` |
| Regression | Playwright | all existing specs; visual on chromium (both baseline sets) | existing |
| Performance | Playwright, chromium, opt-in | W1–W5 | `tests/perf/engine.spec.ts` |

Test doubles in `test-support.ts`:

- `fakeRasterFactory({ failOn?, budget? })`: counts rasters and fails the n-th allocation.
- `recordingContext()`: records calls and state; checks `save/restore` balance and state equality.
- `pixelContext(width, height)`: a small pixel-accurate 2D context supporting `clearRect`, solid `fillRect`, unscaled `drawImage` with a source rectangle, `globalAlpha`, and the operations `source-over`, `multiply`, `screen`, `overlay` and `destination-out`, using the W3C compositing formulas in floating point with 8-bit quantization. It lets the partial-equals-full property be tested deterministically in Node: seeded random sequences of fills and erases on random layers with random properties are rendered through partial frames and compared with one full composite.
- `manualScheduler()`: runs frames on demand.
- `deferredDecode()`: lets tests resolve or reject each decode, in any order and after any other call, to interleave opens, restores and dispose and to deliver late results.
- `memoryStore()`: an in-memory project store with controllable write latency, for the save-queue tests.
- `normalOver()`: reference for browser fixtures (copied into `engine.spec.ts`).

Browser partial-vs-full check: after strokes with every blend mode present, read the whole display buffer, force a full redraw by hiding and showing a layer (each a full invalidation), read again and require equality. Normal-compositing fixtures use the UI on a transparent canvas (two colours, top layer at 50 %) and compare with `normalOver` within ±2.

Firefox: spec NFR-REL-04.

## 21. Impact on existing components and diagrams

| Component | Impact |
|---|---|
| `engine.ts` | Internals refactored; API kept except the split callbacks, the `open` result and options, and the removed `serialize()` argument; additions in §7 |
| `model.ts` | Normalization helpers; file validation unchanged |
| `wasm-brush.ts` | Two-phase contract, region parameter |
| `studio.ts`, `App.vue`, `Workspace.vue`, `Layers.vue` | §12 |
| `lib/save-queue.ts` | New, §12 |
| `lib/projects.ts` | None: storage calls stay; ordering wraps them |
| `input.ts` | Shows "Choose a visible, unlocked layer" only when the active layer is hidden or locked, not when a stroke is refused because an edit is finishing or was cut short by a failed brush write |
| Pinia, CSS, other components | None |
| `playwright.config.ts` | Ignore `tests/perf/**` unless `PERF=1` and `tests/compat.spec.ts` unless `COMPAT_BASE_URL` is set |
| `CLAUDE.md` | Spec table rows and commands for `engine`, `compat`, `perf` |
| Rust | Tests only |
| CI workflow | None. The `e2e` job runs `engine.spec.ts` automatically; the `stack` job (manual dispatch or `main`) runs `tests/stack`, including the new WASM test |

### 21.1 Diagram updates during implementation

| File | Change |
|---|---|
| `docs/architecture/system.json` (+ `render.mjs` if labels no longer fit) | Split "Drawing engine" / "Layers & document" into Document state, Renderer and Raster buffers; show both notification edges to the workspace |
| `docs/flows/02-drawing-rendering.json` | Footprint region, scheduled region frame, document change only at stroke end, WASM compute and commit fallback branches |
| `docs/flows/03-layer-editing.json` | Engine-enforced lock for delete and merge; busy rules; session-only active-layer change; atomic undo |
| `docs/flows/04-autosave-recovery.json` | Per-project write queue; save results apply only to the same session and revision; writes paused while integrity is suspect; over-budget confirmation on open |
| `docs/flows/README.md`, `docs/architecture/README.md` | Source notes |
| `docs/flows/01`, `05`–`07`, `database.json` | No change |

Re-render with `node docs/architecture/render.mjs` and `node docs/flows/render.mjs`. Nothing planned is drawn solid.

Future features: F004 serializes from `DocumentState`; F006 holds several states with one renderer; F007 replaces `clientToDocument` and may add a viewport-sized display; F010 replaces stroke code under the same brush contract; F013/F014 use change descriptors and versions; F029 may implement `RasterSurface` with tiles or workers.
