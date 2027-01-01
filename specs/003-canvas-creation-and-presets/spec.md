# F003 — Canvas Creation and Presets: Specification

| Field | Value |
|---|---|
| Feature | F003 — Canvas Creation and Presets (original F005) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Suggested branch | `feat/003-canvas-creation-and-presets` |
| Status | Revision 3: approved on 2026-12-22 for implementation, with presets in IndexedDB and exact preset sizes. No open decisions |
| Audit | 2026-12-22, `main` at `44f945b` (F001 and F002 merged, working tree clean) |

Status markers: **Works** — present and exercised by a passing check; **Defect** — present but wrong, reproduced during the audit; **Partial**; **Missing**.

## 1. Overview and objectives

F003 completes the New canvas dialog: choosing a preset or custom size, unit, resolution, orientation and background, and keeping personal presets on the device. Most of it already exists as part of the frontend mockup and works. F003 therefore corrects and completes that dialog. It does not replace it.

Objectives:

1. The canvas an artist gets is exactly the canvas the dialog described.
2. Every built-in preset is valid as offered. Whether a device has the memory for it is checked separately.
3. Saved presets are never lost silently.
4. A canvas that cannot be created is explained before the artist commits, and a failed or cancelled creation leaves no trace.
5. The document engine, project format and project storage from F002 stay as they are. Only saved presets get a small browser database of their own.

## 2. Current implementation assessment

Baseline checks on `44f945b`: `npm run build` passes; 298 of 298 unit tests pass; `tests/canvas.spec.ts` passes 24 of 24 on Chromium, Firefox and WebKit.

### 2.1 Reusable as it is

| Area | Where | Status |
|---|---|---|
| Dialog layout, preset list, search, category dropdown, mobile sheet, themes, reduced motion | [`NewCanvas.vue`](../../frontend/src/features/canvas-creation/components/NewCanvasDialog.vue), [`creation.css`](../../frontend/src/features/canvas-creation/styles/new-canvas-dialog.css), [`Modal.vue`](../../frontend/src/shared/Modal.vue) | Works |
| 39 built-in presets in six categories, plus Saved Presets and Recent (last eight) | [`canvas.ts`](../../frontend/src/features/canvas-creation/domain/canvas-dimensions.ts) | Works, except six entries (§2.2) |
| px, mm, cm, in; 72, 96, 150, 300, 350, 600 and custom DPI | `canvas.ts`, `NewCanvas.vue` | Works |
| Portrait, landscape, swap, aspect-ratio lock | `NewCanvas.vue` | Works |
| White, transparent and custom colour, stored as document metadata and never painted into a layer | `NewCanvas.vue`, [`renderer.ts`](../../frontend/src/editor/rendering/renderer.ts) | Works |
| CSS-only preview: editing the dialog allocates no canvas | `NewCanvas.vue` | Works |
| Saving, renaming and deleting presets in `localStorage` | `NewCanvas.vue` | Works in the simple case; data-loss defects in §2.2 |
| `dpi` and `background` in the project file; 96 and white assumed when absent | [`model.ts`](../../frontend/src/editor/document/drawing-document.ts), [`engine.ts`](../../frontend/src/editor/engine/drawing-engine.ts) | Works |
| PNG export with transparency and print density | [`png.ts`](../../frontend/src/editor/raster/png-density.ts) | Works |
| Memory check before a new document is built; atomic open; allocation probe; release on failure | [`raster.ts`](../../frontend/src/editor/raster/raster-factory.ts), `engine.ts`, [`App.vue`](../../frontend/src/app/App.vue) | Works |
| Superseding an open request | [`open-requests.ts`](../../frontend/src/session/documents/open-requests.ts) | Works, but the dialog does not use it to cancel |

### 2.2 Gaps

G1 to G9 were reproduced in the running production build, by calculation with the same formulas, or both.

| Gap | Status | Evidence |
|---|---|---|
| **G1** Switching units changes the size | Defect | A4: 210 × 297 mm → px → mm gives 209.97333333 × 297.01066667 mm |
| **G2** Some exact halves round down | Defect | 135.89 mm at 150 DPI is exactly 802.5 px; the result is 802, not 803. 3,756 of 1,260,000 sampled sizes were off by one pixel |
| **G3** Six built-in presets cannot be created | Defect | A3, US Legal, Tabloid, Manga manuscript · B4, 5K and Long webtoon exceed 4096 px at their own default DPI |
| **G4** Closing the dialog does not cancel creation | Defect | With a slow save of the open project, pressing Escape after Create closed the dialog; the new project opened anyway |
| **G5** An unreadable preset is deleted by the next save | Defect | A list holding one unknown entry lost it when another preset was saved |
| **G6** Damaged preset data is overwritten | Defect | A truncated list was replaced by the one newly saved preset |
| **G7** Two tabs overwrite each other's presets | Defect | Tab A saved a preset, then tab B saved one; only B's remained |
| **G8** A memory refusal comes late and disappears | Defect | With a 64 MiB budget, Create was enabled for 3000 × 3000 px; the refusal appeared after submitting and was gone within five seconds |
| **G9** A changed preset keeps its name | Defect | A4 changed to 150 DPI was still called "A4" and recorded that way in Recent |
| **G10** A saved preset's settings cannot be updated | Missing | Only name and existence can change |
| **G11** Print size is not shown in px mode | Missing | The hint says DPI changes print size, but no print size is visible |
| **G12** Errors are not linked to fields | Missing | No `aria-invalid` or `aria-describedby`; one combined message in the footer |
| **G13** Dialog logic has no unit tests | Missing | State, conversion on edit and preset storage live inside a 637-line component |

Checked and not a defect: typing decimals such as `1.05` works in all three browsers.

## 3. Scope

**In scope:** the gaps above; the preset catalog; the calculation, validation and storage rules behind the dialog; tests; the matching documentation.

**Out of scope**

| Item | Owner |
|---|---|
| Canvas sides above 4096 px, budget calibration, tiled storage | F029 |
| Project format or project storage changes, preset files | F004 |
| Keeping several documents in memory; releasing the open document when returning to the library | F006 |
| Resizing or cropping, changing DPI or background of an existing document | F007 (done there) |
| Trim, bleed, safe areas, multi-page comics | F026 |
| Print production, PDF, CMYK | F028 |
| Synchronizing presets to an account | F022, F024 |
| Animation | Not planned |

No backend, PostgreSQL, dependency, Rust, Docker or CI change.

## 4. User stories

| ID | Story |
|---|---|
| US-01 | As an illustrator, I pick a familiar format and start drawing at once. |
| US-02 | As a print artist, I enter a size in mm, cm or inches with a DPI and see the exact pixels I will get. |
| US-03 | As a digital artist, I set pixels directly and see how large the picture prints. |
| US-04 | As an artist, I choose transparent, white or coloured paper without it becoming part of my artwork. |
| US-05 | As a returning artist, I save, reuse, rename, update and delete my own presets. |
| US-06 | As an artist on a small device, I learn that a canvas is too large before I try to create it. |
| US-07 | As a keyboard, touch or screen-reader user, I can do all of this without a mouse. |

## 5. Functional requirements

### 5.1 Creation (FR-CRE)

- **FR-CRE-01.** The dialog collects project name, width, height, unit, DPI, orientation and background, starting from a built-in preset, a saved preset, a recent canvas or custom values.
- **FR-CRE-02.** The project name is required after trimming and holds at most 100 characters.
- **FR-CRE-03.** Creating uses the existing request, open and autosave path. The engine receives whole-pixel width and height, `dpi` and `background`, with one empty, visible, unlocked layer named "Layer 1".
- **FR-CRE-04.** Create is unavailable while any value is invalid, the memory estimate is over budget, or another action is running. One press creates at most one document.
- **FR-CRE-05.** After success the dialog closes, the new project is active, and drawing works immediately. Only then is the configuration added to Recent.
- **FR-CRE-06.** Dismissing the dialog before the commit boundary cancels its creation: the new document never opens; no project record, tab, Recent entry or raster buffer remains; and the previous document stays open. The normal save of the previous document may still finish.
- **FR-CRE-07.** If creation fails, the dialog stays open with every value kept, and the reason stays visible until the next edit or attempt.
- **FR-CRE-08.** "Start drawing" keeps creating 1280 × 800 px, 96 DPI, white.
- **FR-CRE-09.** The commit boundary is the moment the engine replaces its open document with the new one. Before it, creation can be cancelled, superseded or fail. From it on, creation has succeeded: dismissal no longer cancels, the interface follows the new document, and later problems are never reported as a failed creation. If the first save then fails, the document stays open and unsaved with the existing "Save failed" status.
- **FR-CRE-10.** Each creation belongs to the dialog instance that started it. A dialog can cancel only its own pending creation, never another dialog's or another action. A result or failure of an old creation never appears in a newer dialog.
- **FR-CRE-11.** Among requests that open a document, the latest still wins, as in F002. A creation superseded before the commit boundary ends like a cancelled one.

### 5.2 Built-in presets (FR-PRE)

- **FR-PRE-01.** The catalog is the table in §7. Each entry has an id, name, category, width, height, unit, DPI and background. Ids are independent of names, never change, and ids of removed presets are not reused.
- **FR-PRE-02.** Every built-in preset passes static validation (dimensions, DPI, background) with its default values. Creation still depends on the device's memory budget and the rasters alive at that moment (§5.8).
- **FR-PRE-03.** Categories only group settings. They never change the document type, engine or file.
- **FR-PRE-04.** Built-in presets cannot be renamed, changed or deleted.
- **FR-PRE-05.** Search covers built-in and saved presets by name, category, dimensions, unit and ratio. The number of results is announced to assistive technology.
- **FR-PRE-06.** The dialog remembers which preset the settings came from and whether they changed. After a change in size, unit, DPI, orientation or background, the preset is shown as edited, and Recent records the canvas as "Custom size".
- **FR-PRE-07.** The B4 preset is named as a draft and explains, when selected, that production manuscripts usually use 600 DPI, which needs a larger canvas than Inkspace supports today.

### 5.3 Dimensions and units (FR-DIM)

- **FR-DIM-01.** Supported units are px, mm, cm and in. Pixels must be whole numbers. Physical sizes and DPI accept up to 8 decimal places; more are refused with a message, never silently shortened.
- **FR-DIM-02.** Each document side is 1 to 4096 px after conversion.
- **FR-DIM-03.** Conversion and rounding follow §8.1.
- **FR-DIM-04.** Switching units never changes the raster size. Any sequence of unit switches without an edit, between physical units as well as px, returns the original values.
- **FR-DIM-05.** A value is shown as entered in its own unit. Converted values are rounded for reading only (px 0, mm 2, cm 3, in 4 decimals). Text being typed is never reformatted under the cursor.
- **FR-DIM-06.** Empty, incomplete, non-numeric, zero, negative, too small, too large and non-finite values are reported with a message naming the field. They never reach the engine and never change the other field.
- **FR-DIM-07.** Three sizes are kept apart: the *authored* size (what the user entered or the preset supplied, per side, with its unit), the *displayed* size (converted and rounded for reading) and the *raster* size (whole pixels). Editing a dimension or DPI while px is shown starts from the raster size, never from hidden fractions of a pixel.
- **FR-DIM-08.** Without the ratio lock, editing one side leaves the other side's authored value, unit and pixels untouched.

### 5.4 Resolution (FR-DPI)

- **FR-DPI-01.** The choices are 72, 96, 150, 300, 350, 600 and Custom. Custom accepts 1 to 2400, fractions included.
- **FR-DPI-02.** With px selected, changing DPI keeps the pixels and changes the print size. With mm, cm or in selected, it keeps the print size and changes the pixels. A visible hint says which applies.
- **FR-DPI-03.** The dialog shows pixel dimensions and print size together. With px selected, print size is calculated from the raster size; with a physical unit selected, it is the authored size.
- **FR-DPI-04.** DPI is document metadata: stored in the project, restored on open and written to PNG exports. It never depends on, or affects, device pixel ratio, zoom or on-screen size.
- **FR-DPI-05.** The 1 to 2400 range applies to creation only. Existing projects with any DPI accepted today still open. *(Since F007, the range also applies when the DPI of an open document is edited.)*

### 5.5 Orientation and ratio (FR-ORI)

- **FR-ORI-01.** Portrait and Landscape swap width and height only when needed. If the canvas already matches, or is square, nothing changes and it is not marked as edited.
- **FR-ORI-02.** A square canvas shows neither orientation as selected. Swap always exchanges the two values.
- **FR-ORI-03.** The optional ratio lock keeps the ratio from the moment it was turned on: of the raster size with px shown, otherwise of the authored size. Editing one side recalculates the other from that ratio, so repeated edits do not drift. When an edit is made in px, a ratio taken from physical sizes is first taken again from the raster size. Swapping inverts it; choosing a preset turns it off.
- **FR-ORI-04.** No raster buffer is allocated before Create is pressed.

### 5.6 Background (FR-BG)

- **FR-BG-01.** The choices are White, Transparent and Custom (one solid colour).
- **FR-BG-02.** The background is stored in the document's `background` field and composited below the layers. The first layer stays fully transparent.
- **FR-BG-03.** The preview shows proportions, orientation and background, with a checkerboard for transparent.
- **FR-BG-04.** Display, previews and PNG export keep their current background behaviour.

### 5.7 Saved presets (FR-USR)

- **FR-USR-01.** Users can save the current valid settings as a named preset, select it, rename it, update its settings and delete it after confirmation.
- **FR-USR-02.** Names are trimmed, repeated spaces collapse to one, and 1 to 48 characters are allowed. A name must differ from other saved presets, ignoring case. It may match a built-in name.
- **FR-USR-03.** When the current settings came from a saved preset and were changed, saving offers both updating that preset and saving a new one. Updating keeps its id, name and position.
- **FR-USR-04.** Presets persist in this browser across reloads and work offline. The wording says they are kept on this device and never suggests synchronization with an account.
- **FR-USR-05.** Every preset change runs in one read-write database transaction that reads the current list, checks for conflicts and writes. It is reported as saved only after the transaction commits. Changes from any number of tabs are therefore applied one after another, and none is lost.
- **FR-USR-06.** Entries this version cannot read, including those with a newer version marker, are hidden and kept in place, unchanged.
- **FR-USR-07.** If the preset database is unavailable, blocked, full or aborts a change, the user is told, nothing is half-written, the list on screen keeps matching the last committed state, and creating a canvas still works.
- **FR-USR-08.** Presets saved by earlier versions keep working, including those larger than the canvas limit: they stay listed, can be selected and adjusted, and are never changed or removed automatically. An incompatible future change needs a version marker on the entry.
- **FR-USR-09.** At most 100 saved presets are kept. Reaching the limit is explained; nothing is removed automatically.
- **FR-USR-10.** Renaming, updating or deleting a preset never changes existing projects.
- **FR-USR-11.** Conflicting changes to one preset follow §8.3. A change based on outdated information is refused with an explanation, never applied silently.
- **FR-USR-12.** After a committed change, other open dialogs refresh their list. A view that is out of date cannot overwrite newer data, because each change is checked against the stored preset.
- **FR-USR-13.** Saving a preset and updating Recent are separate results. If the preset change succeeded and only Recent failed, the user is told the preset is saved and that the recent list was not updated. A Recent failure never undoes a preset change or a creation.
- **FR-USR-14.** Presets saved by earlier versions are moved into the database once, keeping ids, order, names, settings and unreadable entries. The move is a single transaction together with its completion mark: it happens fully or not at all, can be repeated safely after an interruption, and happens once even when several tabs start together. The earlier data stays in `localStorage` untouched, and its exact text is also kept in the database, so damaged data can be recovered. Damage is reported.
- **FR-USR-15.** After the move, the database is the only source of saved presets. Later writes to the old key by tabs still running an earlier version are ignored and never overwrite it.
- **FR-USR-16.** A preset stores the authored value and unit of each side, never a converted or rounded one. The unit the user was viewing is stored separately. Reusing a preset, also from Recent, always gives the same raster size.

### 5.8 Memory and allocation (FR-ALC)

- **FR-ALC-01.** The dialog uses the existing F002 estimate and budget (1 GiB provisional ceiling, lowered by device memory). It adds no second formula or limit.
- **FR-ALC-02.** When valid dimensions exceed the budget, the dialog says so before submission, with the estimated need and the limit, and Create is unavailable. This applies to built-in presets too. Saving the settings as a preset stays possible.
- **FR-ALC-03.** The estimate includes the project that is still open, because it is kept until the new one is ready.
- **FR-ALC-04.** The check runs again on submission before anything is built, and in the engine before allocation. The engine's check is authoritative; the dialog's result is guidance.
- **FR-ALC-05.** A refused or failed allocation leaves the open document, its history, its saved copy, the tabs and the raster count unchanged.
- **FR-ALC-06.** While the dialog is open, its estimate and Create update when raster memory changes, for example when an export or another document operation finishes. No polling.

### 5.9 Interface (FR-UI)

- **FR-UI-01.** The existing dialog structure, components, fonts, icons, tokens and themes are kept.
- **FR-UI-02.** Validation, memory, storage and creation messages share one reserved area, so no control moves when a message appears. If several apply, this order decides: invalid value, memory limit, creation failure, storage problem, high-memory hint, default hint.
- **FR-UI-03.** Each invalid field is marked invalid and linked to its message.
- **FR-UI-04.** On small screens the dialog stays a full-height sheet with Create always visible.

## 6. Non-functional requirements

- **NFR-01 Accessibility.** WCAG 2.1 AA in both themes. Everything is operable by keyboard. Focus starts in the dialog, returns to the opener on close, and returns to a sensible control after preset actions. Touch targets are at least 44 px on coarse pointers.
- **NFR-02 Stability.** Changing presets, values or messages moves neither the preview nor the footer and causes no flicker. Reduced motion is respected.
- **NFR-03 Offline.** Creation and presets work without a network or backend once the app has loaded.
- **NFR-04 Testability.** Conversion, dialog state and preset storage are plain modules testable in Node.
- **NFR-05 Regression.** Existing tests keep their assertions, except those listed in design §13.2 with a reason.

## 7. Built-in preset catalog

All presets use a white background. "Valid" here means static validation only; device memory is checked at creation. 37 presets: the current 39 minus two. Paper sizes were checked against ISO 216 (A and B series) and JIS B sizes; US comic trim and B4 manuscript size against printing guides. US Letter, Legal, Tabloid and postcard are the usual nominal sizes.

| Category | Preset | Size | DPI | Pixels |
|---|---|---|---|---|
| Illustration | Landscape *(default)* | 1280 × 800 px | 96 | 1280 × 800 |
| | Square | 1600 × 1600 px | 96 | 1600 × 1600 |
| | Portrait | 1200 × 1600 px | 96 | 1200 × 1600 |
| | Storybook | 2400 × 3000 px | 300 | 2400 × 3000 |
| | Concept art | 3200 × 1800 px | 300 | 3200 × 1800 |
| | Panorama | 3840 × 1600 px | 96 | 3840 × 1600 |
| | Large square | 4096 × 4096 px | 300 | 4096 × 4096 |
| Print | A3 | 297 × 420 mm | **240** (was 300) | 2806 × 3969 |
| | A4 | 210 × 297 mm | 300 | 2480 × 3508 |
| | A5 | 148 × 210 mm | 300 | 1748 × 2480 |
| | A6 | 105 × 148 mm | 300 | 1240 × 1748 |
| | B5 · ISO | 176 × 250 mm | 300 | 2079 × 2953 |
| | US Letter | 8.5 × 11 in | 300 | 2550 × 3300 |
| | US Legal | 8.5 × 14 in | **240** (was 300) | 2040 × 3360 |
| | Tabloid | 11 × 17 in | **240** (was 300) | 2640 × 4080 |
| | Photo | 10 × 15 cm | 300 | 1181 × 1772 |
| | Postcard | 4 × 6 in | 300 | 1200 × 1800 |
| Digital | HD · 720p | 1280 × 720 px | 96 | 1280 × 720 |
| | Full HD | 1920 × 1080 px | 96 | 1920 × 1080 |
| | QHD | 2560 × 1440 px | 96 | 2560 × 1440 |
| | 4K UHD | 3840 × 2160 px | 96 | 3840 × 2160 |
| | Tablet · 4:3 | 2048 × 1536 px | 96 | 2048 × 1536 |
| | Desktop · 16:10 | 2560 × 1600 px | 96 | 2560 × 1600 |
| | Ultrawide | 3440 × 1440 px | 96 | 3440 × 1440 |
| Social Media | Square post · 1:1 | 1080 × 1080 px | 96 | 1080 × 1080 |
| | Portrait post · 4:5 | 1080 × 1350 px | 96 | 1080 × 1350 |
| | Story / Reel · 9:16 | 1080 × 1920 px | 96 | 1080 × 1920 |
| | Video thumbnail · 16:9 | 1280 × 720 px | 96 | 1280 × 720 |
| | Channel banner | 2560 × 1440 px | 96 | 2560 × 1440 |
| | Link preview | 1200 × 630 px | 96 | 1200 × 630 |
| Comic & Manga | US comic | 6.625 × 10.25 in | 300 | 1988 × 3075 |
| | Manga · B5 JIS | 182 × 257 mm | 350 | 2508 × 3541 |
| | Manga · A5 | 148 × 210 mm | 350 | 2039 × 2894 |
| | Manga draft · B4 (JIS) *(renamed; id unchanged)* | 257 × 364 mm | **240** (was 600) | 2428 × 3439 |
| | Webtoon panel | 800 × 1280 px | 72 | 800 × 1280 |
| | Webtoon strip | 800 × 4000 px | 72 | 800 × 4000 |
| Custom | Custom size | 1280 × 800 px | 96 | 1280 × 800 |

Removed: **5K** (5120 × 2880) and **Long webtoon** (800 × 10000). Both are defined by a pixel size the engine cannot hold, so no DPI makes them fit. Restoring them, and a 600 DPI B4 manuscript, is deferred to F029, which owns canvases above 4096 px.

240 DPI is the resolution at which all four large formats fit within 4096 px. B4 at 240 DPI is a draft format. It is not equivalent to a 600 DPI production manuscript (6071 × 8598 px).

## 8. Business rules

### 8.1 Conversion

| Rule | Definition |
|---|---|
| **BR-01** Inches | 1 in = 25.4 mm = 2.54 cm, exactly |
| **BR-02** To pixels | `px = value × DPI ÷ unitsPerInch`, calculated exactly from the decimal digits and rounded once, per side, to the nearest whole pixel. Exact halves round up; anything below a half rounds down. No tolerance is used |
| **BR-03** From pixels | `value = px × unitsPerInch ÷ DPI`, rounded to 8 decimals. Used for display, and when a px side must become physical because its print size is to stay fixed |
| **BR-04** Authored size | Kept exactly, per side, with its own unit. Displayed and raster sizes are calculated from it, never from another rounded result. A converted value is never saved as if it had been entered |
| **BR-05** What an edit replaces | Switching units replaces nothing. Editing a side replaces that side only (and the locked partner, if any). Changing DPI with px shown replaces physical sides by their whole pixels. Changing DPI with a physical unit shown replaces px sides by their 8-decimal value in that unit; physical sides stay as entered |
| **BR-06** Final size | The document's pixel width and height are authoritative after creation. Print size is always derived from pixels and DPI |

Examples:

| Start | Action | Result |
|---|---|---|
| 210 × 297 mm, 300 DPI | mm → px → mm | 2480 × 3508 px, then exactly 210 × 297 mm |
| 210 × 297 mm, 300 DPI | DPI → 150 | 1240 × 1754 px, still 210 × 297 mm |
| 210 × 297 mm, 300 DPI | px, then DPI → 150 | 2480 × 3508 px, now 419.95 × 594.02 mm |
| 135.89 mm, 150 DPI | convert to px | exactly 802.5, so 803 px |
| 135.88999999 mm, 150 DPI | convert to px | just below the half, so 802 px |
| 10 in, 72.05 DPI | convert to px | exactly 720.5, so 721 px |
| 0.3 mm, 127 DPI | show in inches, save, reuse | exactly 1.5, so 2 px each time; the preset stores 0.3 mm and "in" as the viewing unit. (The converted 0.01181102 in would give 1 px) |
| 210 × 297 mm, 300 DPI | show in inches, set width to 8 in | 2400 × 3508 px; the height is still 297 mm |

### 8.2 Memory

- **BR-07.** One raster needs `width × height × 4` bytes = *b*. The F002 estimate for a new canvas is: steady state 2*b* (one layer and the display); peak = everything alive now + 3*b*. Creation is refused when the peak exceeds the budget.
- **BR-08.** The existing hint at 32 MiB per layer stays a hint. Only the budget blocks creation.

### 8.3 Preset changes from several tabs

- **BR-09.** The database runs overlapping changes to the preset list one after another. Checking and writing happen inside the same transaction.
- **BR-10.** Conflicts:

| Situation | Result |
|---|---|
| Two tabs add different names | Both kept |
| Two tabs add the same name | First kept; second told the name is in use |
| One renames, the other updates settings | Both applied |
| Both rename, or both update settings | First applied; second told the preset changed, shown the current version, and may repeat |
| Update or rename of a deleted preset | Refused as no longer existing; settings can be saved as new |
| Delete of a preset that changed since it was shown | Refused; user sees the current version and may repeat |
| Delete of an already deleted preset | Treated as done |

- **BR-11.** Recent is a convenience list, separate from saved presets. It stays in `localStorage`, is updated after the main change has committed, and may lose an entry if two tabs write at the same moment.

## 9. Edge cases and failure behaviour

| Case | Behaviour |
|---|---|
| Field emptied or incomplete | Error for that field; the other field, lock and unit stay |
| `1e300` or a value that overflows | "Maximum 4096 px" error |
| 0.01 mm at 72 DPI | "at least 1 px" error |
| Locked ratio makes the other side invalid | Error on the other side; lock stays on |
| Custom DPI empty or 0 | DPI error; unit switching unavailable until fixed |
| Selected saved preset exceeds the limits | It loads and the error explains what to change |
| Preset changed or deleted in another tab | §8.3 |
| Preset database blocked, full or unavailable | Message; built-in presets and creation still work |
| Saving the open project fails before switching | Creation stops; the open project stays; the reason stays in the dialog |
| Allocation fails after the checks passed | Previous document stays; no tab, record or Recent entry |
| First save of the new project fails | The commit boundary has passed: the new document stays open and unsaved with the existing "Save failed" status |
| Dialog dismissed just as creation commits | Whichever comes first decides: cancelled without trace, or created and open |
| A tab closes while changing or moving presets | The transaction completes or is undone as a whole |
| Earlier preset data is damaged | Reported once; its text is kept; new presets can be saved |
| More than 8 decimals | Error naming the field |
| Canvas 2D unavailable | Existing message; library stays usable |
| Low-memory device | The default canvas still fits; larger sizes are explained |

## 10. Compatibility

- **CR-01.** The `.inkproj` format does not change: version 1 with `width`, `height`, `dpi` and `background`. Unit and preset name are not stored. Projects open in both directions between this version and the current one.
- **CR-02.** Projects without `dpi` or `background` still open as 96 DPI and white.
- **CR-03.** Saved presets move from `ink-saved-presets` to the database (FR-USR-14). `ink-recent-presets` keeps its key and shape, with optional extra fields. Ids of the remaining built-in presets do not change, also where the name does.
- **CR-04.** The project database `inkspace-local` and its version do not change, so tabs running an earlier version can keep saving drawings.

## 11. Acceptance criteria

| AC | Criterion | Requirements |
|---|---|---|
| AC-01 | A canvas from a built-in preset opens with the pixels, DPI and background shown, one empty layer, and accepts a stroke at once | FR-CRE-01, FR-CRE-03, FR-CRE-05 |
| AC-02 | A custom canvas works the same way; an empty name or a running action blocks Create; a double press creates one project | FR-CRE-01, FR-CRE-02, FR-CRE-04 |
| AC-03 | Cancelling while the engine is busy, while the previous document is being saved, and during asynchronous preparation each leaves the previous project open with no new tab, record, Recent entry or live raster | FR-CRE-06 |
| AC-04 | A failed creation keeps the dialog and its values, and the reason is still visible after six seconds | FR-CRE-07 |
| AC-05 | Start drawing is unchanged | FR-CRE-08 |
| AC-06 | The catalog matches §7 exactly, ids are unchanged, every entry passes static validation, and B4 is presented as a draft | FR-PRE-01, FR-PRE-02, FR-PRE-03, FR-PRE-07 |
| AC-07 | Built-in presets offer no rename, update or delete; search finds built-in and saved presets and announces the count | FR-PRE-04, FR-PRE-05 |
| AC-08 | Changing any setting marks the preset as edited, and Recent names the canvas "Custom size" | FR-PRE-06 |
| AC-09 | The examples in §8.1 hold; 100 random unit switches leave every catalog preset's values and pixels unchanged | FR-DIM-03, FR-DIM-04 |
| AC-10 | For whole and fractional DPI, every tested exact half rounds up, and the values 0.00000001 below and above it round down and up | FR-DIM-03 |
| AC-11 | 1 and 4096 px are accepted; 0, 4097, fractional pixels, empty, negative, overflowing and over-precise values are refused with the field named | FR-DIM-01, FR-DIM-02, FR-DIM-06 |
| AC-12 | Typing `8.12345` in inches is not altered while typing | FR-DIM-05 |
| AC-13 | DPI changes follow §5.4 for px and for physical units; pixels and print size are both visible; DPI outside 1 to 2400 is refused | FR-DPI-01, FR-DPI-02, FR-DPI-03 |
| AC-14 | DPI survives save, reload, project export and PNG export; a project with 5000 DPI still opens; canvas pixels are the same at device pixel ratio 1 and 2 | FR-DPI-04, FR-DPI-05 |
| AC-15 | Orientation, square, swap and ratio lock behave as in §5.5 | FR-ORI-01, FR-ORI-02, FR-ORI-03 |
| AC-16 | Editing the dialog allocates no raster | FR-ORI-04 |
| AC-17 | White, transparent and custom backgrounds display, preview, save, reopen and export correctly while the layer's own pixels stay empty | FR-BG-01, FR-BG-02, FR-BG-03, FR-BG-04 |
| AC-18 | Presets can be saved, reused, renamed, updated and deleted, survive a reload, and leave existing projects unchanged | FR-USR-01, FR-USR-03, FR-USR-04, FR-USR-10 |
| AC-19 | Empty, too long and duplicate names, and a 101st preset, are refused with a message | FR-USR-02, FR-USR-09 |
| AC-20 | Two tabs whose changes are genuinely waiting for the same transaction slot both keep their additions, on three browsers, and an open dialog shows them | FR-USR-05, FR-USR-12 |
| AC-21 | Unreadable and newer-version entries stay in place with the same content; current-version and oversized presets load unchanged | FR-USR-06, FR-USR-08 |
| AC-22 | With an injected small budget, an oversized canvas, including a built-in preset, is explained and blocked before submission; saving a preset stays possible; and the engine refuses the same size on its own | FR-ALC-01, FR-ALC-02, FR-ALC-03, FR-ALC-04 |
| AC-23 | An injected allocation failure leaves document, history, tabs, stored projects and live raster count unchanged | FR-ALC-05 |
| AC-24 | Messages follow the priority in FR-UI-02 without moving the preview or footer; invalid fields are marked and linked; no accessibility violations in either theme | FR-UI-02, FR-UI-03, NFR-01, NFR-02 |
| AC-25 | The full create and preset flows work by keyboard only, and the layout holds at the eight existing test sizes | FR-UI-04, NFR-01 |
| AC-26 | Creation and presets work offline after the app has loaded | FR-USR-04, NFR-03 |
| AC-27 | Only the four New canvas screenshots change; all other existing tests pass with their assertions, except those listed in design §13.2; the new logic has unit tests that run in Node | FR-UI-01, NFR-04, NFR-05 |
| AC-28 | After the commit boundary, dismissal does not cancel, the interface shows the new document, and a failed first save leaves it open and unsaved | FR-CRE-09 |
| AC-29 | A dismissed dialog cancels only its own creation: a second dialog, another open request and an unrelated action all continue; an old failure never appears in a new dialog; the latest request wins | FR-CRE-10, FR-CRE-11 |
| AC-30 | After switching from mm to px, editing a side or DPI, or locking the ratio, works from the whole-pixel size | FR-DIM-07, FR-ORI-03 |
| AC-31 | Every row of the conflict table in §8.3 behaves as stated, also from an out-of-date view | FR-USR-11, FR-USR-12 |
| AC-32 | A failed Recent update is reported separately and undoes neither the preset change nor the creation | FR-USR-13 |
| AC-33 | The estimate and Create update when raster memory rises or falls while the dialog is open | FR-ALC-06 |
| AC-34 | Earlier presets are moved with ids, order, names and settings; two tabs starting together move them once; an interrupted move leaves no trace and succeeds later; damaged text is reported and kept; the old key is never changed | FR-USR-14 |
| AC-35 | After the move, writes to the old key change nothing in the database | FR-USR-15 |
| AC-36 | An aborted transaction, a full disk, an unavailable database and a blocked open are each reported, leave the stored list unchanged, and leave creation working; success is never shown before the commit | FR-USR-05, FR-USR-07 |
| AC-37 | 0.3 mm at 127 DPI viewed in inches stays 2 px after saving and reusing; saving and reusing keeps pixels for physical-to-physical, physical-to-px and px-to-physical views; editing one side leaves the other side's value and pixels unchanged | FR-DIM-08, FR-USR-16 |

## 12. Dependencies

- **Uses:** F001 (test and CI setup), F002 (engine, memory budget, open requests, autosave). Both complete.
- **Used later by:** F004 (format), F006 (several open documents), F007 (canvas changes), F022 and F024 (preset synchronization and preferences), F026 (comic guides), F029 (larger canvases).

## 13. Limitations

- Sides above 4096 px are not possible, so A4 at 600 DPI and B4 at 600 DPI cannot be created.
- The memory estimate counts pixel buffers only. A browser may still refuse or close a tab below the budget.
- Returning to the library keeps the last document in memory, so it still counts towards the estimate (F006).
- Clearing browser data deletes saved presets.
- Presets saved in a tab that still runs an earlier version, after the move, stay in the old key and do not appear in the new list.
- Recent may lose an entry when two tabs write at the same moment.

## 14. Risks

| Risk | Mitigation |
|---|---|
| Moving dialog logic out of the component changes behaviour | Move it behind the existing 24 browser tests first, then fix |
| New lines in the preview break small layouts | Existing eight-size layout test plus reviewed screenshots |
| Moving presets out of `localStorage` loses data | One transaction with its completion mark; original kept; tests interrupt it on purpose |

## 15. Decisions

| ID | Decision | Status |
|---|---|---|
| **DA-1** | A3, US Legal, Tabloid and B4 use 240 DPI; B4 is presented as a draft. 5K and Long webtoon leave the catalog; restoring them is deferred to F029. The 4096 px limit, preset ids and existing saved presets stay | Approved 2026-12-22 with modifications |
| **DA-2** | Saved presets move to IndexedDB, in a small database of their own (design §6.2) | Revised and approved 2026-12-22 |
| **DA-3** | Project format unchanged; no unit or preset name stored in projects | Approved 2026-12-22 |
| **DA-4** | Update the `1440-new` and `390-new` screenshots for Windows and Linux, reviewed by eye, and no others | Approved 2026-12-22 |
| **DA-5** | `localStorage` with locks and pauses | Rejected 2026-12-22: testing cannot establish transactional correctness. Replaced by DA-2 |
