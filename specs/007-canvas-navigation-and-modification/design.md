# F007 — Canvas Navigation and Modification: Technical Design

How the rules in [spec.md](spec.md) are built. Order of work: [implementation-plan.md](implementation-plan.md).

**Status:** Approved (G1) on 2026-12-30. Implemented on the branch (G2 on 2026-12-30). Checkpoint C1 chose canvases for the cut pixels (§6).

Pseudocode shows order and conditions, not final code.

## 1. Architecture

Two independent halves that meet in one place, the size of the canvas. DPI and background use the history of the second half, but none of its pixel work (§5.6).

```mermaid
flowchart LR
  subgraph Navigation
    Input[Pointer, wheel, keys] --> View[View of the active document]
    View --> Matrix[Forward and inverse matrix]
    Matrix --> CSS[CSS transform of the canvas sheet]
    Matrix --> Map[Pointer mapping]
    Matrix --> Over[Navigator outline, crop frame]
  end
  subgraph Modification
    Dialog[Resize dialog, crop frame] --> Bounds[Bounds]
    Props[Canvas properties] --> Change[engine.changeProperties]
    Change --> Meta[DPI and background]
    Change --> Steps
    Bounds --> Engine[engine.changeBounds]
    Engine --> Doc[Layers and size]
    Engine --> Steps[Undo steps]
  end
  Map --> Engine
  Engine -- size changed --> View
```

- **Navigation** touches no engine state. It ends in one CSS property.
- **Modification** touches no view state. The engine reports the bounds, and the session moves the view so that the artwork stays in place (§3.5).

### 1.1 Modules

Paths are relative to `frontend/src/`.

| Module | Responsibility |
|---|---|
| `editor/viewport/view-transform.ts` *new* | Pure rules: view → matrix, zoom, pinch, rotate and mirror around a point, fit, visible area, moving the view after a bounds change |
| `editor/document/canvas-bounds.ts` *new* | Pure rules: valid bounds, kept rectangle, cut strips, reversed bounds |
| `editor/raster/cut-pixels.ts` *new* | Takes strips from layers, puts them back, releases them. The only place that knows how they are kept |
| `editor/engine/edit-history.ts` *renamed from* `stroke-history.ts` | Steps of three kinds, limit, release |
| `editor/engine/bounds-change.ts` *new* | Prepares a bounds change completely, or releases everything it made |
| `editor/engine/drawing-engine.ts` | `changeBounds`, `changeProperties`; undo and redo of all kinds; mapping passed in |
| `editor/rendering/renderer.ts` | Makes and owns the display canvas inside a container of the page. Prepares a second one, exchanges and releases them |
| `editor/document/document-state.ts` | `replaceCanvas`: size and all rasters in one step. Painted area of each layer. DPI and background in `updateMeta` |
| `editor/raster/memory-budget.ts` | Request kind `bounds` instead of `resize`, for both directions |
| `session/documents/workspace-document.ts` | `DocumentView` with rotation and mirroring; moves the view after a bounds change |
| `features/studio/composables/use-canvas-view.ts` *new* | Viewport size and position, cached matrices, view commands |
| `features/studio/composables/use-canvas-input.ts` | Gestures only; calls view commands and engine |
| `features/studio/domain/two-finger-gesture.ts` *new* | View from the start and present positions of two fingers |
| `features/studio/composables/use-crop.ts` *new* | Crop mode: frame, start, confirm, cancel |
| `features/studio/domain/canvas-resize.ts` *new* | Anchor → bounds, ratio lock, what each side gains or loses |
| `features/studio/domain/crop-frame.ts` *new* | Moving edges and the frame, limits, ratio |
| `features/studio/components/CanvasNavigator.vue` *new* | Picture, outline, dragging, controls |
| `features/studio/components/CropOverlay.vue`, `CropBar.vue` *new* | Frame and handles; values and buttons |
| `features/studio/components/ResizeCanvasForm.vue` | The dialog of FR-BND-10 to 15 |
| `features/studio/components/CanvasPropertiesForm.vue` *new* | The dialog of FR-PRP-01 to 03 |
| `shared/canvas-dimensions.ts` *moved from* `features/canvas-creation/domain/` | Units, DPI range and print size, now used by two features |
| `shared/ResolutionField.vue`, `shared/BackgroundField.vue` *taken out of* `NewCanvasDialog.vue` | The two fields, now used by two features |

`use-canvas-input.ts` has 202 lines and does view and gestures together. Taking the view out is needed for this feature, not a separate refactoring.

`app/composables/use-documents.ts` loses `openResizedCopy`.

## 2. Evidence

### 2.1 Probe of 2026-12-30

A throwaway page, outside the repository, in headless Chromium 160, Firefox 162 and WebKit 27.2 on Windows. It cut the four strips around a rectangle, built the smaller canvas, then rebuilt the larger one from both. No application code was used or changed.

**Pixels.** 401 × 303, seeded random RGBA. Bytes that differ from the start after 1 and after 50 rounds:

| Kept as | Opaque | Transparent | Translucent |
|---|---|---|---|
| `ImageData` | 0 | 0 | 0 |
| Canvas copy | 0 | 0 | 0 |
| `ImageBitmap` | 0 | 0 | 0 |
| PNG | 0 | 0 | 0 in Chromium and Firefox. **WebKit: 138,139 of 486,012 bytes, by up to 123 levels** |

In WebKit the number did not grow between round 1 and 50, but the largest difference did (63 to 123 levels). Large differences are likely at very low opacity, where one stored level means many visible ones (assumption).

**Time.** One layer of 2480 × 3508, 64 % kept, median of five, in ms:

| Kept as | Chromium: take / crop / restore | Firefox | WebKit |
|---|---|---|---|
| `ImageData` | 11 / 16 / 26 | 8 / 18 / 24 | 14 / 82 / 67 |
| Canvas copy | 4 / 14 / 25 | 13 / 20 / 30 | 44 / 61 / 85 |
| `ImageBitmap` | 8 / 16 / 26 | 45 / 18 / 43 | 48 / 62 / 64 |
| PNG | 56 / 17 / 22 | 58 / 19 / 29 | 245 / 39 / 95 |

**What this does not show.** Single runs on one machine, without a graphics card in the browser, one layer, no memory measured, no brush pixels. Comparing with `getImageData` is meaningful: for one opacity, different stored values always give different read values. The checkpoint (§6.2) repeats and extends this.

**Formulas.** The matrix, its inverse and every command of §3.3 to §3.5 were checked with 20,000 random views. The largest error was 1.1 × 10⁻¹¹ px.

### 2.2 Known figures

| Figure | Source |
|---|---|
| Frame interval p95 16.7 ms, no frame over 33 ms, for a stroke on W1 (1280 × 800, 1 layer) and W2 (2560 × 1440, 4 layers) | F002 verification log, T15; one run |
| Baseline medians and spread for W1 and W2 over five runs | F002 verification log, T01 |
| Encoding one A4 layer blocks for 120 / 336 / 566 ms | F006 design §2 |
| Frame time of panning, zooming and *Resize copy* | **Not measured yet.** Plan T01 |

### 2.3 Probe for the revision, 2026-12-30

A second throwaway page in the same three headless browsers, outside the repository:

| Question | Result |
|---|---|
| Does the matrix of §3.3 match where the browser places elements? 400 random views, viewport at fractional positions, five marker elements each | Off by at most 0.0006 px in Chromium and WebKit, **0.0123 px in Firefox** |
| Can a prepared canvas take the place of the one on screen, and the old one come back? | Yes in all three. The next screenshot shows the new one. The old one keeps its pixels while it is out of the page, and coming back shows the same picture as before |
| Does a button react to Space if the canvas is pressed before Space is released? | No, in all three. Pressed normally, it does |
| Can a page ask whether a canvas lost its content? | `isContextLost` exists in Chromium and Firefox, not in WebKit |

Not shown: real devices, a graphics card, frames between two screenshots.

### 2.4 What the review of DPI and background found

- `dpi` and `background` are fields of the document and of the project file. Drawing them, previewing them and exporting them works already. The layers never contain the background.
- `exportPNG` writes the DPI with `withDensity` into the `pHYs` chunk, and replaces one that a browser may have written. `tests/canvas.spec.ts` checks it for a new canvas. No correction is needed.
- A DPI below 0.0127 could not be written to PNG. The allowed range starts at 1.
- Previews are cached by `visualVersion`, which must therefore increase with the background and not with the DPI.
- Layer PNGs are cached by canvas, so neither change makes a save encode a layer again.
- The rules of the DPI live in `features/canvas-creation/domain/`. Features do not import from each other, so what both need moves to `shared/`.

## 3. View and mapping

### 3.1 Coordinate systems

| System | Unit, origin | Used by |
|---|---|---|
| Document | Pixels, top left of the canvas. Pixel *i* covers *i* to *i* + 1 | Engine, bounds, crop frame, navigator |
| Viewport | CSS pixels, top left **inside the border** of the `.viewport` element | View, overlays |
| Client | CSS pixels, top left of the browser window | Pointer events |

Device pixels appear nowhere. The browser scales CSS pixels itself, for the canvas as for pointer events, so the pixel ratio cancels out (FR-MAP-05).

**Where the origin is, exactly:**

- Origin of the viewport in the window = `getBoundingClientRect()` left and top **plus** `clientLeft` and `clientTop`, the border. The element has no padding and does not scroll.
- The canvas lies in one new element, the **sheet**: `position: absolute; left: 0; top: 0`, no border, no padding, no margin. The matrix is on the sheet. Vue makes the sheet and nothing in it; the canvas inside belongs to the renderer (§5.3). It is `display: block`, so no line height moves it.
- The line around the canvas is a `box-shadow` of 1 px divided by the zoom, which takes no space. Browsers round the width of an `outline` up to a whole pixel, which would be 6 px on the screen at 600 %.
- Pointer events and boxes both refer to the visible window, so a scrolled or browser-zoomed page needs no correction.

**How it is tested:** the test puts empty elements into the sheet at known document positions and asks the browser where they are. It also looks for single colored document pixels in a screenshot. So the expected value never comes from the formulas below.

### 3.2 State

```ts
interface ViewState {
  zoom: number      // percent, fractional
  x: number         // offset of the canvas centre from the viewport centre
  y: number
  rotation: number  // degrees, above -180 up to 180
  mirrorX: boolean  // left and right swapped on the screen
  mirrorY: boolean
}
```

`DocumentView` in the session adds `fitted`, as today. The offset is measured between centres, so a viewport that changes its size keeps its centre without any work (FR-VIEW-12).

### 3.3 Matrix

For document point *d*, canvas centre *c*, viewport centre *v*, offset *t*, scale *s* = zoom / 100:

> *p* = *v* + *t* + **F** · **R**(rotation) · *s* · (*d* − *c*)

Read from right to left: move the canvas centre to the origin, scale, rotate, mirror, move into place. **R** turns clockwise on the screen, because *y* points down. **F** is diag(±1, ±1).

As one matrix with *cos*, *sin* of the rotation and *fx*, *fy* = ±1:

```
a =  fx·s·cos    c = −fx·s·sin    e = v.x + t.x − a·c.x − c·c.y
b =  fy·s·sin    d =  fy·s·cos    f = v.y + t.y − b·c.x − d·c.y
```

- The sheet has the natural size of the canvas, `transform-origin: 0 0` and `transform: matrix(a, b, c, d, e, f)`. Today's `width` style and centring grid go away.
- The inverse is `new DOMMatrix([a, b, c, d, e, f]).inverse()`. It always exists, because *s* is above 0.
- **Why mirror last:** it then flips the screen, whatever the rotation (E4). The price is one rule: with exactly one mirror on, a positive rotation looks counterclockwise. So the rotate commands and the shown angle change the sign when *fx*·*fy* = −1.

`DOMMatrix` does not exist in Node (checked with v22), where the unit tests run. A small fake with constructor, `inverse` and the six values goes to `editor/test-support/`. The formulas above are therefore tested in Node, and the browser's own inverse in the browser (AC-02).

### 3.4 Commands

All take a point *q* on the screen, relative to the viewport centre, that must not move.

| Command | New offset |
|---|---|
| Zoom by *k*, limited to *k′* | *t′* = *q* − *k′*(*q* − *t*) |
| Turn on the screen by δ | *t′* = *q* + **R**(δ)(*t* − *q*) |
| Mirror left and right | *t′.x* = 2*q.x* − *t.x* |
| Pan by Δ | *t′* = *t* + Δ |
| Two fingers | See §4.1 |
| Centre document point *d* | *t′* = −(**F R** *s*)(*d* − *c*) |

- **Fit:** the turned canvas needs *w* = W·|cos| + H·|sin| and *h* = W·|sin| + H·|cos|. Zoom = 100 · min(1, (viewport width − 48) / *w*, (viewport height − 48) / *h*). A space of 1 px or less counts as 1 px. The offset is 0, moved by less than one pixel so that the canvas edges meet whole CSS pixels at 0°, 90° and 180°. That is a choice of the command, not a rounding of the state, and keeps a canvas at 100 % sharp as today.
- **Lower limit after fit:** the smallest allowed zoom is min(5, present zoom). A fit to 3 % lets every command multiply up from 3 %, and lets none go lower. Once at 5 % or more, the limit is 5 % again. This needs no extra state for single commands. A pinch has to remember it (§4.1).
- **Wheel:** the reported distance becomes pixels: lines × 16, pages × viewport height. *k* = 1.1^(−pixels / 100), so 100 px, a common wheel step, zooms by today's 10 %. With Ctrl, which includes trackpad pinches, *k* = e^(−pixels / 100). One event never changes the zoom by more than a factor of 1.25. The constants are in one place, because the feel can only be judged on real devices (assumption).
- **Fractions:** nothing is rounded, so small steps add up (G3).

### 3.5 View after a bounds change

With **L** = **F R** *s*, the new bounds *B* in old document pixels, and the old size W × H:

> *t′* = *t* + **L** · (centre of *B* − centre of the old canvas)

Putting this into §3.3 shows that every kept pixel gets the same *p*. The engine reports the change with its bounds, and the session applies this formula in the same step. Undo and redo report their own bounds, so they need no extra rule.

**If nothing would be visible** (E5): the new canvas and the viewport are two rectangles, one of them turned. They do not overlap if a line along a side of one of them separates them, which takes four comparisons. Then the offset becomes 0, and zoom, rotation and mirroring stay. `use-canvas-view.ts` checks this when the size of the shown document changes, because only it knows the viewport. It runs in the same step, before anything is painted.

### 3.6 Caching and freshness

`use-canvas-view.ts` holds:

```
size       viewport width and height, from the ResizeObserver that exists today
matrix     computed(view, canvas size, size)
inverse    computed(matrix)
origin     position of the viewport in the window; read when a gesture starts
```

- Vue's `computed` is the cache: it calculates when something it depends on changed, and otherwise returns the same object (FR-MAP-02). No cache of our own is needed.
- It is also exact in time. Reading `inverse` right after changing the view gives the new matrix, before Vue updates the page and before anything is painted (FR-MAP-03).
- `origin` is read with one `getBoundingClientRect` of the viewport at pointer down and at a wheel event outside a gesture. A size change ends gestures today, so it cannot become outdated within one (FR-MAP-04). Reading it then, and not keeping it, also covers moving the inspector to the other side, which moves the viewport without changing its size.

**No `requestAnimationFrame` for the view.** The state must change at once for exact input. The page needs one style for each batch of events, and Vue already writes it once, before the next paint. A frame callback could only delay it. If T08 measures more than one style change in a frame that costs time, this is reviewed there.

**No `will-change`.** It can keep a second full-size copy of the canvas on the graphics card, 64 MiB for 4096 × 4096 (estimate). It is added only if T08 shows a measured gain in a browser that misses NFR-04.

**Two styles that depend on zoom.** Outline and checkerboard are drawn inside the sheet, so the matrix would scale them. A custom property on the sheet with the scale divides them back. It changes only with the zoom, not with pan, rotation or mirroring.

### 3.7 Engine

`DrawingEngine` gets `toDocument(client): Point | null` as a required option and uses it for strokes and the eyedropper. It no longer reads the layout of its canvas. `clientToDocument` leaves `geometry.ts`, so that a second mapping cannot exist. `null` still means "ignore this point".

Both brushes get document points, as today. So they need no change, and AC-03 checks both.

## 4. Input and navigator

### 4.1 Gestures

`use-canvas-input.ts` keeps its map of pressed pointers and gets one explicit gesture:

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> stroke: pen or mouse down, drawing tool
  idle --> waiting: finger down, drawing tool
  idle --> resting: finger down, touch drawing ignored
  resting --> two: second finger
  resting --> idle: lifted
  waiting --> stroke: finger moved or lifted
  idle --> pan: hand tool, Space or middle button
  waiting --> two: second finger
  stroke --> two: second finger, stroke kept
  pan --> two: second finger
  two --> done: a finger is lifted
  stroke --> idle: up
  pan --> idle: up
  done --> idle: all lifted
```

**Two fingers** (`two-finger-gesture.ts`). At the start it notes the view, the midpoint *m*₀ and the distance *l*₀. For every move, with the present *m* and *l*:

> *z* = limit(*z*₀ · max(*l*, 24) / max(*l*₀, 24)),  *t* = *m* − (*z* / *z*₀)(*m*₀ − *t*₀)

The upper limit is 600. The lower limit *u* starts as min(5, *z*₀) and becomes 5 for the rest of the gesture as soon as *z* is 5 or more. It is the only thing that a move changes. Raising it cannot cause a jump, because *z* is at least 5 at that moment.

| Case | Follows from |
|---|---|
| Midpoint stays on its document point, also at a limit | The offset uses the limited zoom |
| Slow equals fast | Only start and present count, nothing adds up. A start below 5 % is the exception: there it counts whether the gesture reached 5 % |
| Fingers 0 to 23 px apart | Count as 24 px: no division by a tiny number, no jump when they part |
| Past a limit and back | The zoom changes again at the distance where the limit was reached |
| Fingers turn | Not in the formula |
| Start at 3 %, open to 4 %, close | Back to 3 %, no lower |
| Start at 3 %, open to 8 %, close | Stops at 5 % |
| Wheel during the gesture | The gesture starts anew from the present view and fingers |
| Third finger | Not one of the two, so it is not read |
| Cancelled, lost capture, lifted | All end in `done` |
| Viewport changes | `finish()`, as today for strokes |

- ***Ignore touch drawing:*** one finger is `resting` instead of `waiting`: it is known, but can only become part of two fingers. With the hand and Zoom tools the setting is not asked at all, so one finger goes to `pan` or zooms as always. A stylus press calls `finish()` first, as today, so resting fingers are forgotten and their later moves mean nothing.
- **Middle button:** arrives as `button === 1`. Browsers start their own scrolling on `mousedown`, so that event is prevented for this button.
- **Space:** a flag for "held", set on keydown and cleared on keyup, blur and dialogs. It is also set when a button has the focus, but only watched there: the default action is prevented only if the viewport or nothing has the focus. A press on the canvas while the flag is set pans. It moves the focus to the viewport, and the browser then does not press the button (§2.3). Fields, dropdowns and lists do not set the flag.
- **Focus:** the viewport gets `tabindex="0"`, `role="group"` and a name, and `focus({ preventScroll: true })` on every press. Choosing a tool does not move the focus, because `Shift+Tab` after a click must go on from the button (`keyboard-focus.spec.ts`). The first draft asked whether a control got its focus from the mouse. That is gone: only the kind of control counts.
- **Letters** use `event.key` with `event.shiftKey`, ignore `isComposing` and repeated Space, and leave Ctrl, Cmd and Alt to the browser. Single-letter shortcuts can disturb speech input. The app has this already, and changing it belongs to F024.
- **While cropping,** the overlay lies above the canvas and takes primary presses. Everything else reaches the viewport as usual.

### 4.2 Navigator

The picture stays the cached preview of 360 px that also becomes the library thumbnail. It depends on the content version only, so navigation cannot make it again. During a stroke the last one is shown, as today.

Over it lies an SVG with `viewBox="0 0 W H"` and one polygon: the four corners of the viewport through the inverse matrix. It is a computed value of the same matrix as the canvas, so both change in the same update. The SVG cuts off what lies outside.

```
┌──────────── Navigator ────────────┐
│  ┌─────────────────────────────┐  │
│  │        ╱‾‾‾‾‾‾‾‾╲           │  │   picture, upright
│  │       ╱  visible ╲          │  │   outline, turned with the view
│  │       ╲   area   ╱          │  │
│  │        ╲________╱           │  │
│  └─────────────────────────────┘  │
│  [fit][1:1]  [↺] [ 15° ] [↻]      │
│  [mirror ⇋][mirror ⥮]     [reset] │
└───────────────────────────────────┘
```

- **Pointer → document:** position in the picture × W / shown width. This box is read once when the drag starts.
- **Press inside the outline:** keeps the distance between pointer and centre, so nothing jumps. **Outside:** centres first.
- **Outline color:** the accent color with a thin contrasting edge, because it lies on any artwork.
- It is a focusable group with a name that mentions the arrow keys.

### 4.3 Status bar

`[−] 83% [+] [fit]  ⟲ 15° · mirrored   …   Saved locally`. The percentage becomes a button for actual size with the `<output>` inside. The view text appears only when it applies, in the free space before the save status. On small screens it is an icon with the same name for screen readers.

## 5. Bounds changes

### 5.1 One operation

Everything is described by one rectangle: the new canvas in pixels of the current one.

| Operation | Bounds |
|---|---|
| Crop | The frame |
| Resize with an anchor | *x* = −offset, where offset = 0, trunc((new − old) / 2) or new − old for start, centre, end; the same for *y* |
| Reverse of *B* on a W × H canvas | (−*B.x*, −*B.y*, W, H) |

`trunc` and not `floor`: growing and shrinking by the same odd number must cancel out (FR-BND-11). Growing by 3 adds 1 left and 2 right, and shrinking by 3 cuts 1 left and 2 right.

**Kept** = *B* ∩ canvas. **Cut** = canvas − kept, as at most four strips: above and below over the full width, left and right beside the kept part. They never overlap, so nothing is stored twice.

### 5.2 Interface

```ts
// drawing-engine.ts
changeBounds(bounds: Rect, action: 'resize' | 'crop'): boolean   // false: nothing to do
estimateBounds(bounds: Rect): CapacityEstimate
changeProperties(next: { dpi?: number; background?: Background }): boolean

// document-state.ts
| { kind: 'bounds'; bounds: Rect }                               // new DocumentChange
| { kind: 'meta'; keys: ('title' | 'cloudId' | 'dpi' | 'background')[] }
interface Layer { …; readonly painted: Rect | null }              // null: nothing painted
replaceCanvas(size: Size, layers: ReadonlyMap<string, { raster: RasterSurface; painted: Rect | null }>): RasterSurface[]

// memory-budget.ts: `cut` for this direction, `cutBack` for its undo (only for a new step)
| { kind: 'bounds'; layers: number; current: Size; next: Size; cut: number; cutBack?: number; otherDisplay: number }

// cut-pixels.ts
interface CutPixels {
  readonly bytes: number
  // `at` is the place of the old canvas in the target.
  restore(layerId: string, target: RasterSurface): void
  release(): void
}
cutPixels(rasters: RasterFactory, layers: readonly Layer[], strips: readonly Rect[]): CutPixels

// bounds-change.ts
interface PreparedBounds { size: Size; layers: Map<string, { raster: RasterSurface; painted: Rect | null }>; cut: CutPixels; display: RasterSurface; release(): void }
prepareBounds(rasters, renderer, document: DocumentState, bounds: Rect, returning?): PreparedBounds

// renderer.ts
prepare(bounds: Rect, layers: readonly Layer[], background: Background): RasterSurface  // drawn, not on screen
swap(prepared: RasterSurface): { goBack(): void; finish(): void }
// The constructors of renderer and engine take the container instead of a canvas.
type DisplayContainer = Pick<HTMLElement, 'append'>

// edit-history.ts
type StrokeStep = { kind: 'stroke'; layerId: string; before: string; after: string; region: Rect /* the whole canvas if not known */; paintedBefore: Rect | null }
type BoundsStep = { kind: 'bounds'; action: 'resize' | 'crop'; to: Size; bounds: Rect; cut: CutPixels; painted: ReadonlyMap<string, Rect | null> }
type PropertyStep = { kind: 'properties'; before: Properties; after: Properties }  // only what changed
```

`BoundsStep.bounds` is what the next undo or redo applies. `to` is only for the text in the panel.

### 5.3 One transaction

The first draft resized the canvas on screen and, after a failure, resized it back and drew it again. That needs memory exactly when there is none. Now everything that can fail comes first, and the change itself only exchanges references.

```mermaid
flowchart LR
  A[1 Check] --> B[2 Prepare] --> C[3 Verify] --> D[4 Commit] --> E[5 Release old] --> F[6 Tell others]
  A -- refused --> X[Nothing was allocated]
  B -- fails --> Y[Release what was prepared]
  C -- fails --> Y
  D -- fails --> Z[Exchange back] --> Y
```

| Step | What | Can fail | If it fails |
|---|---|---|---|
| 1 Check | Idle; valid bounds; not the same canvas; budget for this direction and its undo | Yes, normal | Nothing was allocated |
| 2 Prepare | Cut strips; new rasters with the kept part and restored strips; a second canvas of the new size with the complete picture | Yes: allocation, copy | Release what was made. Document, display and history were never touched |
| 3 Verify | Every new canvas has its size and real memory behind it (the existing pixel test of the factory); where the browser can tell, no source or target lost its content; every layer has a new raster | Yes | As in 2 |
| 4 Commit | Exchange the canvas in the page; exchange size, rasters and painted areas in the document; move the step in the history; set the display bytes | Not expected | Exchange back in reverse order. Old canvas, rasters and steps still exist, so this needs no memory |
| 5 Release old | Old rasters, old display, the step's used pixels, removed steps | No | – |
| 6 Tell others | `bounds`, then `history` | A listener may throw | All listeners are told, then the error is reported. The change stays |

**No waiting inside.** There is no `await` from step 1 to 6. So no save, preview, switch, paint or input can run in between: they see the document before step 1 or after step 4. The memory report is already delayed to the end of the current step. If C1 chose `ImageBitmap`, taking strips would be asynchronous. Step 2 would then need the `restoring` state and a check that nothing newer started, as stroke undo has.

**The second canvas.** It is made by the raster factory, so it is counted and tested like any raster. `handOver()` on the raster ends its counting there when the renderer starts to count it as the display. After the exchange, a waiting partial redraw is dropped, since the new display is complete.

**Copying less.** Added after measuring (verification log, T16). Neither changes the result, the memory rules or the order of the steps.

- *Layers:* only the painted part of a layer is copied. The rest is transparent in the new raster already. An empty layer is not copied at all.
- *Display:* when the new canvas lies inside the present one, its picture is one copy from the screen, instead of drawing every layer again. If a redraw is waiting, or the browser says that the canvas on the screen lost its content, the layers are drawn as before. They are also drawn when the canvas grows: WebKit reads the whole source for each partial copy, so drawing only the added strips took longer than drawing everything once.

**Who owns what.** The sheet is the stable part and belongs to Vue: its place, matrix, outline, cursor, `role="img"` and the name "Artwork". It has no children in the template, so Vue never looks for one. The canvases belong to the renderer from the first to the last:

| Moment | Renderer |
|---|---|
| Engine starts | Makes one canvas and appends it to the sheet. Without a 2D context it fails as today, and the library keeps working |
| Document switched, closed, reopened | Resizes the present canvas in place, as today |
| Bounds change | Exchanges canvas and context together. The old canvas is set to size 0 after the commit, and the reference to it is dropped |
| Studio hidden | Nothing: the studio is hidden, not unmounted, and the sheet stays |
| Engine disposed (the studio is unmounted) | Removes the canvas, sets it to size 0, cancels the frame. A new start begins with a new canvas in a new sheet |

Nobody else keeps the canvas or its context. The eyedropper asks the renderer. Input listens on the viewport, which is never exchanged, and pointers are captured there, so an exchange cannot lose a listener. The test whether a press is on the artwork asks for a canvas element, not for a certain one.

**Why an experiment is not enough:** the probe of §2.3 shows that browsers can exchange canvases. It says nothing about references in the app. So AC-66 runs the built application through switching, reopening, library visits and a restart after 1 and 25 exchanges. The app itself never unmounts the studio, so the test stops the app with Vue's `unmount` and starts its entry script again (that this works on the build is an assumption, checked in T14; otherwise a small test page mounts the studio twice).

**This is a small change to the renderer,** no new architecture: it makes its canvas itself, canvas and context become replaceable, and two methods are added. Switching documents keeps today's path (`attach`), which F007 does not touch.

**What cannot be promised.** An app can only react to failures that it is told about:

| Failure | Known when | Result |
|---|---|---|
| Budget, no context, no memory behind a canvas, an exception | Steps 1 to 3 | Complete return |
| Browser drops canvas content after a graphics failure | Later, by an event; not at all in WebKit | Open pixels may be lost, with or without F007. The stored project stays. F008 |
| Browser ends the page for lack of memory | Never | As above. The budget lowers the risk |

**Copying:** `drawImage` with whole numbers, no transform, no smoothing, full opacity, onto a cleared raster. Source and target pixels then match one to one. The probe confirms it in three browsers.

**Previews** follow the version numbers, which increase for every layer.

### 5.4 History

One list of steps for each document, in order of time. The class keeps its methods and rules. New is only:

- three kinds of steps, and undo that asks for the kind;
- `confirmUndo` and `confirmRedo` can replace the step by its reverse;
- every place that drops steps releases `cut`: limit, new step, clear, close.

| | Stroke | Bounds | Properties |
|---|---|---|---|
| Undo applies | PNG from before | Reversed bounds and cut pixels | Earlier values |
| Waits for decoding | Yes, as today | No | No |
| Canvas memory of the step | 0 (its PNG texts are counted by `usage()`, as today) | Cut pixels | 0 |
| Needs memory to undo | One layer and the decoded image, as today | Spec §8.2 | None, so it is never refused for memory |

Strokes keep their PNG path unchanged. It always fits, because steps are taken in order: when a stroke is undone, the canvas has the size it had when it was drawn.

**Redo steps** are released when a new step is committed, not before. So a refused or failed change keeps them.

**Refusal.** The step stays the latest one. Nothing is skipped, so older steps wait behind it. The message for undo and redo says what is needed and what is free, and to close other documents if that helps. It leaves out "use fewer or smaller layers".

| Case, found with `wouldFit` as today | Text |
|---|---|
| Closing others is enough | "Undoing the resize needs about 380 MiB of canvas memory, and 120 MiB are free. Close other documents and try again. Nothing was changed." with the way to the open documents |
| Closing others is not enough, or none is open | "Undoing the resize needs about 380 MiB of canvas memory, and 120 MiB are free. Closing other documents would not free enough. Nothing was changed. You can still draw, save and export." |

The numbers are examples. The text comes as the usual notice, which screen readers announce, at every attempt. *Undo* is not switched off, because a disabled button could not explain why, and the answer can change at any time.

**Layers that changed in between.** Adding and duplicating are no steps, so a layer can exist now that did not exist when the canvas was cropped.

| Example | Result |
|---|---|
| Crop, add layer, undo | The new layer has no strips; its new area is transparent |
| Grow, draw outside, duplicate the layer, undo twice | The stroke goes. Then the copy, which still has pixels outside, is cut, and they are kept in the redo step (E1) |
| Grow, paint outside, duplicate, undo twice with too little memory | The stroke goes; the second undo is refused and its step stays (spec §8.3) |
| Crop, delete a layer | The history is empty. The crop cannot be undone, as with strokes today |
| Crop, undo, duplicate, redo | Redo cuts and keeps what the layers have now, not what they had before |

**Reference model for the tests** (AC-37). It must not promise more than the app does:

- State: size, DPI, background, ordered layers with properties and complete pixels.
- A step stores, for each layer that exists at that moment, a complete copy of its pixels before and after, or the property values.
- Undo of a stroke replaces the pixels of one layer. Undo of a bounds change moves the present pixels of every layer by the reversed bounds and takes the rest from the stored copy **of that layer id, if there is one**, else transparent. What it cuts is stored for redo.
- Layer operations change the state and store nothing. Deleting and merging empty both lists.
- It is written without strips, painted areas, budget or display, so it cannot share their mistakes.

### 5.5 Painted areas

Each layer has `painted`, a rectangle outside of which it is certainly transparent, or `null`.

| Event | `painted` becomes |
|---|---|
| New layer | `null` |
| Loaded layer | The whole canvas, or `null` if the file has no picture for it |
| Stroke segment | Union with the segment's region, which `markPixels` receives already |
| Undo of a stroke | The value from before the stroke |
| Redo of a stroke | Union with the region of the stroke |
| Duplicate | Same as the source |
| Merge | Union of both |
| Bounds change | Moved and cut to the new canvas |
| Undo or redo of a bounds change | The value kept in the step; for layers that joined later, moved and cut |
| Anything whose region is not known for certain, such as a brush that failed while writing | **The whole canvas** |

- **The safe value is the default.** `replaceRaster` and `insertLayer` take the area as an optional value and assume the whole canvas without it. Only a caller that knows better can make it smaller. So a later feature that forgets it costs memory, not pixels.
- **Estimates are never kept.** `cut` and `cutBack` are calculated from the present areas at each check, for the change and again for its undo and redo. `cutBack` uses the areas that the change will leave. Area that a change adds is certainly empty, so a layer that was marked as a whole before growing is known again to end at the old canvas. A layer that is marked as a whole **after** growing makes the next check of undo count the added area.
- Strips are cut to `painted` before copying. An empty strip is not kept.
- **Why it is safe:** the region of a segment is the same one that decides what is redrawn. If it were too small, strokes would already leave gaps on the screen. But a gap is only ugly, and here a pixel would be lost. So AC-56 checks the claim with real strokes of both brushes.
- **Why the earlier value may return:** steps are undone in order, so the layer then has exactly its earlier pixels.
- **Not chosen:** reading each layer to find its real edges (33 MiB for one A4 layer, and slow), or a map of small blocks (a first step to tiles).

### 5.6 DPI and background

```
changeProperties(next)
  engine must be idle
  change = document.updateMeta(next)                      ; checks all values, then changes; null: nothing differs
  history.add({ kind: 'properties', before, after })
  background changed: visualVersion + 1; renderer: checkerboard on or off, redraw all once
  tell others: 'meta', then 'history'
```

- **No raster, no pixels.** The redraw composites the existing layers onto the existing display with the next frame, as changing the opacity of a layer does.
- Both changes go through `documentChanged` like any edit: unsaved mark, autosave timer, texts. Going back to the stored value by undo also counts as an edit, as it does for strokes.
- The engine accepts what a file may contain: every positive DPI. The range of 1 to 2400 is a rule of the field. Otherwise undo could not return to 5000 DPI.
- `EngineDocument.updateMeta` stays for title and cloud link, which are no steps.
- A property step and a bounds step do not influence each other: undo of a resize keeps the present DPI and background, which are those of that moment, because later steps were undone first.

**Dialog.** *Canvas properties* stands below *Resize canvas* in the studio menu.

```
┌─ Canvas properties ──────────────────┐
│ Pixels      2480 × 3508 px           │
│             Not changed here         │
│ Resolution  [ 300 DPI        ▾ ]     │
│ Print size  209.97 × 297.01 mm       │
│                                      │
│ Background  [□ White][▦ Transparent] │
│             [■ Custom]  [color]      │
│                          [ Apply ]   │
└──────────────────────────────────────┘
```

- Print size follows while typing, with the calculation of the New canvas dialog.
- *Apply* is off while nothing differs or a value is wrong.
- **Alternatives:** the same fields in the resize dialog (one button for a change that removes pixels and one that does not); in the head of the studio menu beside the title (applies at once, and would grow the longest dialog); in the inspector (a fifth panel for something rarely used).

### 5.7 Resize dialog

```
┌─ Resize canvas ──────────────────────┐
│ [Landscape][Square][Portrait][HD]    │
│ Width (px)      Height (px)          │
│ [ 1600 ]  [🔓]  [ 1200 ]             │
│ Keep artwork at                      │
│ [↖][↑][↗]      ┌──────────────┐      │
│ [←][•][→]      │   ┌──────┐   │      │
│ [↙][↓][↘]      │   │ now  │   │      │
│                │   └──────┘   │      │
│                └──────────────┘      │
│ Adds 160 px left and right, 200 px   │
│ above and below. Artwork is never    │
│ stretched.                           │
│                  [ Resize canvas ]   │
└──────────────────────────────────────┘
```

The anchors are a radio group with arrow keys. The text has room for its longest form, so the dialog does not change its size. When something is cut: "Removes 80 px on the right. Undo brings them back while the step is among the last 12 and this document stays open."

### 5.8 Crop mode

- `use-crop.ts` owns the frame, in document pixels. It lives in the page, not in the document, because it ends with every change of document.
- **Overlay:** an SVG over the viewport. The dimmed area is the viewport minus the four frame corners through the matrix. The SVG takes all presses itself. Which handle is meant is calculated by `targetAt` from positions on the screen (spec §6.4), not left to the order of overlapping elements. So it is the same in every browser and can be tested without one.
- **Ratio lock,** in document pixels, with the ratio *r* = width / height noted when the lock was turned on:
  - *Corner:* the opposite corner is fixed. The larger of the two wishes counts: width = max(|dx|, |dy|·*r*). It is limited by the room to the edges of the canvas in both directions.
  - *Side:* the opposite side is fixed. The dragged direction sets its size, and the other one follows evenly on both sides of its middle. It is limited by the nearer edge there, so the middle does not move.
  - *Rounding:* the side that leads is rounded to a whole pixel first. The other one is this side times or divided by *r*, rounded, at least 1. So it is within half a pixel of the exact ratio, which cannot be avoided. If the even split leaves half a pixel, right or bottom gets the larger part.
  - *No drift:* *r* stays the pair of whole numbers noted with the lock. Every change is calculated from it, never from the rounded frame. A frame of 100 × 67 from 3 : 2 that grows to 300 px gets 200, not 201.
- **Arrow keys:** the direction on the screen goes through the inverse matrix, and the document axis with the larger part is used.
- **Dragging:** pointer → document by the inverse, then the nearest whole pixel. Working in document pixels makes rotation and mirroring disappear from the rules. The offset between pointer and edge at the start is kept, so nothing jumps.
- **Bar:** takes the place and height of the brush settings, which are of no use while cropping. So the viewport keeps its size and the view does not move. It has left, top, width, height, lock, *Cancel* and *Crop* at every width; the first draft hid the position on phones.

```
360 px:  [X ][Y ][W ][H ][🔒][✕][✓]     4 × 52 + 3 × 44 + 6 × 2 = 352 px, inside 2 × 4 px padding
```

On small screens the labels are single letters above the fields with full names for screen readers, and the buttons are icons. 52 px hold four digits at 16 px, the size below which Safari on iOS zooms into a field (assumption, checked in T15). If it does not fit in one browser, the bar gets a second row that lies over the viewport, so that the viewport still keeps its size.

- **Hints** (FR-CRP-07) are in the status bar, and in the description of the frame for screen readers.

## 6. Keeping cut pixels

### 6.1 Candidates

| | A: `ImageData` | B: canvas copy | C: `ImageBitmap` | D: PNG |
|---|---|---|---|---|
| Path | Premultiplied → straight → premultiplied | Premultiplied throughout | Premultiplied, as far as known | Straight, compressed |
| Exact in the probe | Yes | Yes | Yes | **Not in WebKit** |
| Can be timed as one step | Yes | Yes | No, asynchronous | No, decoding is asynchronous |
| Counted by the raster factory | Needs an addition | **Yes, as it is** | Needs an addition | Outside the budget today |
| Released at once | When collected | **Yes, by size 0** | Yes, `close()` | When collected |
| Risk | Rounding on other systems; memory freed late | Many small canvases: at most 4 for each layer and step | Colour handling differs between browsers | Known errors |

**Starting point: B.** It is the same kind of copy that builds the new layers, needs no new way to count or release, keeps the operation in one step, and has no conversion that could round. It is not chosen in advance: the first probe is preliminary.

### 6.2 Checkpoint C1

An opt-in browser workload with the same strips for all candidates. Each browser runs headless, and Chromium also with a window. A window does not prove that a graphics card is used. The log therefore notes the renderer that the browser reports, and says "unknown" if it reports none.

| Measured | How | Must be |
|---|---|---|
| Difference after 1, 12, 50 rounds of cutting and restoring | Opaque, translucent (all 256 opacities), transparent; odd sizes | 0 bytes |
| The same with **real brush pixels** | Strokes with the Canvas 2D and the Rust brush, hard and soft, low opacity, eraser. Painted in the app on one layer without background, where the canvas shows exactly the layer; then copied from there | 0 bytes |
| Take, restore | Median and spread of five runs after one warm-up run | Information |
| **Whole operation**: take, build layers, display, release | Same | Not slower than D by more than *N* |
| Longest block of the page | Longest gap between frames, and long tasks where the browser reports them | Not longer than D by more than *N* |
| Kept bytes | **Calculated:** strips × 4. **Counted:** canvases and buffers | Counted equals calculated |
| Highest bytes | Counted | At most spec §8.2 |
| Released by the app | Counted, after each round | Exactly the value before the round |
| **Measured** memory of the browser processes | From the operating system, as W5 of F002 does: level before, during and after, and over 50 rounds | Bounded growth by the rule of NFR-07. The level is information. **Memory that the browser keeps for reuse after a release does not count against a candidate** |
| Many small canvases | 1,920 strips (4 × 40 layers × 12 steps) of 64 × 1 px: time, process memory for each beside its pixels, failures | All work; the overhead is reported |

Sizes: 1280 × 800 × 3, 2560 × 1440 × 4, A4 × 5, and 4096 × 4096 × 4 if the machine allows, cut to 80 % of each side.

**Rule**

1. A candidate that misses a "must" is out.
2. B stays the choice unless another remaining candidate is **materially better**: at least 20 % and more than *N* better in the whole operation or in measured memory while steps are kept (not after their release), in at least two browsers, and not worse by more than *N* in the third.
3. Then the log compares both in words: gain, code that is added for counting and releasing, and for C the asynchronous step that weakens §5.3. The simpler one wins unless the gain clearly outweighs that. You see this comparison at C1.
4. **If none passes, T09, T12, T14 and T15 stop** and the results come to you. Navigation, DPI and background go on.

**Result, 2026-12-31: canvas copies (B).** Five runs for each browser; all values and what was skipped are in the verification log.

| | Canvas copy | `ImageData` | `ImageBitmap` | PNG |
|---|---|---|---|---|
| Differing bytes, worst case | 0 | 0 | 0 | 59,599 in WebKit: out |
| Crop of W2 in ms: Chromium / Firefox / WebKit | 70 / 89 / 194 | 83 / 166 / 187 | 72 / 157 / 186 | 167 / 199 / 516 |
| Undo of it | 71 / 90 / 208 | 73 / 89 / 184 | 76 / 121 / 184 | 75 / 111 / 403 |
| Process memory while the step is kept, over the level before | 21 / −2 / −3 MB | 21 / 20 / 11 MB | 20 / 224 / −4 MB | – |
| Bounded over 50 rounds | Yes | Yes | Yes | Yes |

No other candidate is materially better in two browsers. One condition came out of it: Chromium on a real graphics card gives released canvases back only if they were read once. The check of one pixel in `raster-factory.ts` does that, so every strip and every prepared display has to come from there.

## 7. Persistence and other features

| Area | Effect |
|---|---|
| Saving | None. A snapshot is taken from the document as it is. Every changed layer has to be encoded once more, as with *Resize copy* today. For A4 with five layers in WebKit that may block for about 2.8 s (estimate from F006: 5 × 566 ms). It is measured in T16 and belongs to F029 |
| File format, database | None |
| Export | None: it draws the layers, not the display. The present DPI and background are used, as today |
| Library, thumbnail | The new shape or background comes with the next save. DPI does not change the picture |
| Conflict, copy, close | None. A crop is an unsaved edit like others |
| WASM brush | None: it gets regions of the layer it paints on |
| Cloud | Mock only; the link stays |

## 8. Errors

| Failure | Handling |
|---|---|
| `RasterBudgetError` | Before any allocation. Explained by `explainRefusal`, with its own text for undo and redo |
| `RasterAllocationError`, or any exception, in steps 2 and 3 | Everything prepared is released in one place, `PreparedBounds.release()`. Nothing else was touched |
| Exception in step 4 | Exchange back without allocating, then as above |
| Exception in a listener | The change stays; the other listeners run; the error is reported |
| Undo or redo refused or failed | Step stays where it was |
| Matrix without viewport size | `null`; input is ignored |

## 9. Technical decisions

| ID | Decision | Alternatives | Trade-off |
|---|---|---|---|
| TD1 | One CSS matrix on the document-sized canvas (D4) | Viewport-sized canvas | No redraw while navigating, and artwork cannot be touched. The browser does the scaling, so it looks slightly different in each |
| TD2 | Offsets between centres | Offset of the top left corner | Resizing the window needs no code; formulas have one more term |
| TD3 | Mirror after rotation | Mirror before | §3.3 |
| TD4 | Native `DOMMatrix`, with a small fake for Node | Own matrix functions; test only in the browser | Follows your requirement. The formulas are still tested quickly, the inverse is trusted to the browser and checked there |
| TD5 | Vue `computed` as cache, no frame callback | Own cache with flags; `requestAnimationFrame` | §3.6 |
| TD6 | One operation with bounds for resize, crop, undo and redo | One path for each | One place for atomicity, budget and tests. Undo copies the kept part, although it exists already |
| TD7 | All new layers **and a second display** are made before anything is exchanged | Layer by layer, rebuilding after a failure; resizing the display in place | Needs more memory (spec §8). But going back would itself need memory just when none is left, so it could not promise FR-BND-06 |
| TD8 | Strips for each layer | One rectangle around everything cut | Up to four pieces instead of one, but nothing kept twice |
| TD9 | Extend the history class and rename it | A second history beside it; a general command system | One order of steps. F014 can build on it |
| TD10 | Refuse when undo does not fit, checked in both directions before the change | Remove old steps; crop without undo | Q1, E2 |
| TD11 | Keep the preview image for the navigator | A live canvas | No work while navigating, and shared with the library picture. It shows a stroke only when it has ended, as today |
| TD12 | Painted area for each layer | Keep all added area; search the pixels; block map | §5.5 |
| TD13 | Properties are a step of their own kind, without the bounds machinery | One general step with optional parts | Each kind stays simple; undo asks for the kind once more |
| TD14 | Move DPI rules and two fields to `shared/` | Copy them; let studio import from canvas creation | One set of rules. It touches the New canvas dialog, so it is a commit of its own with unchanged tests |
| TD15 | Pinch from its start | Add up single moves, as today | §4.1. After passing a limit, the fingers must come back first |

## 10. Risks

| Risk | How it is found | Then |
|---|---|---|
| A rotated 4096 px canvas moves slowly, above all without a graphics card | T08, five runs, three browsers | Try `will-change` with measurements; if not enough, stop and report (C3) |
| The zoom-dependent styles make zooming slower | T08 compares with and without | Draw outline and checkerboard in a separate element behind the canvas |
| Scaling by transform looks different from scaling by width | Visual baselines, T04 | Report before updating any image |
| Canvas copies meet a limit in WebKit or on devices | C1; real devices are not covered | `ImageData` |
| Painted area too small, so undo loses a pixel | AC-56 with real strokes; random sequences | Enlarge the region of the brush. If the cause stays unknown, keep whole strips and accept the lower limits of spec §8.3 |
| Something keeps using an exchanged canvas | AC-66 in the built app, 25 exchanges | Ask the renderer for the present one there |
| Exchanging the canvas shows an empty frame in one browser | T10 records frames around the exchange | Keep both canvases in the sheet for one frame |
| Tests or styles depend on `.viewport > canvas` | T04, full suite | The selector is `.viewport canvas`; report others |
| Space on a tool button that was just clicked presses it once more, if the canvas is not touched | By design: native behaviour goes first | It chooses the same tool again. If it disturbs, F024 |
| Two contacts of a resting hand move the view | Real tablets, not covered here | Artwork is never touched. F009 |
| Workloads do not fit on the machine | Guard of the existing harness | Recorded as skipped; you decide at C6 |
| `drawing-engine.ts` (1003 lines) grows further | Review in T12 | Bounds logic lives in its own modules; the engine only orders the steps |

## 11. Testing

| Level | What |
|---|---|
| Unit, Node | View formulas with seeded values; bounds, strips, anchors, ratio, frame; history rules; engine with pixel-accurate fakes: every failure point, random sequences against a model, counted bytes |
| Browser, 3 engines | Mapping against real geometry, dots under the pointer, gestures, keys, navigator, dialog, crop, undo with real pixels, save and open |
| Both brushes | The Canvas 2D brush in the normal suite. The Rust brush with a local `wasm-pack` build and in `tests/stack` |
| Performance, opt-in | §11.1 |
| Visual | Chromium, Windows and Linux |

**Touch and pen** are synthetic events, as in the existing specs. This does not prove how real tablets behave.

New browser specs: `navigation.spec.ts` (view, input, navigator), `canvas-bounds.spec.ts` (resize, crop, undo) and `canvas-properties.spec.ts` (DPI, background). They get their row in the table of `CLAUDE.md`.

**Injected failures** (unit tests with the existing fakes): the *n*-th allocation, the *n*-th copy, the drawing of the prepared display, the exchange of the canvas, `replaceCanvas`, the move in the history, and each listener. For change, undo and redo. After each, the test compares pixels, steps, view, display element and counted bytes, and that the rollback made no allocation.

### 11.1 Performance method

The harness of F002 stays: five runs, median, spread, *N*, time and work in separate passes, a guard for memory, results as JSON.

- **Input:** one event for each animation frame, 300 for each run, along a fixed path. First one unmeasured pass of the same path.
- **Order:** reference and new build in turns (A B A B …) on the same day, one worker, nothing else running.
- **Quiet start:** autosave off by its setting, status "Saved locally", navigator picture made, inspector closed (open for V4), then 500 ms without work. So counters contain only navigation.
- **Slow frames:** over 33.4 ms, as in F002. `summarize.mjs` today calls any increase from 0 "worse beyond noise"; for this count it gets the allowance of NFR-04.
- **Modification apart from saving:** the operation is timed from the button to the first frame after it. The encoding of the following save is timed on its own, as information.

| Workload | Size × layers | Bounds changes, all with sides up to 4096 px |
|---|---|---|
| W1 | 1280 × 800 × 1 | → 1024 × 640; → 1600 × 1000 |
| W2 | 2560 × 1440 × 4 | → 2048 × 1152; → 3200 × 1800 |
| WA | 2480 × 3508 × 5 | → 1984 × 2806; → 2896 × 4096 |
| WM | 3508 × 2480 × 4 | → 2480 × 3508, one side grows and one shrinks |
| WG | 2048 × 2048 × 4 | → 4096 × 4096 |
| WL | 4096 × 4096 × 4 | → 3276 × 3276. Growing is not possible |
| WX | 4096 × 4096 × 7 | → 3276 × 3276 |

The 125 % of the first draft would have been 3100 × 4385 for A4, which is refused. A refused operation is never compared with a successful one. If only one side of a comparison succeeds, it is reported alone.

| Compared | With | Rule |
|---|---|---|
| V1 pan, V2 wheel | Same input, build before F007 | NFR-04 |
| V3 pan turned and mirrored, V4 navigator, V5 two fingers | Target; V1 of the same build as information | NFR-12 |
| B1 resize, top left anchor | *Resize copy* to the same size, build before F007. Both end with the same picture and size on the screen | NFR-06, first rule |
| B2 undo and redo of a bounds change | The change itself, same document | NFR-06, second rule |
| P1 DPI, background and their undo | Counters | NFR-13 |
| Undo of a stroke | Nothing: it restores one layer from PNG, while a bounds undo restores all layers | Reported alone |

## 12. Documentation

With the code: `docs/codebase-map.md` (new folder `editor/viewport/`, places to look), `docs/limits-and-security.md` (limits of spec §8, 12 steps, the refused undo of spec §8.3, DPI in PNG), `docs/flows/02` and `03` with their JSON, the shortcuts dialog, `CLAUDE.md` (spec table). The README gets at most one line.
