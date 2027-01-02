# F007 — Canvas Navigation and Modification: Specification

| Field | Value |
|---|---|
| Feature | F007 — Canvas Navigation and Modification (original F010 and F011) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Branch | `feat/f007-canvas-navigation-modification` |
| Status | **Approved (G1) on 2026-12-30**, including E9 to E14, Q5 and the final clarifications (§13). Implemented on the branch (G2 on 2026-12-30), with results in [verification-log.md](verification-log.md). Not merged |
| Audit | 2026-12-30, `main` at `29a165d` (F006 merged, clean tree) |

"F002" or "F006" with a requirement number means the specification of that feature. Those rules stay in force, unless §11 says that one changes.

Statements are marked where it matters: **verified** (read in the code or measured, with the source), **estimate** (calculated) or **assumption** (to be checked by the task named).

## 1. Overview and objectives

Artists can zoom and pan today, but only around the middle of the canvas, and cannot turn or mirror the view. Changing the canvas size makes a second document, and cropping does not exist. DPI and background can only be chosen for a new canvas.

Objectives:

1. Zoom, pan, rotate and mirror the view freely, with the pointer always exactly on the artwork under it.
2. Navigation never changes, redraws or saves artwork.
3. The navigator shows what is visible and moves the view.
4. Resize and crop the open document in place, with undo.
5. Every pixel that is kept stays exactly as it was. Every pixel that is cut comes back with undo.
6. Memory for undo is counted and limited, and an operation that does not fit is refused before anything changes.
7. Change DPI and background of the open document, with undo, without touching a single layer pixel.

## 2. Current implementation

### 2.1 What exists and is reused

All verified in the code on 2026-12-30.

| Part | Where | State |
|---|---|---|
| Document-sized display canvas, partial redraws | [`renderer.ts`](../../frontend/src/editor/rendering/renderer.ts) | Complete. Not changed by navigation |
| Zoom and position for each document | [`workspace-document.ts`](../../frontend/src/session/documents/workspace-document.ts), `DocumentView` | Extended with rotation and mirroring |
| Pointer, wheel and pinch handling | [`use-canvas-input.ts`](../../frontend/src/features/studio/composables/use-canvas-input.ts) | Extended |
| Preview image, cached by content version | [`document-previews.ts`](../../frontend/src/editor/rendering/document-previews.ts) | Complete. Already not made again by zoom and pan. The library picture of a save uses the same image |
| Counted rasters and the shared budget | [`raster-factory.ts`](../../frontend/src/editor/raster/raster-factory.ts), [`memory-budget.ts`](../../frontend/src/editor/raster/memory-budget.ts) | Extended by one request kind |
| Undo steps of each document | [`stroke-history.ts`](../../frontend/src/editor/engine/stroke-history.ts) | Extended by one kind of step |
| DPI and background in document, file, display, previews and PNG export | [`document-state.ts`](../../frontend/src/editor/document/document-state.ts), [`png-density.ts`](../../frontend/src/editor/raster/png-density.ts) | Stored, shown and exported already. Only changing them is missing |
| DPI rules, print size, resolution and background fields | `canvas-dimensions.ts`, `NewCanvasDialog.vue` in `features/canvas-creation/` | Shared with the new dialog |
| Size rules of a canvas | [`drawing-document.ts`](../../frontend/src/editor/document/drawing-document.ts), `MAX_DIMENSION` | 1 to 4096 whole pixels for each side |

### 2.2 Gaps

| Gap | Evidence (code, unless noted) |
|---|---|
| **G1** Pointer mapping uses the bounding box of the canvas. A rotated box is larger than the canvas, and a mirrored box looks the same as an unmirrored one, so both would map wrongly | `clientToDocument` in `geometry.ts` |
| **G2** Zoom is centred on the canvas, not on the pointer | `zoomBy` changes only the zoom |
| **G3** Zoom is rounded to whole percent on every step, so small steps of a slow pinch are lost | `Math.round` in `zoomTo` |
| **G4** Every wheel event zooms by a fixed 10 %, whatever its size, so a trackpad zooms much faster than a wheel | `@wheel.prevent` in `StudioWorkspace.vue` |
| **G5** A pinch zooms around the canvas centre, so the artwork slides away under the fingers | `move` in `use-canvas-input.ts` |
| **G6** No rotation, mirroring, actual size, Space or middle-button panning, keyboard panning | – |
| **G7** The navigator is a picture. Selecting it fits the canvas | `Inspector.vue` |
| **G8** Resizing opens a copy, always anchored at the top left, passes through PNG, and cannot be undone | `openResizedCopy` in `use-documents.ts` |
| **G9** No cropping | – |
| **G10** DPI and background of an open document cannot be changed | `updateMeta` in `document-state.ts` accepts only title and cloud id |
| **G11** A larger display cannot be prepared without giving up the old one, so a failure would need new memory to go back | `attach` in `renderer.ts` resizes the canvas on screen |
| **G12** *Ignore touch drawing* also blocks two-finger navigation with drawing tools | `down` in `use-canvas-input.ts` |

### 2.3 What does not exist

- **WebGL.** There is one Canvas 2D display. F002 decided against WebGL (design D5) and the backlog has it in F029. "Both backends" in this document means the two **brushes**: Rust/WASM and Canvas 2D.
- **Masks and selections.** They belong to F015 and F016.
- **A brush outline under the pointer.** The studio shows a CSS cursor. F007 adds no outline; one that is added later uses the same mapping (FR-MAP-01).

## 3. Scope

**In scope:** view state and mapping; zoom, pan, rotation, mirroring, fit, actual size and reset; navigator; resizing and cropping in place; DPI and background of the open document; undo for all of them; memory rules; tests and documentation.

**Out of scope**

| Item | Owner |
|---|---|
| Image scaling and resampling | F031, a new backlog entry |
| Twist-to-rotate, pen buttons, palm rejection, stylus eraser | F009 |
| Undo for layer operations, saved undo history, pixel deltas for strokes | F014 |
| Masks, selections, transforming layers | F015, F016 |
| Configurable shortcuts | F024 |
| Viewport-sized renderer, tiles, WebGL, workers, canvases over 4096 px | F029 |
| *Resize as copy* | Not wanted (D1). *Duplicate* in the library stays |
| Storing the view between visits | Not in the backlog |

No change to file format, database, backend, Rust or Docker, and no new dependency.

## 4. User stories

| ID | Story |
|---|---|
| US-01 | As an artist, I zoom into the detail under my pointer without having to pan afterwards. |
| US-02 | As an artist, I turn the canvas so that a stroke fits the movement of my hand. |
| US-03 | As an artist, I mirror the view to check proportions, and I am sure that my artwork is not mirrored. |
| US-04 | As an artist at high zoom, I see where I am and go elsewhere with the navigator. |
| US-05 | As an artist who ran out of room, I add space on the side where I need it. |
| US-06 | As an artist, I crop to a better composition, see it first, and undo it if I was wrong. |
| US-07 | As an artist with large canvases, I am told before anything happens when an operation does not fit into memory. |
| US-08 | As a print artist, I correct the DPI of a finished drawing and see its print size, without a pixel changing. |
| US-09 | As an artist, I change the paper color or make it transparent, and my layers stay as they are. |
| US-10 | As a tablet artist, I let the canvas ignore my hand for drawing and still zoom and pan with two fingers. |
| US-11 | As an artist using a keyboard, touch or a pen, I can do all of this. |

## 5. Functional requirements

Words used below:

- **View:** how the document is shown: zoom, position, rotation, mirroring. It is not part of the artwork.
- **Bounds change:** resizing or cropping. Its **bounds** are the rectangle of the new canvas, in pixels of the current one.
- **Property change:** a new DPI, a new background, or both.
- **Kept** pixels lie in both the current and the new canvas. **Cut** pixels lie only in the current one.
- **Painted area** of a layer: a rectangle known to contain every pixel of it that is not fully transparent. It may be larger than needed, never smaller.

### 5.1 View (FR-VIEW)

- **FR-VIEW-01.** Each open document has one view: zoom, position, rotation, horizontal and vertical mirroring. It is the only source for the canvas on screen, pointer mapping, navigator and crop frame.
- **FR-VIEW-02.** The view keeps fractional values. Only displayed text is rounded: zoom to whole percent, rotation to a tenth of a degree.
- **FR-VIEW-03.** Users can zoom between 5 % and 600 %. A zoom step beyond a limit ends exactly at the limit.
- **FR-VIEW-04.** **Fit** shows the whole canvas with 24 px of space on each side, including its rotation, and centres it. It keeps rotation and mirroring. It never enlarges beyond 100 %. If less than 5 % is needed, it goes below the limit, because its purpose is to show everything. From there, zooming out does nothing, and zooming in multiplies the present zoom as anywhere else, without jumping to 5 %. Once the zoom has reached 5 %, that is the lower limit again, also within the same gesture.
- **FR-VIEW-05.** **Actual size** is 100 %, one CSS pixel for each document pixel, around the centre of the viewport.
- **FR-VIEW-06.** Rotation has any angle, stored in the range above −180° up to 180°. Buttons turn by 15° around the centre of the viewport, always in the direction they show on the screen, also when the view is mirrored.
- **FR-VIEW-07.** Mirroring flips the picture on the screen left to right, or top to bottom, around the centre of the viewport, at any rotation. Mirroring twice gives the earlier view.
- **FR-VIEW-08.** **Reset view** removes rotation and mirroring and fits the canvas.
- **FR-VIEW-09.** The view survives switching documents, visits to the library and *Save as a copy*. A document shown for the first time is fitted. The view ends when the document closes, and is never stored.
- **FR-VIEW-10.** No view change alters a pixel, redraws a layer, creates an undo step, marks the document as unsaved or starts a save.
- **FR-VIEW-11.** After a bounds change, its undo or its redo, kept pixels stay where they are on the screen. Only if no part of the new canvas would then be visible, it is centred, with the same zoom, rotation and mirroring.
- **FR-VIEW-12.** When the size of the viewport changes, the point in its centre stays in its centre.

### 5.2 Mapping (FR-MAP)

- **FR-MAP-01.** Pointer input of both brushes, the eyedropper, the navigator, the crop frame and every later overlay use one forward and one inverse matrix (design §3).
- **FR-MAP-02.** Both matrices are calculated again only when the view, the canvas size or the viewport size changes.
- **FR-MAP-03.** The first pointer event after a view change uses the new view, also if the browser has not painted it yet.
- **FR-MAP-04.** While a pointer is pressed and moves, no layout is read. The position of the viewport is read when a gesture starts, and again if the viewport changes.
- **FR-MAP-05.** The mapping does not depend on the device pixel ratio.
- **FR-MAP-06.** Screen positions start at the inner edge of the viewport's border, and document positions at the top left corner of the first pixel. The outline of the canvas takes no space, so it never shifts the artwork.

### 5.3 Input (FR-INP)

- **FR-INP-01.** The wheel zooms at the pointer. The step follows the distance that the browser reports, so a wheel and a trackpad feel alike. Trackpad pinches, which browsers report as Ctrl + wheel, zoom the view and never the page.
- **FR-INP-02.** The Zoom tool zooms at the point that was selected; with Shift it zooms out. Buttons and keys zoom around the centre of the viewport.
- **FR-INP-03.** The hand tool, the middle mouse button, and Space held with any tool pan with the pointer. Releasing Space during a pan does not end it.
- **FR-INP-04.** With two fingers, the document point that was under their midpoint at the start stays under their midpoint. The zoom at the start is multiplied by the change of their distance. Their angle is ignored. So the result depends only on where the fingers started and where they are, not on the way between. The one exception is the lower limit after a fit below 5 % (FR-INP-07).
- **FR-INP-07.** For the zoom, a distance under 24 px counts as 24 px. At a zoom limit the fingers still move the canvas, and the zoom changes again when they come back to the distance where the limit was reached. A gesture that starts below 5 % can go back to its start zoom, but no lower. As soon as it has reached 5 %, it cannot go below 5 % any more. A view change from elsewhere, such as the wheel, makes the present finger positions the new start.
- **FR-INP-08.** A third finger is ignored. Two-finger navigation ends when one of its two fingers is lifted, cancelled or loses capture, or when the viewport changes its size or the window loses focus. The fingers that are left do nothing until all are lifted.
- **FR-INP-09.** *Ignore touch drawing* blocks only what one finger does with a drawing tool or the eyedropper. Two fingers navigate. One finger still pans with the hand tool and zooms with the Zoom tool, exactly as when the setting is off. The stylus draws. During a stylus stroke all touches are ignored.
- **FR-INP-10.** Navigation gestures never draw, never change the document, and never move the crop frame.
- **FR-INP-05.** Keys follow the table in §6.2. They do nothing while a dialog is open, text is being edited or composed, or a stroke is running. Existing keys keep their meaning. Space and arrow keys act on the canvas only when the viewport has the focus or nothing has it. No key takes the native effect away from a focused control.
- **FR-INP-11.** The viewport can be focused with the keyboard and has a name and a visible focus. Pressing on it gives it the focus. Choosing a tool or panel does not move the focus.
- **FR-INP-06.** Conflicts are decided as in §6.3.

### 5.4 Navigator (FR-NAV)

- **FR-NAV-01.** The navigator shows the whole document, upright and unmirrored, and over it the outline of the visible area. The outline is the exact four-sided area, also when the view is rotated or mirrored. Parts outside the document are cut off at the edge of the picture.
- **FR-NAV-02.** The picture is the existing cached preview. View changes make no new preview, encode nothing and read no pixels. After an edit it is made once, as today.
- **FR-NAV-03.** Selecting a point centres the view there. Dragging the outline moves the view with the pointer. Pressing outside the outline centres first and then drags. Points are limited to the document.
- **FR-NAV-04.** The navigator can be reached with the keyboard. Arrow keys move the view by a tenth of the visible area, with Shift by a half.
- **FR-NAV-05.** Below the picture are fit, actual size, rotate left, angle, rotate right, mirror horizontally, mirror vertically and reset.

### 5.5 Bounds changes (FR-BND)

- **FR-BND-01.** Resizing and cropping change the open document. Project, cloud link, title, DPI, background, tab and session stay.
- **FR-BND-02.** Both use the same operation. It takes bounds of whole numbers with sides from 1 to 4096 px that overlap the canvas. Everything else is refused before any work.
- **FR-BND-03.** All layers change, also hidden and locked ones. A lock protects a layer from painting, not from a change of the whole document. Id, name, order, visibility, lock, opacity, blend mode and the active layer stay.
- **FR-BND-04.** Kept pixels are copied one to one. No scaling, no smoothing, no blending with a background, no passage through an image format.
- **FR-BND-05.** New area is fully transparent on every layer. The document background shows there as anywhere else.
- **FR-BND-06.** It happens completely or not at all. After any refusal or failure that the app can notice, the document, its pixels, undo and redo steps, view, saved state, display and counted memory are as before.
- **FR-BND-16.** Everything that can fail for lack of memory happens before the first visible change: new layers, undo data and the complete new display. Going back needs no memory and no drawing, because the old layers and the old display still exist.
- **FR-BND-17.** Other parts of the app learn of the change only after it is complete. A failure in one of them is reported and does not undo the change.
- **FR-BND-18.** The page always holds exactly one display canvas, however often it was exchanged. Drawing, eyedropper, navigation, switching and reopening documents, visits to the library and a restart of the studio work on the present one. Exchanged canvases are released and nothing refers to them any more.
- **FR-BND-07.** Bounds equal to the canvas do nothing: no undo step, no unsaved mark, no redraw.
- **FR-BND-08.** It is refused while a stroke, an opening or an undo step runs, with the existing message.
- **FR-BND-09.** Afterwards the document is unsaved and is saved like after any edit. The stored file has the new size in the existing format.

Two cases are outside this promise, because no code of the page runs or notices in time: the browser ends the page, or it drops the content of canvases after a graphics failure. The stored project is not touched by either. Recovery belongs to F008.

**Resize dialog**

- **FR-BND-10.** The dialog has width, height, a ratio lock, nine anchor positions and the existing sizes. It starts with the size of the document, the centre anchor and the lock off.
- **FR-BND-11.** The anchor says where the existing artwork stays. With the centre anchor and an odd difference, the larger part is at the right or bottom, both when adding and when cutting. So adding and then cutting the same amount gives the earlier picture.
- **FR-BND-12.** With the lock on, changing one side sets the other from the ratio at the moment the lock was turned on, rounded to a whole pixel and at least 1. Rounding never adds up over several changes. A side over 4096 px is shown as an error and is not cut down. A size from the list sets both sides and becomes the new ratio.
- **FR-BND-13.** The dialog shows how old and new canvas lie on each other, and says in words how much each side gains or loses, which print size follows at the DPI of the document, and that artwork is never stretched.
- **FR-BND-14.** If pixels are cut, it says before confirming that they are removed, and that undo brings them back only while the step is kept.
- **FR-BND-15.** A refusal is shown in the dialog, which keeps its values (F006 FR-RAM-08).

### 5.6 Cropping (FR-CRP)

- **FR-CRP-01.** *Crop canvas* in the studio menu or `C` starts cropping, with a frame around the whole canvas. The area outside the frame is dimmed. The artwork is not changed.
- **FR-CRP-02.** The frame has handles at corners and sides and can be moved as a whole. Its edges are on whole pixels, inside the canvas, at least 1 px apart. It follows the canvas exactly at any view.
- **FR-CRP-03.** Left, top, width and height can also be typed, at every supported width of the window. With the focus on the frame, arrow keys move it by 1 px, with Shift by 10 px, along the axes of the document as seen on the screen (§6.4).
- **FR-CRP-09.** A press belongs to the nearest handle within reach, by the fixed rules of §6.4. A frame that is small on the screen keeps corner handles outside it and can still be moved.
- **FR-CRP-10.** With the ratio lock on, a corner keeps the opposite corner in place, and a side keeps the opposite side in place and grows the other direction evenly from its middle. A change stops where the canvas ends. The original ratio is noted as two whole numbers when the lock is turned on, and every later size is calculated from it, never from the rounded size before. The shown sides are whole pixels, so the side that follows may differ from the exact ratio by up to half a pixel, or by more only where a side would be under 1 px. This difference is unavoidable and never adds up.
- **FR-CRP-04.** *Crop* or Enter confirms, *Cancel* or Escape ends without a change. *Crop* is not available while the frame is the whole canvas.
- **FR-CRP-05.** Navigation works while cropping. Drawing, eyedropper, undo and redo do not.
- **FR-CRP-06.** Opening a dialog, showing another document, leaving the studio or replacing the document by a newer version cancels cropping.
- **FR-CRP-07.** While cropping, the studio says that pixels outside are removed, and until when undo brings them back.
- **FR-CRP-08.** After a refusal, the frame stays as it was.

### 5.7 DPI and background (FR-PRP)

- **FR-PRP-01.** *Canvas properties* in the studio menu changes the DPI and the background of the open document. It starts with the present values. *Apply* makes one change and one undo step, also when both differ.
- **FR-PRP-02.** Three things are shown apart: the size in pixels, which stays; the DPI; and the print size that follows from both and changes while the DPI is edited.
- **FR-PRP-03.** The DPI rules are those of a new canvas (F003 FR-DPI-01): the same list, or 1 to 2400 with up to 8 decimal places. A document that has another DPI, such as 5000, shows it and keeps it as long as it is not edited, and undo returns to it.
- **FR-PRP-04.** A DPI change alters nothing else: no pixel, no size, no layer, no picture on the screen or in the library.
- **FR-PRP-05.** The background is white, transparent or a chosen color, with the controls of a new canvas. It stays a property of the document under all layers. No layer is flattened, cleared, painted, read or encoded again.
- **FR-PRP-06.** The new background shows on the canvas, in the navigator, in the library picture of the next save, in the exported PNG, and in transparent area that resizing adds.
- **FR-PRP-07.** DPI and background are kept by saving, reopening, *Duplicate*, *Save as a copy* and `.inkproj` export. The PNG export writes the DPI into the file and draws the background.
- **FR-PRP-08.** Values equal to the present ones do nothing: no undo step, no unsaved mark, no save, no redraw. Letter case of a color is no difference.
- **FR-PRP-09.** A change is refused while a stroke, an opening or an undo step runs, as in FR-BND-08.

What each change causes:

| | Unsaved, autosave | Canvas | Navigator picture | Layer pictures and PNGs | Library picture |
|---|---|---|---|---|---|
| DPI | Yes | Not redrawn | Kept | Kept | Same picture with the next save |
| Background | Yes | Redrawn once from the layers | Made once | Kept | New with the next save |
| Resize, crop | Yes | New display, drawn once | Made once | Made or encoded once each | New with the next save |

PNG stores the density as whole pixels per meter. So 300 DPI is written as 11,811, which is 299.9994 DPI, and no value is off by more than 0.013 DPI. The project file keeps the exact value. PNG and `.inkproj` are the only export formats; others come with F018. The review of the code found nothing to correct in either.

### 5.8 Undo and redo (FR-HIS)

- **FR-HIS-01.** Strokes, bounds changes and property changes are steps in one order of time. Undo and redo always take the latest step, whatever its kind.
- **FR-HIS-02.** A document keeps at most 12 steps of all kinds together. The thirteenth removes the oldest. This is today's limit, which until now counted only strokes.
- **FR-HIS-03.** A new step removes all redo steps, as today.
- **FR-HIS-04.** Undo of a bounds change restores size, kept pixels and cut pixels exactly. Redo repeats it exactly, any number of times.
- **FR-HIS-05.** A bounds step keeps the bounds that reverse it, and the cut pixels by layer id, as far as they lie in the painted area. Nothing is kept for sides that only grew, or for area that was never painted.
- **FR-HIS-11.** A property step keeps only the earlier and the later values of what changed. It holds no pixels and counts 0 bytes of canvas memory.
- **FR-HIS-06.** Undo and redo of a bounds change also cut. Pixels cut by them are kept for the opposite step. So nothing is lost if a layer was duplicated in between.
- **FR-HIS-07.** Layer operations keep today's rules until F014. They are no steps, and undo does not reverse them:

| Between two steps | Steps | What undo and redo then do |
|---|---|---|
| Layer added | Stay | The layer takes part in bounds changes; area it never had becomes transparent |
| Layer duplicated | Stay | The same. The copy keeps what it holds, and later steps of the original do not touch it |
| Layers reordered | Stay | Work by layer id; the new order stays |
| Name, visibility, lock, opacity or blend mode changed | Stay | The present values stay, and a lock does not hold up undo |
| Layer deleted or merged | **All removed**, of every kind | Nothing to undo; the size, DPI and background stay as they are |
| Title or cloud link changed | Stay | Not touched by undo |

- **FR-HIS-08.** A removed step releases its pixels at once: by the limit, by a new step, by deleting or merging a layer, by closing.
- **FR-HIS-09.** Steps are never removed to make room in memory. This keeps F006 FR-HIS-03.
- **FR-HIS-10.** The history panel names each step: "Stroke on Layer 1", "Resize to 1600 × 1200", "Crop to 800 × 600", "DPI to 300", "Background changed", "DPI and background changed".
- **FR-HIS-12.** A refused undo or redo changes nothing: neither the document nor the order of steps. Earlier steps wait behind it, because steps are never skipped.

### 5.9 Memory (FR-MEM)

- **FR-MEM-01.** Cut pixels that undo keeps count against the shared budget, for as long as they are kept.
- **FR-MEM-02.** A bounds change, its undo and its redo are checked before anything is allocated, with the formula of §8.2. It counts everything in use by all open documents, all new layers, the pixels that will really be kept, and the new display beside the old one.
- **FR-MEM-03.** What does not fit is refused. The message says how much is needed and whether closing documents helps. Nothing is ever cut without its undo step, and no such choice is offered.
- **FR-MEM-04.** A refused undo or redo keeps the document, its step and all cut pixels, and older steps wait behind it. The buttons stay available, so that every attempt explains itself. The message names the step, what it needs and what is free, says that nothing was changed, and then one of these:
  - Closing other documents would make enough room: it says so, and leads to the open documents as today.
  - Closing other documents would **not** be enough, or none is open: it says exactly that, and that drawing, saving and exporting still work.

  It never advises removing layers, because that would remove the steps.
- **FR-MEM-05.** Success, refusal and failure release every temporary buffer before the operation returns.
- **FR-MEM-06.** The engine knows the painted area of each layer without reading pixels. It starts empty for a new layer and as the whole canvas for a loaded layer that has a picture. Strokes extend it. Undo of a stroke or a bounds change returns it to its earlier value. **If an operation cannot say for certain which pixels it changed, the whole layer counts as painted.** The area may be too large, never too small.
- **FR-MEM-08.** What the app releases and what the browser gives back to the system are two things. The app releases every raster it no longer needs at once, and its counted bytes are exact after each operation. A browser may keep freed memory for reuse. That is accepted, as long as the memory of its processes stops growing over repeated operations (NFR-07).
- **FR-MEM-07.** A bounds change is accepted only if its own undo also fits under the same conditions, meaning that nothing else was opened, added or drawn since (§8.3). Both directions are calculated from the painted areas of that moment, never from an earlier result, so an area that had to be widened meanwhile counts in full at the next check.

### 5.10 Interface (FR-UX)

- **FR-UX-01.** Layout, fonts, colors, icons and components stay. The tool rail gets no new entry.
- **FR-UX-02.** While the view is rotated or mirrored, the status bar says so, and selecting it resets the view. It appears in free space and moves no other control.
- **FR-UX-03.** Everything works from 360 to 1920 px, in both themes, with controls of at least 44 px on small screens. View changes are not animated.
- **FR-UX-04.** Every control has a name, a visible focus and a keyboard way. Changes of angle, mirroring and crop size are available as text.

## 6. Interaction rules

### 6.1 Where things are

| Action | Menu | Status bar | Navigator | Key |
|---|---|---|---|---|
| Zoom in, out | – | yes | – | `+`, `−` |
| Fit | – | yes | yes | `0` |
| Actual size | – | the percentage | yes | `1` |
| Rotate | – | – | yes | `R`, `Shift+R` |
| Mirror | – | – | yes | `M`, `Shift+M` |
| Reset view | – | only while rotated or mirrored | yes | – |
| Resize canvas | yes | – | – | – |
| Crop canvas | yes | – | – | `C` |
| DPI, background | *Canvas properties* | – | – | – |

### 6.2 Keys

| Key | Effect | New |
|---|---|---|
| `B E P I H Z F 0 + − [ ]`, undo, redo, export | As today | no |
| `1` | Actual size | yes |
| `R`, `Shift+R` | Turn right, left by 15° | yes |
| `M`, `Shift+M` | Mirror horizontally, vertically | yes |
| `C` | Crop | yes |
| Space, held | Pan with the pointer | yes |
| Enter, while cropping | Crop, unless a button has the focus | yes |
| Arrow keys, with Shift | Pan by a tenth, a half of the visible area | yes |
| Escape | The first that applies: cancel cropping, close the inspector on small screens, leave canvas mode | extended |

- Combinations with Ctrl, Cmd or Alt never trigger the new keys.
- **Which control has the focus decides**, not how it got the focus:

| Focus on | Space | Arrow keys | Single letters and digits |
|---|---|---|---|
| Viewport, or nothing | Pans while held | Pan | Shortcuts |
| Button, tab, checkbox, radio button | Native | Native, or those of the control | Shortcuts, as today |
| Slider, navigator, crop frame, inspector edge | Native or nothing | Those of the control | Shortcuts, as today |
| Text or number field, color field, dropdown, list | Native | Native | Native |

- **Space held on a button while pressing on the canvas** pans. The press moves the focus to the viewport, and the browser then no longer presses the button when Space is released (verified in all three browsers). So nothing has to be prevented on the button.
- Space is prevented from scrolling only where it pans.

### 6.3 Conflicts

| Situation | Result |
|---|---|
| Wheel during a stroke | Zooms at the pointer; the stroke goes on under it (as today) |
| Space or middle button pressed during a stroke | Ignored until the stroke has ended |
| Second finger during a touch stroke | The stroke ends and is kept, then two-finger navigation starts (as today) |
| Third finger | Ignored; the first two go on (new) |
| Finger lifted after two fingers | The other one does nothing until it is lifted (new; today it can move the canvas with the hand tool) |
| Pen or mouse is drawing and a finger touches | Finger ignored (as today) |
| *Ignore touch drawing* is on, one finger, drawing tool or eyedropper | Nothing (as today) |
| *Ignore touch drawing* is on, one finger, hand or Zoom tool | Pans or zooms (as today) |
| *Ignore touch drawing* is on, two fingers | Navigate (new) |
| Stylus touches while fingers rest or navigate | The gesture ends, the stylus draws, and the fingers do nothing until lifted |
| Rotate, mirror or fit during a stroke | Not possible: keys are off, and the buttons are off too |
| Pan pointer over a crop handle with Space or middle button | Pans |
| One finger or primary button on frame or handle | Changes the frame |
| Primary button outside the frame while cropping | Nothing |
| Two fingers while cropping | Navigate; a running change of the frame ends and is kept |
| Viewport changes its size or place during a gesture | The gesture ends; a stroke is kept (as today) |
| Window loses focus | Pan, pinch, frame change and Space end (as today for strokes) |

### 6.4 Crop handles

Sizes are on the screen, so they do not depend on zoom.

- **Reach:** 22 px around the middle of a handle for touch, 12 px for mouse and pen. The visible part is 10 px.
- **Which handles:** always the four corners. A side has its middle handle only while that side is at least 132 px long, so handles never overlap.
- **Small frames:** if a side is shorter than 88 px, the corner handles move 22 px outward along both sides.
- **What a press means:** the nearest handle within reach. At equal distance, corners come before sides, then the order bottom right, bottom left, top left, top right, bottom, right, top, left of the document. If the frame is small, its middle counts as one more target, for moving. Otherwise a press inside the frame moves it, and a press outside does nothing.
- **Arrow keys** move along the document axis that is closest to the direction on the screen. At exactly 45° the horizontal axis of the document wins.

## 7. Non-functional requirements

- **NFR-01 Work of navigation.** During any number of view changes: 0 composited pixels, 0 previews made, 0 encodes, 0 pixel reads, 0 writes, 0 undo steps. During pointer moves of one gesture: 0 layout reads by the app.
- **NFR-02 Accuracy.** Mapping a point to the screen and back differs by less than 0.000001 document pixels for every size, zoom, angle and mirroring that is allowed. In a browser, a mapped point is within 0.05 px of where the browser itself places an element at that point of the document. A dot drawn right after a view change covers the document pixel under the pointer.
- **NFR-03 Pixels.** Kept and restored pixels differ in 0 bytes from what the browser held right before the operation, both read with `getImageData`, after 1, 12 and 50 rounds of undo and redo. This holds for opaque, translucent and transparent pixels in all three browsers. It covers bounds and property steps, whatever produced the pixels. It does not cover undo of strokes, saving and opening, which pass through PNG and are not exact for translucent pixels in WebKit (F006 design §2) until F014. A test that mixes both compares each step with what the browser held before that step, so this known limit can neither hide nor cause a failure here.
- **NFR-04 Frame pacing, relative.** Panning (V1) and wheel zoom (V2) exist today, so they are compared with the build before F007: median and p95 of the frame interval grow by at most *N*. *N* is the larger of 10 % and twice the coefficient of variation of the reference over five runs, as in F002. Frames over 33.4 ms, out of 300, are at most the reference plus the larger of 3 frames and *N* times the reference. So a reference of 0 allows 3 frames (1 %).
- **NFR-12 Frame pacing, new functions.** Panning a turned and mirrored view (V3), dragging in the navigator (V4) and a two-finger gesture (V5) have no earlier version. Their p95 is at most 33.4 ms, two frames of a 60 Hz screen, on W1, W2 and WA. The comparison with V1 of the same build is reported, not required.
- **NFR-05 Drawing.** Composited pixels and encodes for a stroke are those of F002: 282,569 pixels and 3 encodes for W1, 1,381,472 and 3 for W2.
- **NFR-06 Time of bounds changes.** Two rules, each only for workloads where both sides succeed:
  - From pressing the button to the first frame with the new size, a resize is not slower than *Resize copy* in the build before F007, by the rule of NFR-04, for the same document, target size and top left anchor.
  - Undo and redo of a bounds change take at most twice the time of the change itself on the same document. They move the same kept pixels and also put the cut ones back.
  - **Approved exception (2026-12-31).** In Firefox, making a large canvas smaller may take longer than the first rule allows. Measured with the final build: W2 +20 %, WA +36 %, WM +13 %. In return the change is atomic and can be undone. The rule itself is unchanged, and no other browser or change is excepted.
- **NFR-13 Work of property changes.** A DPI change: 0 rasters, 0 composited pixels, 0 previews, 0 encodes. A background change: 0 layer rasters, one redraw of the canvas, one navigator picture, 0 layer encodes. The following save encodes no layer.
- **NFR-07 Memory.** Counted bytes at the highest point and after an operation equal the formulas of §8.2. After closing the document they are as before it was opened. Over 50 rounds of the same change and undo, the counted bytes return to the same value each time, and the memory of the browser processes is bounded: the median of the last 10 rounds is above that of rounds 11 to 20 by at most 10 % or the calculated highest point of one operation, whichever is more. If it is above, 200 rounds decide: memory that levels off passes, memory that keeps growing fails.
- **NFR-08 Browsers.** Chromium, Firefox and WebKit as run by Playwright. Both brushes. Real Safari and real tablets are not covered.
- **NFR-09 Regression.** Existing suites pass. Tests change only as listed in §11.2.
- **NFR-10 Structure.** The rules in `CLAUDE.md` hold. The engine imports nothing from Vue, `features/`, `session/` or `services/`. No new dependency.
- **NFR-11 Feasible tests.** At most two Playwright workers. Limits are tested with small injected budgets. No test tries to exhaust memory. A workload that the machine cannot run safely is recorded as skipped, never as passed, and the gap needs your approval at C6.

Where these numbers come from:

| Number | Source |
|---|---|
| NFR-01, NFR-03, NFR-07, NFR-13 | Counts and equality. They follow from the approved requirements and need no baseline |
| NFR-02, first value | 64-bit numbers have about 16 digits. With coordinates up to 25,000 the error is around 10⁻¹¹. A script with 20,000 random views confirmed this for the formulas of design §3 (verified). The limit leaves room and is far below anything visible |
| NFR-02, second value | Measured on 2026-12-30 with 400 random views: Chromium and WebKit are off by up to 0.0006 px, Firefox by up to 0.0123 px, probably because it rounds layout positions (assumption). The first draft allowed 0.01 px, which Firefox could not meet. 0.05 px leaves room and is still far from visible |
| NFR-04, NFR-06 first rule | Relative to a baseline measured in T01 with the current build, with the rule F002 used |
| NFR-04, 3 frames | A single pause of the garbage collector must not decide. F002 saw 0 slow frames on W1 and 4 on W2 |
| NFR-06 second rule, NFR-12 | Acceptance targets, not derived from a baseline. In the probe, restoring one layer took 0.8 to 1.4 times as long as cutting it (design §2.1) |
| NFR-05 | Measured in F002 (verification log, T15) |

Three kinds of numbers are kept apart in every report: **correctness** (NFR-01, 02, 03, 05, 07, 13: exact, no tolerance for noise), **relative or target** (NFR-04, 06, 12: five runs, median) and **information** (all other times, level of the browser's process memory, WL and WX workloads that ran). Information never passes or fails anything.

## 8. Memory

### 8.1 Four different figures

| Figure | What it is | Used for |
|---|---|---|
| **Calculated** raster memory | Width × height × 4 bytes, from sizes only | The check before an operation, and all tables here |
| **Counted** application memory | The sum of rasters that exist: layers, cut pixels, displays, temporary ones | Tests compare it with the calculated figure |
| **Temporary** memory | The part of it that exists only during an operation | The highest point |
| **Measured** process memory | What the operating system reports for the browser. It includes overhead, and freed memory that the browser keeps for reuse | Its level is information. Only lasting growth over repeated operations fails (NFR-07) |

Not in the budget, as today: PNG texts of layers and strokes, archives while saving, and the browser's own overhead. They have their own figures (`usage()`), and nothing here claims to limit them.

### 8.2 Formula

For a document of *n* layers, in bytes:

- *a*, *a′*: one layer of the current and of the new canvas.
- *K*: one layer of the kept area.
- *C*: cut pixels that will be kept: for each layer, the painted area outside the kept area. At most *n*(*a* − *K*).
- *L*, *H*, *D*: in use now by **all** open documents: layers; cut pixels in all undo and redo steps; the display. *D* is that of the largest open document, as today (F006 FR-RAM-03).

| | Calculated bytes |
|---|---|
| Highest point | *L* + *H* + *D* + *na′* + *C* + *a′* |
| Afterwards | *L* − *na* + *na′* + *H* − (steps released) + *C* + *D′* |

The last *a′* is the new display, which exists beside the old one until the change is complete (FR-BND-16). The first draft left it out. Redo steps and the thirteenth step are released only after success, so they count at the highest point. Strips are copied directly, so there is no further temporary buffer. The picture for the navigator, at most 1 MiB, is made after the operation.

Undo and redo use the same formula with their own bounds. In them, *H* contains the cut pixels that are being put back, and *C* is what this direction cuts.

### 8.3 Is undo always possible?

**No, and the first draft was wrong to say so.** With one document open, the change needs (*n* + 1)(*a* + *a′*) + *C* and its undo needs (*n* + 1)(*a* + *a′*) + *C* + *C*₂, where *C*₂ is what undo itself has to keep. So undo needs more whenever it cuts painted pixels.

Your example, eight layers from 2048 × 2048 to 4096 × 4096, with a budget of 1024 MiB:

| | Change | Undo |
|---|---|---|
| Added area always kept for redo | 720 MiB | **1104 MiB, refused** |
| Only painted area kept (FR-HIS-05) | 720 MiB | 720 MiB |

With painted areas, *C*₂ is 0 under unchanged conditions. Steps are undone in order, so every stroke in the added area is undone first, and then its layer has its earlier painted area again. No layer is ever searched for pixels.

One difference remains: if a larger document is open, *D* is the same in both directions, and undo of a crop needs *a* − *a′* more, because its new display is the larger one. So the check before a change calculates both directions and uses the higher value (FR-MEM-07).

*C*₂ above 0 is still possible in two ways:

- A layer is **duplicated** after painting in the added area. The copy keeps those pixels, because duplicating is no step.
- The painted area of a layer had to be widened to the **whole canvas**, because an operation could not say what it changed (FR-MEM-06). No operation of F007 does this normally; it is the safe way for failures and for later features. If it happens **after** growing, the next check counts the added area too: undo in the example above then needs up to 1104 MiB, not 720. If it happens **before** growing, nothing changes, because the added area is new and therefore certainly empty. Before a crop, every cut pixel is counted and kept.

Undo of the resize must then keep this area, and may be refused. The undo can also be refused because another document was opened or a layer was added since. In all cases the step stays, and the message says whether closing documents helps (FR-MEM-04). This limitation is accepted until F014 (Q5). The way on is to continue working, or to give up undo deliberately by deleting the copy, which removes all steps as today.

### 8.4 What fits

**Calculated and conditional**, not a promise: budget 1024 MiB, one open document, no cut pixels from earlier steps, every layer fully painted. Browsers that report 2 GiB of memory get a budget of 512 MiB, and the browser itself can refuse earlier.

| Change | One layer before → after | Possible with up to | First draft |
|---|---|---|---|
| Crop 1280 × 800, any size | 3.9 MiB → less | 40 layers (general limit) | 40 |
| Crop 2560 × 1440, any size | 14.1 MiB → less | 35 layers | – |
| Crop A4 300 DPI (2480 × 3508), any size | 33.2 MiB → less | 14 layers | 14 |
| Crop 4096 × 4096, any size | 64 MiB → less | 7 layers | 7 |
| Grow 1280 × 800 → 4096 × 4096 | 3.9 → 64 MiB | 14 layers | – |
| Grow 2048 × 2048 → 4096 × 4096 | 16 → 64 MiB | 11 layers | – |
| Grow A4 → 2896 × 4096 | 33.2 → 45.3 MiB | 12 layers | – |
| Grow A4 → 4096 × 4096 | 33.2 → 64 MiB | 9 layers | – |
| Mixed, 4096 × 2048 → 2048 × 4096, centred | 32 → 32 MiB | 12 layers | – |
| Mixed, A4 upright → lying, centred | 33.2 → 33.2 MiB | 12 layers | – |

Undo of each row has the same limit under unchanged conditions. "Any size" is the worst case, a crop of almost nothing: the highest point falls with the size of the new canvas, from (2*n* + 2)*a* towards (2*n* + 1)*a*.

Steps add up: each crop keeps its cut pixels, up to 12 steps, and they count as *H* in the next check. An older step is never removed to make room.

A 4096 × 4096 document with 8 or more fully painted layers can therefore not be resized or cropped. F029 can remove this limit.

## 9. Errors and edge cases

| Case | Result |
|---|---|
| Not enough budget | Refused before allocation; dialog or frame keeps its values |
| Browser gives no canvas memory although the budget allows it | Existing message (F002); nothing changes |
| Document that was opened over the budget after a question (F006 FR-RAM-06) | Bounds changes are refused, also cropping. DPI, background, drawing, saving and export work |
| New display gets no memory | Refused like any other allocation; the old display was never touched |
| Another part of the app fails when it is told of the change | The change stays complete; the failure is reported |
| Undo needs more than the change did | §8.3; refused, the step stays |
| New steps after a refused undo | They are added as usual. The refused step stays in its place and leaves only as the oldest of more than 12 steps, or with deleting, merging or closing |
| Brush fails in the middle of a write | The layer counts as painted everywhere until undo has put its earlier pixels back; if that fails, it stays so |
| Graphics failure drops canvas content, or the browser ends the page | Not recoverable here (FR-BND-06); the stored project is as it was |
| Document with a DPI outside 1 to 2400 | Shown and kept; only an edited value must be in the range |
| DPI empty, 0, over 2400 or with 9 decimals | Error at the field, *Apply* is off |
| Background changed while the canvas is partly outside the viewport or turned | Works the same; the redraw does not depend on the view |
| Bounds change leaves the whole canvas outside the viewport | It is centred (FR-VIEW-11) |
| Size empty, fractional, 0, negative, over 4096 | Error at the field; *Resize canvas* is off |
| 1 × 1 px canvas; 4096 × 1 px canvas | Everything works; handles stay usable because they have a fixed size on the screen |
| Frame smaller than its handles on the screen | Handles lie outside the frame, so it can still be moved |
| Viewport hidden or without size | No mapping: input is ignored and fit waits, as today |
| Only transparent pixels are cut | Works the same; pixels in the painted area are kept, others are not |
| All layers empty | Works; nothing is kept beside the bounds |
| Document is possibly damaged (F002 integrity) | Allowed; the warning and the pause of autosave stay |
| Autosave is due during the operation | Cannot interleave: the operation is one step without waiting (design §5.3) |
| Project was changed or deleted in another tab | Bounds changes are local edits; the known marks and questions stay (F006) |
| Page reloads after a crop was saved | The cut pixels are gone. The texts of FR-BND-14 and FR-CRP-07 say so |

## 10. Rules for later features

Only rules. F007 adds no code for them.

- **F015, masks:** a mask that has the size of the canvas goes through the same bounds change as the pixels of its layer, and its cut part into the same undo step. New area of a mask must have the value that shows the layer, which may not be transparent black.
- **F016, selections:** a selection is moved and cut with the bounds, and is restored by undo. Its outline is an overlay and uses FR-MAP-01.
- **F029, WebGL or tiles:** the view must stay the only source, with the mathematics of design §3. A viewport-sized renderer takes the same matrix as input. The pixel comparisons of F007 become its parity tests. Removing the need for a second set of layers would lift the limit of §8.
- **F009, twist:** two fingers already give a midpoint and a distance; the angle can be added to the same calculation.
- **F014:** steps are already of several kinds. Its rules for layer operations and memory replace FR-HIS-02, FR-HIS-07 to 09. It must solve the refused undo of §8.3, which F007 accepts: once duplicating is a step, the copy is gone before the resize is undone.

## 11. Compatibility

Files, database, other tabs and earlier builds are not affected: a changed document is an ordinary document of another size.

### 11.1 Earlier rules that change

| Rule | Until now | With F007 |
|---|---|---|
| F006 FR-DOC-05 | A resized copy becomes a new open document | There is no resized copy. The other cases stay |
| F006 FR-RAM-04, spec §10 "Resized copy" | A copy is refused if it does not fit beside the original | A bounds change is refused if it does not fit. Same moment, same message |
| F006 FR-RAM-01 | Budget covers layers, display, temporary rasters | Also cut pixels kept for undo |
| F006 FR-HIS-01 | 12 strokes | 12 steps of all kinds |
| F003 FR-DPI-05 | The range of 1 to 2400 DPI applies to creation only | It also applies when the DPI of a document is edited. Opening is still not limited |
| F003 spec §3, "changing DPI or background of an existing document" | Assigned to F007 | Done here |
| *Ignore touch drawing* (no earlier requirement, only code) | Blocks all touches with drawing tools | Blocks single-finger drawing only |
| F002, one display canvas for the life of the engine | Vue makes the element, and the engine resizes it in place | The renderer makes and owns it inside a container of the page. Still resized in place when documents are switched; a bounds change puts a prepared canvas in its place |
| F006 AC-58, AC-66 | Checked with a copy | Checked in place. *No storage state holds up resizing* (FR-SWI-07, AC-18) stays |
| F002 FR-MEM-03 | For resizing: checked before layers are serialized | Checked before anything is allocated. Nothing is serialized |
| F002 FR-CRD and design §10 | Mapping through the bounding box | Mapping through the view, as announced there |
| F002, layers of another size than their canvas | Accepted when opening a resized copy | No longer needed, removed. Opening files does not change |
| F002 spec §2 | Undo holds strokes only | Also bounds changes |

### 11.2 Tests that change

| Test | Change |
|---|---|
| `tests/engine.spec.ts` "resize beyond the budget is refused before any change" | New button text; the rest stays |
| `tests/engine.spec.ts` "zooming during a stroke keeps samples under the pointer" | Comment about growing around the centre; assertions stay |
| `tests/workspace.spec.ts` "the values of a refused resize stay in the form" | New button text |
| `tests/workspace.spec.ts` "a … save does not hold up a resized copy" (3) | Resizes in place: size changes, number of tabs stays |
| `tests/test-support/open-documents.ts` `viewOf` | Reads the transform only |
| `tests/visual.spec.ts` baselines, Windows and Linux | Navigator, status bar, menu, history; new images for resize and crop. Exact list in T16 |
| `editor/__tests__/geometry.test.ts` | Tests of `clientToDocument` move to the new mapping |
| `editor/engine/__tests__/drawing-engine.opening.test.ts` | The part "but not in a resized copy" goes away |
| `editor/engine/__tests__/drawing-engine.memory.test.ts`, `raster/__tests__/raster-factory.test.ts` | Request kind `resize` becomes `bounds` |
| `tests/canvas.spec.ts` | None expected: the resolution and background fields move to `shared/` with unchanged behaviour |
| `tests/keyboard-focus.spec.ts` | None expected, although the viewport joins the Tab order. Checked in T05 |
| `editor/rendering/__tests__/renderer.test.ts` | New tests for the prepared display; the old ones stay |
| `editor/engine/__tests__/drawing-engine.strokes.test.ts`, `…undo.test.ts`, `editor/test-support/engine-test-kit.ts` | The mapping is passed in; steps have a kind; the engine gets a container instead of a canvas |

A test outside this list that needs a change is reported before it is changed. The tests that turned out to need one, and why, are in `verification-log.md` under *Changed tests that the specification does not list*.

## 12. Acceptance criteria

Browser criteria apply to Chromium, Firefox and WebKit unless stated.

| ID | Criterion | Requirements |
|---|---|---|
| AC-01 | For a seeded set of sizes (1 × 1 to 4096 × 4096, odd and even), viewports, zooms (3 to 600 %), angles and mirrorings, mapping to the screen and back differs by less than 10⁻⁶ px | FR-MAP-01, NFR-02 |
| AC-02 | In a browser, four corners and the centre of a rotated, mirrored, zoomed and moved canvas are within 0.05 px of where the browser places empty marker elements inside the canvas sheet, at pixel ratio 1, 1.5 and 2. A colored document pixel is found in a screenshot at the mapped place. Neither check uses the matrix functions of the app | FR-MAP-01, FR-MAP-05, FR-MAP-06, NFR-02 |
| AC-03 | A dot drawn directly after each kind of view change, and after all together, covers the document pixel under the pointer; with both brushes | FR-MAP-03, NFR-02 |
| AC-04 | The eyedropper returns the color under the pointer in a rotated and mirrored view | FR-MAP-01 |
| AC-05 | Matrices are calculated once for each change and not for pointer moves; pointer moves of a gesture read no layout | FR-MAP-02, FR-MAP-04, NFR-01 |
| AC-06 | Zooming with the wheel at any point keeps that document point under the pointer within 0.05 px, also over 200 small steps in and out, and at both limits | FR-VIEW-02, FR-VIEW-03, FR-INP-01 |
| AC-07 | A slow pinch of 1 px steps ends at the same zoom and position as a fast one between the same points, within 0.05 px and 0.01 %. The point under the midpoint stays there, also at the limits. Turning the fingers changes nothing. Gestures that start below 5 % are covered by AC-62 | FR-INP-04 |
| AC-08 | Wheel steps reported in pixels, lines and pages, and Ctrl + wheel, zoom by the documented amounts, and the page does not zoom | FR-INP-01 |
| AC-09 | Fit shows the whole canvas at 0°, 45° and 90°, for tiny, wide and 4096 px canvases, never above 100 %, and below 5 % when needed. From a fit of 3 %, wheel, key, button and pinch zoom in without a jump, and out not at all | FR-VIEW-04 |
| AC-10 | Actual size gives 100 % around the centre of the viewport; reset gives an upright, unmirrored, fitted view | FR-VIEW-05, FR-VIEW-08 |
| AC-11 | The rotate buttons turn the picture in the shown direction in all four mirror states; 24 turns of 15° give the earlier view; typed angles outside the range are brought into it | FR-VIEW-06 |
| AC-12 | Mirroring at 30° flips the screen picture exactly around the centre of the viewport; twice gives the earlier view | FR-VIEW-07 |
| AC-13 | Two documents keep their own views through switches, the library and *Save as a copy* | FR-VIEW-01, FR-VIEW-09 |
| AC-14 | After 200 mixed view changes: no composited pixel, preview, encode, pixel read, write or undo step; status stays "Saved locally"; stored file and exported PNG are byte for byte those from before | FR-VIEW-10, NFR-01 |
| AC-15 | Resizing the window and moving the inspector to the other side keep the centre point and an exact mapping | FR-VIEW-12, FR-MAP-04 |
| AC-16 | Hand tool, middle button and Space pan by exactly the pointer's movement in every view; Space released during a pan does not end it; no browser scrolling starts | FR-INP-03 |
| AC-17 | Every key of §6.2 works, does nothing in fields, dialogs and strokes, and the earlier keys keep their effect. Space and arrows follow the table of §6.2 | FR-INP-05 |
| AC-18 | Every row of §6.3 has a passing test | FR-INP-06 |
| AC-19 | The Zoom tool zooms at the selected point, in and out | FR-INP-02 |
| AC-20 | The corners of the navigator outline are those of the viewport, mapped to the document, in all views; the outline follows a view change in the same painted frame as the canvas | FR-NAV-01 |
| AC-21 | Selecting and dragging in the navigator centre and move the view exactly, also when rotated and mirrored, and stop at the edge of the document | FR-NAV-03 |
| AC-22 | View changes make no preview. One stroke makes exactly one navigator picture and as many encodes as today | FR-NAV-02, NFR-05 |
| AC-23 | The navigator and its controls work with the keyboard and pass axe | FR-NAV-04, FR-NAV-05, FR-UX-04 |
| AC-24 | Resizing and cropping keep project id, title, DPI, background, tab, cloud link and all layer properties, including hidden and locked layers and the active layer | FR-BND-01, FR-BND-03 |
| AC-25 | For all nine anchors and even and odd differences, growing, shrinking and mixed, every layer equals the expected picture byte for byte | FR-BND-04, FR-BND-05, FR-BND-11 |
| AC-26 | Growing and shrinking back by the same amount with the same anchor gives the earlier picture | FR-BND-11 |
| AC-27 | A failure at every single allocation, copy and drawing of the preparation, for change, undo and redo, leaves document, pixels, steps, view, saved state, display element and counted bytes unchanged | FR-BND-06, FR-BND-16, FR-MEM-05 |
| AC-28 | Unchanged bounds do nothing at all | FR-BND-07 |
| AC-29 | Bounds that are fractional, too large, empty or outside, and calls during a stroke, opening or undo, are refused without work | FR-BND-02, FR-BND-08 |
| AC-30 | After saving, closing and opening again, size and layers equal the changed document in Chromium and Firefox byte for byte, and in WebKit within the known limit of its PNG path. The exported PNG has the new size | FR-BND-09 |
| AC-31 | The dialog's fields, lock, sizes, anchors, texts and errors behave as specified, and a refusal keeps all values | FR-BND-10, FR-BND-12 to 15 |
| AC-32 | Cropping with each handle, by moving, typing and arrow keys gives exactly the chosen pixels, at rotated and mirrored views; edges stay whole and inside. Left, top, width and height can be typed at 360 px | FR-CRP-01 to 03 |
| AC-33 | Confirming, cancelling, the unavailable *Crop*, and every reason of FR-CRP-06 behave as specified; cancelling changes nothing | FR-CRP-04, FR-CRP-06 |
| AC-34 | While cropping, all kinds of navigation work, and drawing, eyedropper, undo and redo do not | FR-CRP-05 |
| AC-35 | Dialog and crop bar say what is removed and when undo ends; a refused crop keeps its frame | FR-BND-14, FR-CRP-07, FR-CRP-08 |
| AC-36 | A sequence of stroke, crop, DPI, stroke, background, resize, stroke is undone and redone completely in order, with the right size, DPI, background and picture at each step | FR-HIS-01, FR-HIS-04 |
| AC-37 | A seeded random sequence of strokes, bounds and property changes, undo, redo and all layer operations always equals a reference model that follows FR-HIS-07: layer operations are not undone, and deleting or merging empties the history | FR-HIS-01 to 07 |
| AC-38 | After 1, 12 and 50 rounds of undo and redo of a crop, no byte differs, for opaque, translucent and transparent pixels | FR-HIS-04, NFR-03 |
| AC-39 | A layer duplicated between undo and redo, or after growing, loses no pixel through later undo and redo | FR-HIS-06, FR-HIS-07 |
| AC-40 | The thirteenth step, a new step after undo, deleting, merging and closing release cut pixels at once; growing keeps none | FR-HIS-02, FR-HIS-03, FR-HIS-05, FR-HIS-08 |
| AC-41 | Highest and final counted bytes equal §8.2 for crop, growth and mixed changes and their undo and redo, with other documents open and with existing steps | FR-MEM-01, FR-MEM-02, NFR-07 |
| AC-42 | With a small budget, crop, resize, undo and redo are refused before any allocation, no step is lost or removed, and the same action works after closing a document | FR-MEM-02 to 04, FR-HIS-09 |
| AC-43 | The history panel names all kinds of steps | FR-HIS-10 |
| AC-44 | After crop, resize, undo and redo with the canvas still partly visible, a kept pixel is at the same place on the screen within 0.05 px, also when rotated and mirrored | FR-VIEW-11 |
| AC-45 | The status bar shows a rotated or mirrored view, resets it, and no other control moves | FR-UX-02 |
| AC-46 | New controls, dialog and crop bar fit from 360 to 1920 px in both themes, are at least 44 px on small screens, and pass axe | FR-UX-01, FR-UX-03, FR-UX-04 |
| AC-47 | Frame pacing meets NFR-04 and NFR-12 on W1, W2 and WA. Larger workloads ran and are reported, or their gap is approved | NFR-04, NFR-12 |
| AC-48 | Times of bounds changes, undo and redo meet NFR-06 | NFR-06 |
| AC-49 | All existing suites pass, with changes only as in §11.2 | NFR-08 to NFR-11 |
| AC-50 | After a DPI change, all layer pixels, sizes and layer properties are the same byte for byte; print size and DPI texts follow; every rule of FR-PRP-03 is checked at its limits | FR-PRP-02 to 04 |
| AC-51 | DPI and background survive saving, closing, opening, *Duplicate*, *Save as a copy*, and `.inkproj` export and import. The `pHYs` chunk of the exported PNG holds the changed DPI, for 72, 72.05, 300 and 2400 | FR-PRP-07 |
| AC-52 | After changes between white, transparent and colors, every layer is the same byte for byte; canvas, navigator, library picture after a save, exported PNG and area added by a later resize show the new background | FR-PRP-05, FR-PRP-06 |
| AC-53 | Counters equal NFR-13 for DPI, for background and for their undo and redo. Unchanged values cause nothing, also with another letter case. A change during a stroke, opening or undo is refused | FR-PRP-04, FR-PRP-08, FR-PRP-09, NFR-13 |
| AC-54 | Undo and redo return DPI and background exactly, from 5000 DPI too, count 0 raster bytes, and keep title, id, cloud link and layers | FR-HIS-11, FR-PRP-03 |
| AC-55 | *Canvas properties* starts with the present values, makes one step for one *Apply*, shows errors at the field, works by keyboard, fits from 360 px and passes axe | FR-PRP-01, FR-PRP-02 |
| AC-56 | An operation without a known region marks the whole layer. Outside the painted area every pixel of every layer is fully transparent, after seeded sequences of all operations, and after real strokes with both brushes, all sizes of tip and hardness | FR-MEM-06 |
| AC-57 | With a budget scaled to the example of §8.3, growing eight layers and undoing it both succeed. For random changes that are accepted, the immediate undo is accepted too | FR-MEM-07, FR-HIS-05 |
| AC-58 | Growing, painting in the new area, duplicating that layer, undoing the stroke and then the growth: with a budget that just allowed the growth, the undo is refused, nothing changes, the step stays. With more room it works, and redo gives the copy its pixels back. New steps after the refusal do not touch the refused one | FR-MEM-04, FR-HIS-06, FR-HIS-12 |
| AC-59 | A failure put into each action of the commit (display, layers, history) goes back without any allocation. A listener that throws leaves a complete, saveable change and does not keep the other listener from being told | FR-BND-16, FR-BND-17 |
| AC-60 | Autosave, preview, export and memory report that are due during an operation see either the whole old or the whole new document | FR-BND-06, FR-BND-17 |
| AC-61 | With *Ignore touch drawing* on: one finger never draws or picks, two fingers zoom and pan, one finger pans with the hand tool and zooms with the Zoom tool as with the setting off, the stylus draws, and touches during its stroke do nothing | FR-INP-09 |
| AC-62 | Fingers that start 0, 1 and 23 px apart, pass a limit and come back, are joined by a third, are cancelled or lose capture, or meet a resized viewport, give finite views as in FR-INP-07 and 08, and never a stroke, step or changed frame. From a fit of 3 %: opening to 4 % and closing returns to 3 %; opening to 5 % or more and closing ends at 5 %, in the same gesture and without a jump | FR-INP-07, FR-INP-08, FR-INP-10 |
| AC-63 | Space, Enter and arrow keys keep their native effect on every kind of focused control in the studio; Space held on a button and a drag on the canvas pans and does not press the button; the viewport can be reached with Tab and shows its focus | FR-INP-05, FR-INP-11 |
| AC-64 | Every point around frames of 1 px to full size gives one defined target. Corner and side handles with the ratio lock behave as in FR-CRP-10, also at the edge of the canvas and for 1 px sides. After 100 changes with the lock on, each size is the one that a single change from the original ratio gives, and the side that follows is within half a pixel of it, except where it would be under 1 px | FR-CRP-09, FR-CRP-10 |
| AC-65 | If a crop, resize, undo or redo would leave the canvas completely outside the viewport, it is centred with unchanged zoom, rotation and mirroring | FR-VIEW-11 |
| AC-66 | In the built app, after 1 and 25 crops with undo: the page holds one display canvas; strokes, eyedropper, zoom and preview are right after each of switching documents, closing and reopening the project, a visit to the library, and stopping and starting the app again; stopping leaves no canvas, no raster and no listener that reacts | FR-BND-18, FR-MEM-05 |
| AC-67 | Counted bytes are exact after each of 50 rounds, and process memory is bounded by the rule of NFR-07, in three browsers. Memory that the browser keeps for reuse is reported, not failed | FR-MEM-08, NFR-07 |
| AC-68 | The message of a refused undo and redo is right in all three cases: closing helps, closing is not enough, nothing else is open. It appears at every attempt, is read out by screen readers, and never names removing layers | FR-MEM-04, FR-HIS-12 |
| AC-69 | Areas that had to be widened count at the next check. Eight layers marked as a whole after growing from 2048 × 2048 to 4096 × 4096: undo is estimated at 1104 MiB instead of 720 and refused at 1024 MiB before anything is allocated, and everything is kept. Marked before growing: 720 MiB in both directions. Marked before a crop: all cut pixels are counted and kept | FR-MEM-06, FR-MEM-07 |

## 13. Decisions

### 13.1 Approved on 2026-12-30

| ID | Decision |
|---|---|
| D1 | Resizing and cropping change the open document in place, with undo. No *Resize as copy* |
| D2 | Undo keeps only the pixels that were cut. How they are kept is decided by a measured checkpoint (plan T02), not assumed |
| D3 | No image scaling in F007. It is a backlog entry of its own (F031) |
| D4 | Document-sized Canvas 2D renderer and one CSS matrix. No viewport-sized renderer, tiles or WebGL |
| D5 | Zoom limits of 5 to 600 %, wheel zoom at the pointer, Space and middle button pan, twist stays in F009 |
| D6 | The view belongs to each open document and is never stored, exported or undone |

### 13.2 Approved with the review of 2026-12-30

| ID | Decision |
|---|---|
| E1 | Undo and redo of a bounds change use the same operation as the change, and keep what they cut |
| E2 | Older steps are never removed to make room |
| E3 | Fit may go below 5 %; zooming in from there has no jump (FR-VIEW-04) |
| E4 | Mirroring flips the screen, also in a turned view |
| E5 | Kept artwork stays in place on the screen. A canvas that would be completely outside is centred (FR-VIEW-11) |
| E6 | Crop from menu and key, not in the tool rail |
| E7 | The crop frame cannot leave the canvas |
| E8 | The new keys of §6.2, without overriding focused controls |
| Q1 | No resize or crop without undo, not even with a warning |
| Q2 | DPI and background are part of F007 (§5.7) |
| Q3 | Two fingers navigate while *Ignore touch drawing* is on |
| Q4 | Skipped workloads are recorded, and the gap needs approval at C6 |

### 13.3 Made while revising, approved on 2026-12-30 (G1)

| ID | Decision | Why |
|---|---|---|
| E9 | One small dialog, *Canvas properties*, for DPI and background. *Apply* makes one step | In the resize dialog, one button would mix a change that removes pixels with one that does not. A color field that applied at once would fill the 12 steps |
| E10 | A painted area for each layer, instead of searching layers for pixels | Makes undo of growth fit whenever the growth did (§8.3), at the price of one rectangle for each layer. It must never be too small, so AC-56 tests exactly that |
| E11 | The new display is prepared in a second canvas and put in place of the old one | Going back needs no memory. It costs one more display at the highest point; the limits of 14 and 7 layers for crops stay |
| E12 | Property steps count towards the 12 steps like all others | One simple rule. Twelve DPI changes could push out strokes, which *Apply* makes unlikely |
| E13 | While touch drawing is ignored, one finger with a drawing tool or the eyedropper does nothing; it does not pan. With hand and Zoom tools it navigates | A resting hand would move the canvas. Two contacts of a hand still can, until F009 |
| E14 | A pinch is measured from its start, with at least 24 px | The result cannot drift. From 5 % on, the usual lower limit holds within the gesture too (FR-INP-07). After passing a limit, the fingers must come back to where it was reached. 24 px is a starting value for real devices |

### 13.4 Final clarifications with G1, 2026-12-30

| ID | Decision |
|---|---|
| Q5 | The rare refusal of undo in §8.3 is accepted until F014. Document, step and pixels stay, no step is skipped, and the message says when closing documents would not help (FR-MEM-04). Recorded for F014 in the backlog |
| K1 | The page holds a stable container made by Vue. The renderer makes, exchanges and releases the canvases inside. Proven in the built app, not only by an experiment (FR-BND-18) |
| K2 | An uncertain painted area is the whole layer, and memory is then calculated anew in both directions (FR-MEM-06, 07) |
| K3 | A pinch that has reached 5 % keeps to 5 % from then on (FR-INP-07) |
| K4 | One finger navigates with hand and Zoom tools while touch drawing is ignored (FR-INP-09) |
| K5 | Memory that a browser keeps for reuse is no leak. Exact counting, cleanup and bounded growth are required (FR-MEM-08) |
| K6 | The ratio lock allows rounding to whole pixels and always calculates from the original ratio (FR-CRP-10) |

No question is open.
