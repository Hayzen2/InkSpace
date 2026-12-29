# F003 — Canvas Creation and Presets: Technical Design

| Field | Value |
|---|---|
| Specification | [spec.md](spec.md) (revision 3) |
| Plan | [implementation-plan.md](implementation-plan.md) |
| Status | Revision 3: approved on 2026-12-22 for implementation |

## 1. Existing implementation and gaps

[`NewCanvas.vue`](../../frontend/src/features/canvas-creation/components/NewCanvasDialog.vue) holds everything: the form state, unit conversion on edit, preset storage and the markup. [`canvas.ts`](../../frontend/src/features/canvas-creation/domain/canvas-dimensions.ts) holds the catalog and the pure size functions. On submit, `create()` in [`App.vue`](../../frontend/src/app/App.vue) checks memory, builds a blank document and opens it through [`open-requests.ts`](../../frontend/src/session/documents/open-requests.ts) and the F002 engine.

The path from `create()` onward is sound and stays. The gaps (spec §2.2) come from four causes:

| Cause | Gaps |
|---|---|
| The dialog overwrites its values with converted, rounded ones | G1, G2 |
| Presets are read once and written back whole, without the entries that were filtered out | G5, G6, G7 |
| The dialog hears nothing from the creation request except success | G4, G8 |
| The dialog does not separate "which preset" from "still unchanged" | G9, G10 |

G3 is catalog data. G11 and G12 are missing display. G13 follows from everything living in one component.

## 2. Proposed architecture

Three modules come out of the component; the engine and request module gain the few hooks the dialog needs.

```mermaid
flowchart LR
  subgraph UI["Vue"]
    NC["NewCanvas.vue<br/>form and preset list"]
    MO["Modal.vue"]
    APP["App.vue<br/>create, returns a request"]
  end
  subgraph Pure["Plain TypeScript (new or extended)"]
    CV["editor/canvas.ts<br/>catalog, conversion, validation"]
    CD["editor/canvas-draft.ts (new)<br/>dialog state rules"]
    CP["lib/canvas-presets.ts (new)<br/>preset rules, move plan, Recent"]
    PS["lib/preset-store.ts (new)<br/>transactions, notifications"]
  end
  subgraph F002["F002, small additions"]
    OR["lib/open-requests.ts<br/>+ request handle"]
    EN["editor/engine.ts<br/>+ estimate, commit and memory hooks"]
    RA["editor/raster.ts<br/>estimate, budget, allocation"]
    AS["autosave and save queue"]
  end
  NC --> CD --> CV
  NC --> PS --> CP
  PS --> PDB[("IndexedDB<br/>inkspace-presets")]
  CP --> LS[("localStorage<br/>Recent, earlier presets")]
  NC -- estimate --> EN
  NC -- create, cancel own request --> APP
  MO -- dismiss --> NC
  APP --> OR --> EN --> RA
  APP --> AS --> IDB[("IndexedDB<br/>inkspace-local")]
```

### Component responsibilities

| Unit | Responsibility | Change |
|---|---|---|
| `editor/canvas.ts` | Catalog, `convert`, `inspect`, `ratio`, display formatting | Rounding, messages per field, catalog values, DPI range |
| `editor/canvas-draft.ts` | Every rule for editing size, unit, DPI, ratio, orientation and preset origin, as pure functions | New |
| `lib/canvas-presets.ts` | Pure rules: reading entries, conflicts, names, moving earlier data; Recent | New |
| `lib/preset-store.ts` | Runs the rules inside IndexedDB transactions; tells other tabs | New |
| `NewCanvas.vue` | Markup, focus, field text, choosing which message to show, owning its creation request | Logic moves out |
| `Modal.vue` | Native dialog | Also announces the moment dismissal starts |
| `App.vue` | Creation steps | `create` split from resize; returns a request handle |
| `lib/open-requests.ts` | Latest request wins | Returns a handle that can cancel only its own request |
| `editor/model.ts` | `blankDocument()` accepts the creation settings | Optional parameter |
| `editor/engine.ts` | `estimateNew(size)`, commit callback, memory callback | Three small additions |
| `editor/raster.ts` | Accounting | Reports that usage changed; formulas and limits unchanged |
| `document.ts`, `renderer.ts`, `lib/projects.ts`, Rust, backend | — | None |

## 3. Canvas creation data flow

### Diagram 1 — Creation and validation

```mermaid
flowchart TD
  A["Choose preset or edit a field"] --> B["Update draft (pure)"]
  B --> C{"inspect: valid?"}
  C -- No --> E["Mark field, show message, Create off"]
  C -- Yes --> D{"estimateNew: over budget?"}
  D -- Yes --> F["Show need and limit, Create off, Save preset on"]
  D -- No --> G["Create on"]
  E --> A
  F --> A
  G --> H["Submit whole-pixel request"]
  H --> I["openRequests.run"]
  I --> J["Finish stroke, wait until idle"]
  J --> K{"checkCapacity"}
  K -- Refused --> L["Dialog stays, reason shown"]
  K -- Fits --> M["Save current project, open new one"]
  M --> Q{"Dismissed or superseded before the swap?"}
  Q -- Yes --> R["No trace, previous project stays"]
  Q -- No --> N["Commit: engine swaps documents"]
  N --> O["Close dialog, add tab, first save, add to Recent"]
```

### 3.1 Request

```ts
export interface NewCanvasRequest {
  title: string
  width: number // whole document pixels
  height: number
  dpi: number
  background: string
}
```

`create(request): OpenRequest` handles new canvases, including "Start drawing" with the defaults. The resize dialog gets its own `resizeCopy(title, width, height)`; today both share one function that looks at the open dialog's title to tell them apart. Resizing itself does not change.

`blankDocument(settings: Partial<NewCanvasRequest> = {})` builds the document, so the one-layer default stays in one place.

### 3.2 Request ownership

`openRequests.start` returns a handle. The existing `run` stays as `start` plus error reporting, so all other callers are unchanged.

```ts
export type RequestOutcome =
  | { kind: 'opened' }
  | { kind: 'cancelled' }              // by its owner, or superseded
  | { kind: 'busy' }                   // another kind of action is running
  | { kind: 'failed'; error: unknown }

export interface OpenRequest {
  readonly done: Promise<RequestOutcome> // never rejects
  cancel(): boolean                      // false if it no longer applies
}
```

`cancel()` acts only if this request is still the latest and has not committed. It then invalidates its own token, calls `engine.cancelPendingOpen()` and clears the busy flag. Otherwise it does nothing. There is no shared "creating" flag.

The dialog instance keeps its own handle. It calls `cancel()` when dismissal starts and again when it unmounts, so every way of closing it is covered. `Modal.vue` emits `dismiss` at the start, because `close` comes only after a 140 ms animation in which creation could finish. The outcome goes to the instance that asked; an instance that is gone ignores it, so an old failure cannot appear in a new dialog. A failure is shown until the next edit or attempt.

### 3.3 Commit boundary

The boundary is the assignment in `engine.open` that replaces the engine's document. It runs synchronously, after allocation, drawing and renderer attachment succeeded.

```ts
this.doc = doc
options.onCommitted?.() // only marks the request as committed; must not throw
```

Today `openInEditor` checks "still the latest?" once more after `engine.open` has resolved. A newer request starting in that tiny gap would leave the engine on the new document and the interface on the old one. With the mark, a committed request always finishes its interface steps, unless the engine was disposed, and a newer request then continues from there. An error after the boundary is reported as a normal notice and never as a failed creation.

| Phase | Dismissed or superseded | Remains |
|---|---|---|
| Waiting for the engine to become idle | Stops at the next check | Nothing |
| Saving the previous document | Save finishes, then stops | Only that normal save |
| Inside `engine.open`, before the swap | Generation check stops it; its rasters are released | Nothing |
| After the swap | `cancel()` returns `false`; a newer request runs next | The new document, open |
| First save of the new document fails | — | Document open and unsaved, "Save failed" |

For a blank canvas, `engine.open` currently has no waiting point, so the third phase is normally instantaneous. It is specified and tested with a delayed engine because the F002 contract is asynchronous.

## 4. Dialog state

```ts
export interface Side { value: number; unit: Unit }

export interface CanvasDraft {
  width: Side          // as entered or supplied, each side with its own unit
  height: Side
  unit: Unit           // what the fields show
  dpi: number
  background: string
  ratio: Ratio | null  // exact proportions, and whether they came from pixels
  base: Preset | null  // where the settings came from
}

fromPreset(p: Preset): CanvasDraft
shown(d, axis): number          // converted value in d.unit
raster(d): { width; height }    // whole pixels
setSide(d, axis, value): CanvasDraft
setUnit(d, unit): CanvasDraft
setDpi(d, dpi): CanvasDraft
orient(d, 'portrait' | 'landscape'): CanvasDraft
swap(d): CanvasDraft
toggleLock(d): CanvasDraft
settings(d): PresetSettings     // authored sides, viewing unit, DPI, background
edited(d): boolean              // settings differ from base
```

Three sizes stay separate:

| Size | Source | Example: A4 authored in mm, px shown |
|---|---|---|
| Authored | `width`, `height` | 210 mm and 297 mm |
| Raster | `raster(d)`, rounded once per side from the authored value | 2480 × 3508 px |
| Displayed | `shown(d)`, formatted for reading | 2480 and 3508 |

| Action | Effect on the authored sides |
|---|---|
| `setUnit` | None |
| `setSide` | Only that side becomes the new value in the shown unit. With the ratio locked, the other side is calculated in the shown unit |
| `setDpi`, px shown | Physical sides become their whole pixels at the old DPI; pixels then stay fixed |
| `setDpi`, physical unit shown | px sides become their 8-decimal value in the shown unit at the old DPI; physical sides stay as entered |
| `orient`, `swap` | Sides exchanged with their units; ratio inverted |
| `fromPreset` | Replaced; ratio off |

Keeping a unit per side is what makes an edit safe: after A4 is shown in inches and only the width is edited, the height is still exactly 297 mm. Converting it to 11.69291339 in would be a rounded copy that can land on another pixel.

The ratio is an exact fraction, taken from the raster size with px shown, otherwise from the authored sides. An edit in px first takes a physical ratio again from the raster size. The other side is always calculated from the stored fraction, so repeated edits do not drift.

`edited` compares width, height, unit, DPI and background with `base`. The displayed name is the base's name, "*name*, edited" after a change, or "Custom size" without a base.

### 4.1 Field text

Formatting values introduces one hazard: if the field were bound directly to the formatted number, typing `1.0` on the way to `1.05` would be rewritten to `1` mid-typing. A value is shown in full in the unit it was entered in, and rounded when it is converted. Each size field therefore keeps its own text. Typing updates the text and the draft. The text is rebuilt from the draft only when something else changes it (preset, unit, swap, the locked partner) or when the field loses focus. Losing focus changes the text only, never the kept value.

## 5. Conversion and validation

```ts
// Pixels per unit is dpi × num / den, kept as whole numbers: 1 in = 25.4 mm.
const PER_UNIT = { in: [1n, 1n], cm: [100n, 254n], mm: [10n, 254n] } as const
const DECIMALS = 8

// The value as a whole number of 0.00000001 steps, or null when it has more
// decimals than that. toFixed is exact enough to tell the two apart.
scaled(value: number): bigint | null

// Nearest whole number, exact halves up.
divRound(a: bigint, b: bigint): bigint = (2n * a + b) / (2n * b)

toPx(value, unit, dpi) = Number(divRound(scaled(value) * scaled(dpi) * num, den * 10n ** 16n))
fromPx(px, unit, dpi)  = Number(divRound(BigInt(px) * den * 10n ** 16n, num * scaled(dpi))) / 10 ** 8
```

Working on the decimal digits avoids both problems of floating point here: exact halves that end up slightly below .5, and a tolerance that lifts values that are really below it. The earlier fixed tolerance is dropped.

Precision limits make this safe. Values above one million are refused as too large before conversion, so an accepted value has at most 15 significant digits, which a JavaScript number reproduces exactly. Values with more than 8 decimals are refused, not shortened.

Checked during the revision with a script using this formula:

| Check | Cases | Errors |
|---|---|---|
| px → unit → px for 1 to 4096 px, 14 DPI values including fractional, 3 units | 172,032 | 0 |
| Exact halves, plus 0.00000001 below and above, 9 DPI values | 32,242 halves | 0 |

`BigInt` is available in every supported browser and needs no dependency. The work is a few operations per edit.

`inspect` keeps its result shape and adds the field at fault:

```ts
type Field = 'width' | 'height' | 'dpi'
interface Inspection {
  width: number; height: number; count: number; mib: number
  error: string
  field: Field | null
}
```

Checks run in this order:

| Order | Check | Message |
|---|---|---|
| 1 | DPI is a number from 1 to 2400 | "Enter a DPI from 1 to 2400." |
| 2 | Size is a number | "Enter a width." |
| 3 | Size is not above one million (infinity included) | As in 7 |
| 4 | Size and DPI have at most 8 decimals | "Use at most 8 decimal places for width." |
| 5 | px values are whole | "Width in pixels must be a whole number." |
| 6 | At least 1 px after conversion | "Width must be at least 1 px." |
| 7 | At most `MAX_DIMENSION` after conversion | "Width is over the maximum of 4096 px. Reduce the size or DPI." |

The project name is checked separately, after these. The range check runs before anything reaches the engine, and the engine repeats its own validation. `validateDocument` is unchanged, so old files with unusual DPI still open.

Four separate ideas stay separate: document pixels (`width`, `height`), print size (derived, display only), DPI (metadata), and screen scaling (zoom and device pixel ratio, which F002 keeps out of the document).

## 6. Preset data model and storage

### 6.1 Model

```ts
export interface PresetSettings {
  width: number
  height: number
  unit: Unit          // unit of width, and of height unless heightUnit is set
  heightUnit?: Unit   // only when the sides were entered in different units
  view?: Unit         // unit the user was looking at, when it differs from unit
  dpi: number
  background: string
}
export interface Preset extends PresetSettings { id: string; name: string; category: Category }
```

`width`, `height` and their units are authoritative and are stored exactly as entered. `view` only decides what the fields show when the preset is opened. The optional fields are absent in earlier presets, which keep their meaning.

Built-in ids keep their existing values, now written out instead of built from the name, so the B4 preset can be renamed and keep `Comic & Manga/Manga manuscript · B4`. A built-in entry may carry a `note`; B4 uses it for the draft explanation, shown where the comic hint appears today. Saved presets keep random UUIDs. Saved entries may carry an optional `v`; absent means 1.

### 6.2 Database

A separate database, `inkspace-presets`, version 1, opened with the existing Dexie dependency:

| Store | Key | Content |
|---|---|---|
| `presets` | automatic number; index `position` | `{ position, value }`; `value` is the entry exactly as saved or moved, readable or not |
| `meta` | `key` | One row `moved`: the exact earlier text, and whether it was damaged |

Why not a new store in `inkspace-local`: adding a store raises that database's version. Dexie then closes the connection in every tab still running the earlier version, which could no longer save drawings, and an earlier build would meet a database newer than itself. The upgrade could also be blocked by an open tab and hold up the project library. A separate database has none of these effects, a preset failure cannot touch projects, and F004 stays free to rework project storage.

### 6.3 Changes

```ts
export type Refusal = 'missing' | 'changed' | 'duplicate' | 'limit' | 'name' | 'storage'
export type ChangeResult =
  | { ok: true; saved: Preset[]; preset: Preset | null }
  | { ok: false; reason: Refusal; message: string; saved: Preset[] | null }

// changed: another tab committed a change. blocked: opening waits for another tab.
createPresetStore(hooks: { changed(): void; blocked(): void }): PresetStore

export interface PresetStore {
  read(): Promise<{ saved: Preset[] | null; problem: string }> // null: not known
  add(name, settings, category): Promise<ChangeResult>
  rename(seen: Preset, name): Promise<ChangeResult>
  update(seen: Preset, settings): Promise<ChangeResult>
  remove(seen: Preset): Promise<ChangeResult>
  close(): Promise<void>          // after running changes have finished
}
```

Each change is one read-write transaction over both stores:

```ts
await db.transaction('rw', db.presets, db.meta, async () => {
  await moveEarlierPresets()              // does nothing once marked
  const rows = await db.presets.orderBy('position').toArray()
  plan = planChange(rows, change)         // pure: a refusal, or rows to write
  await write(plan)
})
// Reached only after the commit.
channel?.postMessage('changed')
```

- **Serialization.** IndexedDB never runs two read-write transactions with overlapping stores at the same time, in any number of tabs. Reading, checking and writing in one transaction is therefore atomic. No locks, pauses or timeouts are needed.
- **Success.** The promise resolves on the transaction's `complete` event. An abort or quota error rejects it, nothing is stored, and the caller gets `storage` with a message.
- **Conflicts.** `seen` is the preset as the user saw it. `rename` compares and changes only the name; `update` only the settings; `remove` compares both and succeeds if the preset is already gone. That gives the table in spec §8.3.
- **Order.** A new preset gets a position before the first. Changes write only their own row, so unreadable entries are never touched. Known entries keep extra fields.
- **Reading entries.** An entry is unreadable if a field is missing or invalid, its id repeats, or `v` is above 1. An unknown category is shown as "Custom". Presets over the canvas limit are readable.
- **Names** are normalized (NFC, trimmed, single spaces) and compared in lower case, inside the transaction.
- **Other tabs.** A `BroadcastChannel` message after the commit makes open dialogs read again. It carries no data. Without the API, a dialog is still safe, only not refreshed until its next action or opening.
- **Blocked or closed.** If the open is blocked, the dialog says that other Inkspace tabs should be closed; the open continues when they are. If a later version upgrades the database, this connection closes itself and further changes report that the page must be reloaded. Dexie would reopen the newer database without an error, so the store compares the database's version with its own before every transaction.

### 6.4 Moving earlier presets

`moveEarlierPresets` runs inside the same transaction as the first read or change:

1. If the `moved` row exists, stop.
2. Read `ink-saved-presets` from `localStorage`. If reading fails, stop without a mark, so a later attempt can succeed.
3. Turn a valid list into one row per entry, in order, readable or not. Anything else counts as damaged and gives no rows.
4. Write the rows and the `moved` row, which holds the exact text.

The rows and the mark commit together, so an interruption leaves neither. Two tabs starting together run one after the other, and the second finds the mark. The old key is never written or removed. It is a leftover, not a second source: after the mark exists it is never read again, so an earlier version's tab cannot affect the database.

### 6.5 Recent

Recent stays in `localStorage` with its key, its limit of eight and its duplicate rule. It is updated after the main change has committed, and its result is reported separately. Renaming or deleting a preset updates matching entries. Updating settings does not, because Recent records what was created. A damaged list is replaced, because it is only a convenience.

### Diagram 2 — Preset selection and persistence

```mermaid
sequenceDiagram
  actor Artist
  participant Dialog as NewCanvas
  participant Store as preset-store
  participant DB as inkspace-presets
  participant Old as localStorage
  participant Other as Other tab
  Dialog->>Store: read()
  Store->>DB: begin read-write transaction
  opt Not moved yet
    Store->>Old: read earlier text
    Store->>DB: add entries and moved mark
  end
  Store->>DB: read rows
  DB-->>Store: committed
  Store-->>Dialog: readable presets, problem text
  Artist->>Dialog: choose, edit, then Save, Update, Rename or Delete
  Dialog->>Store: change, with the preset as seen
  Store->>DB: begin read-write transaction
  Other->>DB: begin read-write transaction (waits)
  Store->>DB: read rows, check conflicts
  alt Missing, changed or duplicate
    Store-->>Dialog: refused, with current list
  else Allowed
    Store->>DB: write own row
    alt Abort or quota error
      DB-->>Store: rolled back
      Store-->>Dialog: refused, nothing stored
    else Committed
      DB-->>Store: complete
      Store-->>Dialog: saved, then Recent updated
      Store->>Other: changed, read again
    end
  end
  DB->>Other: transaction starts on the new state
```

## 7. Document metadata and background

No new metadata. The existing `DocumentMeta` (`width`, `height`, `dpi`, `background`) covers everything the feature needs, and the project file stays at version 1. The unit and preset name describe how the canvas was chosen, not what it is.

The background stays document metadata. The first layer is an empty transparent raster. The renderer fills the background while compositing, on screen, in previews and in exports; for transparent documents CSS draws the checkerboard. Erasing therefore reveals the background, and a later feature can change it without touching layers.

## 8. Memory estimation and allocation

```ts
// engine.ts — like checkCapacity for a new canvas, but reports instead of throwing.
estimateNew(size: { width: number; height: number }): CapacityEstimate {
  return this.rasters.estimate({ kind: 'new', next: { ...size, layers: 1 } })
}
```

The dialog calls it only with valid pixel sizes, and again whenever the size or raster memory changes. If the engine is missing, no estimate is shown and submission gives the existing message. The message reads: "Needs about 103 MiB with the open project loaded. The limit here is 64 MiB. Choose a smaller size."

**Following memory changes.** The raster factory reports when live or display bytes change. The engine passes this on as `onMemoryChange`, at most once per microtask, and `studio.ts` turns it into a counter that only the dialog reads. It is deliberately not a session change: session changes redraw panels, panels create preview rasters, and that would loop. A preview raster created and released within one step causes no visible change.

**Static validity and device memory are different questions.** Every built-in preset is valid, yet Large square (4096 × 4096, peak at least 192 MiB) is refused on a device with a 64 MiB budget.

### Diagram 3 — Conversion, memory check and allocation

```mermaid
flowchart LR
  A["Entered value + unit + DPI"] --> B["toPx, rounded once per side"]
  B --> C["1 to 4096 whole px"]
  C --> D["b = width × height × 4"]
  D --> E["peak = live + 3b"]
  U["Raster memory changed"] --> E
  E --> F{"peak ≤ budget"}
  F -- No --> X["Refused, nothing allocated"]
  F -- Yes --> G["checkCapacity on submit"]
  G --> H["engine.open repeats the check"]
  H --> I["Allocate one raster, probe one pixel"]
  I -- Fails --> Y["Release, keep previous document"]
  I -- Works --> J["Attach renderer, swap documents, release old rasters"]
```

Three checks use one formula: the dialog (guidance), `create` (before anything is built) and `engine.open` (before allocation, authoritative). All F002 protections stay: budget, device reduction, allocation probe, release on failure.

## 9. Failed or cancelled creation

F002 already swaps documents only after the new one is complete. F003 only adds what the dialog shows.

### Diagram 4 — Failure and rollback

```mermaid
sequenceDiagram
  participant D as Dialog instance
  participant A as App.create
  participant R as openRequests
  participant E as Engine
  participant S as Local storage
  D->>A: create(request)
  A->>R: start
  R-->>D: handle owned by this dialog
  A->>E: wait until idle, checkCapacity
  A->>S: save the previous project if unsaved
  A->>E: open(new document, onCommitted)
  E->>E: allocate, draw, attach
  alt Dismissed or superseded before the swap
    D->>R: handle.cancel()
    R->>E: cancelPendingOpen, rasters released
    R-->>D: cancelled, no trace
  else Any step fails before the swap
    E->>E: release new rasters, keep previous document
    R-->>D: failed, dialog and values stay
  else Commit boundary
    E->>E: swap documents
    E->>R: onCommitted, cancel() now returns false
    A->>A: tab, title, close dialog
    A->>S: first save (first record of the project)
    A->>S: Recent (failure only reported)
    opt First save fails
      S-->>A: document stays open, "Save failed"
    end
  end
```

The project record is written only after the boundary, so a failed or cancelled creation cannot leave an orphan.

| Failure | Shown as | State |
|---|---|---|
| Invalid value | Footer message, field marked | Nothing submitted |
| Over budget | Footer message | Nothing built |
| Previous project cannot be saved | Footer message | Previous project open and unsaved |
| Allocation or renderer failure | Footer message | Previous project unchanged |
| Preset change refused or aborted | Message in the preset dialog, or footer when loading | Last committed list shown |
| Preset saved, Recent failed | "Preset saved. The recent list could not be updated." | Preset kept |
| Error after the commit boundary | Existing notice or save status | New document open |
| Cancelled or superseded | Dialog closes, or the newer request continues | Previous project unchanged |

## 10. Interface

This is a refinement of a dialog that already fits the product: a tool for completing a task, where precision matters more than novelty. Layout, tokens, fonts, icons and the shared dropdown stay. No new surface, card, gradient, shadow or badge is added.

| Change | Detail |
|---|---|
| Print size | One line in the preview details: "338.67 × 211.67 mm at 96 DPI". With px selected it is calculated from whole pixels, in mm; otherwise it is the authored size. The preview's fixed height already has room |
| Edited preset | The mobile Presets button shows "A4, edited". In the list, no row is marked as selected, as today |
| Save preset | Same footer button. When the settings came from a saved preset and changed, its small dialog offers "Update 'Ink page'" above the name field, and the submit button reads "Save as new" |
| Messages | One footer area, priority as in FR-UI-02. Its height is reserved for the longest message at each breakpoint |
| Field errors | `aria-invalid`, plus `aria-describedby` pointing to the footer message; the border uses `--error` without changing width |
| B4 draft | Name "Manga draft · B4", and a note in the place of the existing comic hint |
| Loading presets | The built-in list is usable at once; the Saved Presets list stays blank until the first read finishes, without a spinner or a false "empty" message |
| Search | Visually hidden status with the number of results |

Accessibility: tab order, initial focus and focus restoration stay as tested. After a preset is saved, renamed, updated or deleted, focus goes to the Save preset button on desktop and to the Presets button on mobile. An alert is announced when its text changes, not on each key press.

Responsive behaviour: the 760 px breakpoint, full-height sheet and visual-viewport handling stay. Coarse pointers already get 44 px controls through `--control`; the design adds no smaller targets.

During implementation, use `impeccable` before editing the component and read its craft reference then.

## 11. Compatibility

| Data | Approach |
|---|---|
| `.inkproj` and `inkspace-local` | Unchanged, including the database version; the frozen F002 baseline fixture must still pass |
| Saved presets | Moved once into `inkspace-presets`; the old key stays as it was |
| Recent | Same key and shape, optional fields added |
| An older tab still open | Keeps saving drawings. Presets it saves after the move stay in the old key and are not shown |
| Returning to an earlier build | It finds its own presets unchanged in the old key |
| Future incompatible entries | Marked with `v`; hidden but kept by this version |
| Built-in ids | Unchanged for the remaining 37 |

## 12. Technical decisions

| ID | Decision | Alternatives considered |
|---|---|---|
| TD-1 | Keep each side as entered, with its unit, and derive the rest | One unit for both sides: editing one side rounds the other. Always store pixels: loses 210 mm. Save the displayed value: 0.3 mm at 127 DPI loses a pixel |
| TD-2 | Pure functions for dialog state | A Pinia store: state should end with the dialog. Leaving it in the component: not testable in Node |
| TD-3 (DA-2) | A small IndexedDB database for presets | A store in `inkspace-local`: its upgrade disconnects older tabs from project saving. `localStorage` with locks: no transactional guarantee, writes were lost in testing |
| TD-4 (DA-1) | Adjust four presets, remove two | Raise the 4096 px limit: changes file validation, memory use and older builds; belongs to F029 |
| TD-5 (DA-3) | No new project metadata | Store unit and preset: a format change for a cosmetic benefit; F004 can revisit |
| TD-6 | Reuse the F002 estimate through a read-only method | Calculate in the dialog: two formulas would drift apart |
| TD-7 | A handle per request | A shared flag: cannot tell two dialogs apart. An abort signal through engine and storage: more change for the same result |
| TD-8 | Exact decimal arithmetic with `BigInt` | A rounding tolerance: wrong just below a half. A decimal library: a dependency for one formula |
| TD-9 | A separate memory-change callback | Reusing session changes: redraw loop. Polling: wasteful and late |

## 13. Testing strategy

### 13.1 Levels

| Level | File | Covers |
|---|---|---|
| Unit | `src/editor/canvas.test.ts` (extended) | Catalog and ids, exact halves and neighbours, fractional DPI, precision, limits, messages |
| Unit | `src/editor/canvas-draft.test.ts` (new) | Authored, displayed and raster size; unit switching, DPI, ratio, orientation, edited state |
| Unit | `src/lib/canvas-presets.test.ts` (new) | Rules and conflicts, unreadable entries, names, limit, moving earlier data, Recent |
| Unit | `src/lib/open-requests.test.ts` (extended) | Handle ownership, cancellation in every phase, commit boundary, supersession |
| Unit | `src/editor/model.test.ts`, `raster.test.ts`, `engine.lifecycle.test.ts` (extended) | New-document defaults, `estimateNew`, commit and memory callbacks, refused and failed creation, raster counts |
| Browser | `tests/canvas.spec.ts` (extended) | Complete flows on Chromium, Firefox and WebKit |
| Browser | `tests/presets.spec.ts` (new) | Real transactions: overlap, moving, interruption, aborts, quota, unavailable and blocked database, stale views, on three browsers |
| Visual | `tests/visual.spec.ts` (unchanged code) | `1440-new`, `390-new` |

Memory limits are tested with an injected budget: `deviceMemory` set to 0.25 gives 64 MiB, as in `engine.spec.ts`. Allocation failure is tested by making `getContext` return `null` for one specific canvas size. No test tries to exhaust real memory, and F029's capacity work is not a gate.

**Preset transactions** are tested in real browsers, because Vitest runs in Node without IndexedDB and no new dependency is added. The rules themselves are pure and tested in Node.

- *Overlap:* the test holds a read-write transaction open, two pages press Save, and only then the transaction ends. Both presets must exist. The same method covers two pages moving earlier presets, and conflicting changes from an out-of-date view.
- *Interruption:* the browser's `IDBObjectStore` methods are made to fail or abort at a chosen write, then restored.
- *Failures:* quota errors, a refused open and a blocked open are injected for `inkspace-presets` only.

### 13.2 Existing assertions that change

| Test | Change | Reason |
|---|---|---|
| `canvas.test.ts`, "keeps oversize choices in the catalog…" | Becomes "every built-in preset can be created"; the limit is asserted with explicit sizes | DA-1 replaces the old rule |
| `canvas.spec.ts`, "search, comic guidance, invalid settings…" | The Long webtoon step types 800 × 10000 instead; the same error and disabled Create are asserted | DA-1 removes the preset |

All other assertions stay.

## 14. Documentation and diagrams to update during implementation

| File | Change |
|---|---|
| [`docs/flows/01-user-journey.json`](../../docs/flows/01-user-journey.json) and its SVG | "New canvas" step: "1280 × 800" becomes "Preset or custom size" |
| [`docs/flows/README.md`](../../docs/flows/README.md) | Source note for canvas creation and preset storage |
| [`frontend/STUDIO.md`](../../frontend/STUDIO.md) | "Creating a canvas": large presets, updating presets, cancel, print size, memory message |
| [`docs/tasks.md`](../../docs/tasks.md) | F029: restore 5K, Long webtoon and a 600 DPI B4 manuscript when canvases above 4096 px are supported. F003: marked complete only after the gates in the plan |
| [`CLAUDE.md`](../../CLAUDE.md) | One row in the spec table for `presets` |

`docs/architecture/system.json` shows IndexedDB as one box, which stays accurate. The database diagram covers PostgreSQL only. Flows 02 to 07 do not change.
