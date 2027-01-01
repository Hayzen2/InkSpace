# F006 — Multi-Document Workspace: Specification

| Field | Value |
|---|---|
| Feature | F006 — Multi-Document Workspace (original F009) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Suggested branch | `feat/006-multi-document-workspace` |
| Status | Approved on 2026-12-27: decisions D1 to D13 and E1 to E6, with the clarifications in §17.3. Implementation was authorized separately on the same day (G4) and is recorded in [verification-log.md](verification-log.md) |
| Audit | 2026-12-27, `main` at `c73275d` (F005 merged, clean tree) |

"F002", "F004" or "F005" with a requirement number means the specification of that feature. Those rules stay in force and are not repeated here, unless §13 says that one changes.

## 1. Overview and objectives

Inkspace shows document tabs, but holds only one document. A tab is a name. Choosing it reads the project from storage again, and the undo steps, zoom and active layer are gone.

F006 makes every tab a real, independent document that stays open until the user closes it.

Objectives:

1. Switching keeps everything: artwork, undo and redo, active layer, zoom and position.
2. Switching between documents in memory needs no reading, decoding or allocation.
3. No save, undo, stroke or late result ever reaches the wrong document.
4. All open documents share one memory budget. What does not fit is refused with a reason; no artwork, unsaved work or undo step is given up for it.
5. Work is discarded or replaced only after a decision about a named document, also when another browser tab changed the project.

## 2. Current implementation

### 2.1 What exists and is reused

| Part | Where | State |
|---|---|---|
| Atomic opening, generations, stroke and undo safety | [`drawing-engine.ts`](../../frontend/src/editor/engine/drawing-engine.ts) | Complete, for one document |
| Layers and metadata, separate from the renderer | [`document-state.ts`](../../frontend/src/editor/document/document-state.ts) | Complete, can exist several times |
| Counted rasters with one budget | [`raster-factory.ts`](../../frontend/src/editor/raster/raster-factory.ts), [`memory-budget.ts`](../../frontend/src/editor/raster/memory-budget.ts) | Complete. Already counts everything one factory made |
| Showing another document without a blank frame | [`renderer.ts`](../../frontend/src/editor/rendering/renderer.ts), `attach` | Complete |
| Latest request wins, cancelling | [`open-requests.ts`](../../frontend/src/session/documents/open-requests.ts) | Complete |
| Write order per project | [`save-queue.ts`](../../frontend/src/session/saving/save-queue.ts) | Complete, already for several projects |
| Link between a document and its stored revision | [`document-binding.ts`](../../frontend/src/session/documents/document-binding.ts) | Complete, one object per opened document |
| Autosave, copy after a conflict, thumbnail repair | [`autosave.ts`](../../frontend/src/session/saving/autosave.ts), [`save-as-copy.ts`](../../frontend/src/session/saving/save-as-copy.ts), [`thumbnail-repair.ts`](../../frontend/src/session/saving/thumbnail-repair.ts) | Complete. They get their document from outside |
| The question before unsaved work is lost | [`leave-document.ts`](../../frontend/src/session/documents/leave-document.ts) | Complete, for the one open document |
| Brush, Rust/WASM and Canvas 2D | [`wasm-brush.ts`](../../frontend/src/editor/brush/wasm-brush.ts), [`canvas-brush.ts`](../../frontend/src/editor/brush/canvas-brush.ts) | Complete. Keeps no document state |

**Simulated:** the tabs themselves. `use-documents.ts` holds a list of ids and names. Only one entry has a document behind it.

### 2.2 What a switch does today

The open document is saved if it has changes, even with autosave off. The other project is read, unpacked, checked and decoded into new rasters. Then the previous rasters and all undo steps are released, the top layer becomes active and the canvas is fitted. Going to the library releases nothing: the last document stays in memory, but it can only be reached again by opening it from storage.

### 2.3 Confirmed gaps

Reproduced on 2026-12-27 with a production build of `c73275d` in Chromium, Firefox and WebKit, with the same result in all three, unless marked *code* (read from the source) or *Chromium*.

| Gap | Kind | Evidence |
|---|---|---|
| **G1** Switching loses undo and redo | Missing | Undo was available in A, and unavailable after switching away and back |
| **G2** Switching resets the view | Missing | Zoom 53 % became 83 % |
| **G3** Switching resets the active layer | Missing | *Layer 1* was active, afterwards *Layer 2* |
| **G4** Switching to an unchanged document repeats all work | Missing | 1 file read, 4 image decodes, 5 canvases and 3 image encodes for a 1280 × 800 document with two layers |
| **G5** Switching and closing save although autosave is off | Defect | One write each, without a question |
| **G6** A failed save blocks looking at another document | Limitation | With storage full, choosing another tab opened *Changes not saved* |
| **G7** Closing the active tab shows the first tab, not the neighbour | Defect | A, B, C open and C closed: A was shown |
| **G8** The keyboard focus is lost after closing a tab | Defect | The focus was on `BODY` |
| **G9** A tab does not show unsaved work or a problem | Missing | The tab strip contained names only |
| **G10** There is no way back from the library to the open document | Missing | The header offers Home and Library |
| **G11** After the window gets narrower, the active tab can be out of view | Defect, *Chromium* | Eight tabs, 1440 px reduced to 390 px |
| **G12** After closing the last tab, its rasters and undo steps stay in memory | Defect, *code* | `releaseDocument` does not reach the engine |
| **G13** `Renderer.attach(null)` keeps counting the display canvas | Defect, *code* | `setDisplayBytes` is only called with a document. No user sees this today |

**Checked, not a defect.** Pointer input, brush and late results cannot reach a wrong document today, because there is only one. This protection must be kept when there are several.

### 2.4 UX review

The tab strip was reviewed with Impeccable's guidance for tools, from screenshots with eight tabs at 1440 px (light), 768 px and 390 px (dark). It is calm, the active tab is clear, and controls are 44 px on small screens. No redesign is needed. Findings: G8, G9 and G11, and that at 390 px only about one tab fits into the strip, so finding one of eight documents means a lot of swiping (FR-TAB-05).

### 2.5 The *Resize canvas* follow-up

The backlog lists under F007 that *Resize canvas* loses its values after *Stay*. **Reproduced** on 2026-12-27 with `c73275d` in all three browsers: with a failing save, 701 × 503 was entered, and *Keep drawing* closed the form. Opened again, it showed the size of the document. The cause is that *Keep drawing* closes every open dialog (`use-leaving.ts`). After a failed allocation the form stays open and keeps its values.

F006 removes this question from resizing (FR-SWI-07), so the reported path should no longer exist. That is an expectation, not a result. The note stays open until AC-66 has passed in the finished feature, and closing it needs approval (T13).

## 3. Scope

**In scope:** the gaps above; ownership of document state; switching, closing and saving with several documents; one memory budget for all of them; library integration; tests and documentation.

**Out of scope**

| Item | Owner |
|---|---|
| **Suspending inactive documents**: compressing, releasing and restoring their pixels | F029 (§16.2) |
| Canvas rotation, mirroring, navigator changes, other work on *Resize canvas* | F007 |
| Checkpoints, crash recovery, reopening the documents of the last visit | F008 |
| Pointer handling and tablets | F009 |
| Undo for layer operations, limits for the memory of undo steps, saved undo history | F014 |
| Cloud projects and synchronization | F020 to F022 |
| Configurable shortcuts, panel layout | F024 |
| Tiles, workers, GPU, calibration of the budget, large-canvas measurements | F029 |
| Several windows, split view, drawing in several documents at once, collaboration, animation, a new file format | Not in the backlog |
| Reordering tabs, closing with the middle button, *Close others* | Not in the backlog (D11) |

No change to file format, database, backend, Rust or Docker, and no new dependency.

## 4. User stories

| ID | Story |
|---|---|
| US-01 | As an artist, I switch between two drawings and continue exactly where I was, with my undo steps. |
| US-02 | As an artist, I look something up in another project while the first one is still saving. |
| US-03 | As an artist, I see which of my open documents has unsaved work or a problem. |
| US-04 | As an artist, I close one document without any risk to the others. |
| US-05 | As an artist with autosave off, I decide myself whether to save or discard when I close. |
| US-06 | As an artist, I visit the library and return to my drawing without losing anything. |
| US-07 | As an artist with large canvases, I am told when memory does not suffice and what I can close, instead of losing something. |
| US-08 | As an artist who works in two browser tabs, I decide myself what happens when a project was changed or deleted in the other one. |
| US-09 | As an artist using a keyboard, a screen reader or touch, I can do all of this. |

## 5. Functional requirements

Words used below:

- An open document is **active** (on the canvas) or **inactive**. Both keep all pixels and undo steps in memory.
- It is **unsaved** when it has changes that are not confirmed as stored.
- It is **safe to close** when it is not unsaved, no save of it is requested, running or without an answer, its stored project was not changed or deleted elsewhere as far as is known, and it is not marked as possibly damaged.
- **Changed elsewhere** and **deleted elsewhere** mean: storage itself reported another revision than the document knows, or no project. A message from another tab alone never sets them.

### 5.1 Open documents (FR-DOC)

- **FR-DOC-01.** One list, the workspace, says which documents are open, in which order, and which is active. Tabs, library, dialogs and engine follow it. No other module decides this.
- **FR-DOC-02.** Each tab has a key of its own that stays for as long as the tab exists. Each document opened in it has a session identity of its own that is never used twice (§5.7).
- **FR-DOC-03.** A project is open at most once in a browser tab. Opening it again activates its document. Projects with equal names and different ids are independent.
- **FR-DOC-04.** At most one document is active. In the studio one always is. In the library the active document stays as it is, without work.
- **FR-DOC-05.** A new canvas, a sample, an imported file, a resized copy and a project opened as a copy each become a new open document with its own project id. A project from the library, including a recovered one, keeps its id. *(Since F007, resizing changes the open document in place. There is no resized copy.)*
- **FR-DOC-06.** Opening or creating a document leaves all others open and unchanged. It neither waits for their saves nor asks about them.
- **FR-DOC-07.** The app starts without open documents. There is no fixed limit for their number; memory sets it.

### 5.2 Tabs (FR-TAB)

- **FR-TAB-01.** Every open document has one tab. New tabs are added at the end. *Save as a copy* and *Open the newer version* keep the place.
- **FR-TAB-02.** A tab shows the title, whether it is active, and one of three markers: none; unsaved; needs attention (changed or deleted elsewhere, failed save, storage without an answer, possible damage).
- **FR-TAB-03.** Long titles are shortened, with the full title as tooltip. Equal titles are shown as they are. Assistive technology also gets the position and the state, for example "2 of 5, unsaved changes".
- **FR-TAB-04.** The active tab is brought into view after opening, switching, closing and a change of the window size. The strip scrolls horizontally.
- **FR-TAB-05.** With two or more open documents, the studio menu lists all of them with title and state. Choosing one activates it.
- **FR-TAB-06.** The titles form one stop for the Tab key. Arrow keys, Home and End move between them without switching, Enter and Space activate, Delete closes. The close button of the focused tab is the next stop.
- **FR-TAB-07.** After closing, the focus is on the title of the active tab, or on *New canvas* in the library after the last one. After a cancelled close, it is back where the close was started.

### 5.3 Independent state (FR-STA)

- **FR-STA-01.** Each open document has its own: size, DPI, background and title; layers with their properties and pixels; active layer; undo and redo steps; content revision; stored revision; unsaved state, save status and conflict; damage warning; zoom and position; mock cloud status.
- **FR-STA-02.** A document is fitted when it is shown for the first time. After that, switching brings back its own zoom and position.
- **FR-STA-03.** Tool, brush settings, color, panels, inspector, canvas mode, theme and preferences are shared by all documents and do not change on a switch.
- **FR-STA-04.** Switching is not a change. It alters no pixel, document, date or undo step.

Canvas rotation and an automatic fitting mode do not exist yet (F007). The full table is in design §4.

### 5.4 Switching (FR-SWI)

- **FR-SWI-01.** A switch ends a running stroke in its own document, waits for a running undo or redo, checks that it is still the latest choice, and then changes canvas, title, panels and view in one step.
- **FR-SWI-02.** Switching reads no project file, unpacks, encodes and decodes nothing, creates no layer raster, and is never refused because of the memory budget. A real failure of the renderer or an allocation can still happen; then FR-DRW-08 brings the previous document back.
- **FR-SWI-03.** The latest choice wins (F002 FR-INT-06). An older one stops, releases what it allocated and never becomes visible.
- **FR-SWI-04.** Choosing the active tab cancels a pending opening. Otherwise it does nothing.
- **FR-SWI-05.** Until a document that is being opened is ready, the previous one stays active, visible and marked as such. It cannot be edited while layers are being decoded, as today. If an activation fails, is cancelled or is replaced, the previous document stays active and complete, and its picture is on the canvas.
- **FR-SWI-06.** With autosave on, a save of the document being left is requested right after the switch if it is unsaved. With autosave off, nothing is saved.
- **FR-SWI-07.** No storage state holds up switching, visiting the library, creating, resizing, importing or opening: neither a running save, a failure, a missing answer, a conflict nor a damage warning. None of these asks about another document. Saves of other projects never delay navigation. Only opening a project again after it was closed waits for the unresolved writes of that same project, with the limits and messages of F004.
- **FR-SWI-08.** A dialog about a document acts on that document until it is closed.

### 5.5 Changes made elsewhere (FR-EXT)

- **FR-EXT-01.** The entry of an open project (not its file) is read once after its document was activated, and once after a message from another tab about it. While the page is hidden, this waits until it is visible. Messages about projects that are not open cause nothing in the studio.
- **FR-EXT-02.** The answer counts only if the document is still open in the same session with the same stored revision, and no save, rename or deletion of this project is waiting or running in this tab. A failed or silent read changes nothing; the next save compares anyway.
- **FR-EXT-03.** If storage reports another revision, the document is marked as changed elsewhere. If the project is gone, it is marked as deleted elsewhere. **Nothing else happens by itself**: artwork, undo and redo steps, title, view and tab stay, whether the document was unsaved or not.
- **FR-EXT-04.** The mark never changes the revision the document knows. So its saves stay refused, a newer project is never overwritten, and a deleted one never comes back (F004 FR-INT-04, 05). Automatic saving stops for this document only.
- **FR-EXT-05.** The document can still be drawn on, exported, downloaded and switched. Its status leads to a dialog that says what happened, whether there are unsaved changes here, and offers:

| Stored project | Choices |
|---|---|
| Changed elsewhere | *Save as a copy*, *Download project*, *Open the newer version*, *Keep drawing* |
| Deleted elsewhere | *Save as a copy*, *Download project*, *Close document*, *Keep drawing* |
| Either, and possibly damaged | The same without *Save as a copy* (F004 FR-INT-14) |

- **FR-EXT-06.** *Open the newer version* needs a confirmation that names what is lost: the undo steps, and the unsaved changes if there are any. The newer version is loaded completely before it takes the place of the document in the same tab. If loading fails, is cancelled or is refused, or if the document was changed since the confirmation, the document stays.
- **FR-EXT-07.** Choosing an open project in the library activates its document, also when it is marked. It never replaces it.

### 5.6 Undo and redo (FR-HIS)

- **FR-HIS-01.** Each document has its own undo and redo steps with today's limit of 12 strokes and today's clearing rules. Undo and redo act on the active document only. *(Since F007, the 12 steps are strokes, changes of the canvas, and changes of DPI and background.)*
- **FR-HIS-02.** They survive switching, visits to the library, saves, renames, *Save as a copy*, and changes made elsewhere.
- **FR-HIS-03.** Nothing done in one document adds, removes or clears a step of another. Steps are never removed to save memory.
- **FR-HIS-04.** Steps end only when the user closes the document, confirms *Open the newer version*, or leaves the page.
- **FR-HIS-05.** Restoring stays atomic (F002 FR-LIFE-07). Its result belongs to the document it was started in.

### 5.7 Identity and late results (FR-ISO)

A tab can keep its place while the document in it, or the project behind it, changes. So "same tab" or "same object" proves nothing.

- **FR-ISO-01.** Four identities are kept apart: **tab key** (place), **session** (one opening of one document), **binding** (the stored project and revision this session is linked to), and **content revision** (state of the artwork).
- **FR-ISO-02.** Every operation that ends later notes at its start the identities it depends on, and compares them after every wait and before its result has an effect:

| Operation | Compares before it takes effect |
|---|---|
| Save | Session and binding, to change status and stored revision. Content revision, to count as saved |
| Save as a copy | Session and binding, to take the new id. Content revision, to count as saved |
| Rename, delete from the library | Session, binding and stored revision; for deleting also content revision |
| Thumbnail repair | Session, binding, stored and content revision |
| Entry check (FR-EXT-02) | Session, binding, stored revision |
| Opening, *Open the newer version* | Request, and session, binding and content revision of the document it replaces |
| Undo, redo, brush write, recovery of a stroke | Session, layer, and the engine's generation |
| Frame, preview | The document that was attached when it was requested |
| PNG export, project download | Session. The content is the one at the moment of the user's choice |

- **FR-ISO-03.** A result that no longer fits is dropped. It changes no document, title, status, history or screen. If it stored something, the library shows it, and a failure of a document that was closed is reported as today (F004 FR-INT-13).
- **FR-ISO-04.** A project that is closed and opened again is a new session with a new binding. Nothing of the old session reaches it. Opening waits for the saves of this project that already run, as today.
- **FR-ISO-05.** When a session is replaced or takes a new project id, its timer, requested saves and thumbnail repair end. A write that already runs ends in the project it was started for.
- **FR-ISO-06.** An export belongs to the session it was started from, finishes after a switch, and stops when that session ends. It holds the document as it was when the user chose it, also if packing has to wait for its place (FR-SAV-07). Later changes are not in it. Choosing *Download project* again for the same content while the first one waits or is packed joins it, so repeated clicks add no work.

### 5.8 Saving (FR-SAV)

- **FR-SAV-01.** Autosave timer, content revision, unsaved state, status, stored revision and running write exist per document. The rules of F002 and F004 apply to each document by itself.
- **FR-SAV-02.** A save writes the content of the document it was requested for, under that document's project id, compared with that document's stored revision. This also holds for inactive documents, which do not become active for it.
- **FR-SAV-03.** A result changes only its own document. A notice about an inactive document names it.
- **FR-SAV-04.** A save has four stages: **request**, **preparation** (taking the snapshot, encoding changed layers, packing), **write request**, and **answer**. All writes of one project, including rename and deletion in this tab, take turns: the next one starts its preparation only after the one before has its answer.
- **FR-SAV-05.** Before its turn, a save is only a request without any copy of the artwork. Further changes join it. So a document has at most one request waiting and one snapshot in work.
- **FR-SAV-06.** A snapshot is taken in one step when no stroke or undo step is running. It holds artwork, title, project id, binding, session and content revision, and never changes afterwards. It is taken from the document of the request, with its latest content, and never from the document that happens to be active. If session or binding no longer fit when the turn comes, no snapshot is taken.
- **FR-SAV-07.** Across all documents, at most a set number of preparations run at the same time; **the default is one**. This covers automatic and manual saves, copies, project downloads, and the repacking done by a rename. Waiting ones follow in the order they were requested. This limits work, not the memory of the browser. Archives held by writes without an answer are counted on their own (FR-RAM-12).
- **FR-SAV-08.** The place is given back when the archive is complete, or preparation failed or was cancelled. It is never held while waiting for storage. A project that waits for its turn holds none.
- **FR-SAV-09.** A write without an answer is not repeated and counts as neither saved nor failed. While it lasts, no further archive is prepared for that project. When the answer arrives, changes made meanwhile are saved once, if a save was asked for. A failed save is tried again when the document is changed, left again, saved by hand, closed, or when the page is hidden. There is no hidden retry loop.
- **FR-SAV-10.** Inkspace adds no waiting between writes of different projects. The browser may: it runs writing transactions on the same data one after the other, so a blocked database can hold up all of them. Every document then shows its own state truthfully.
- **FR-SAV-11.** *Save as a copy* completes in its own document even if the user switched meanwhile, and keeps artwork, undo steps, tab and session. Requests for the old project end; requests made afterwards go to the copy.
- **FR-SAV-12.** When the page is hidden, a save is requested for all unsaved documents, if autosave is on. This is an attempt. Inkspace never says or assumes that it finishes before the browser ends the page.
- **FR-SAV-13.** The browser warns before the page is left while any document, active or not, is not safe to close, or any write has no answer.

### 5.9 Closing and reloading (FR-CLO)

- **FR-CLO-01.** A document that is safe to close closes at once, without a question, whether active or not.
- **FR-CLO-02.** If it is only unsaved and autosave is on, it is saved first and closes when this is confirmed. A question appears only if it could not be stored, or if storage has not answered 10 s after the write was requested. Until then, the closing can be cancelled.
- **FR-CLO-03.** If it is only unsaved and autosave is off, the question is *Save and close*, *Discard changes* or *Keep drawing*.
- **FR-CLO-04.** Otherwise the question names the document and the reason:

| Reason | Choices |
|---|---|
| Changed or deleted elsewhere, also without unsaved changes, because this state is no longer stored | *Save as a copy*, *Download project*, *Discard changes* (or *Close document*), *Keep drawing* |
| Save failed or storage unavailable | *Try again*, *Download project*, *Discard changes*, *Keep drawing* |
| No answer from storage | *Keep waiting*, *Download project*, *Close without waiting*, *Keep drawing*. Says that the save has started and may still succeed. Goes away by itself when the answer arrives |
| Possible damage | *Download project*, *Discard changes*, *Keep drawing* |

  If several reasons apply, the question names all of them. Possible damage limits the choices in every combination: no save, no *Try again* and no *Save as a copy* (F004 FR-INT-14, 15). Solving one reason never clears another.

- **FR-CLO-05.** A document is released only after its changes are stored or given up by a decision. The decision counts for the content revision and state it was made for. If one of them changed since, the question is asked again. *Keep drawing* leaves document, active document, order, view and undo as they were.
- **FR-CLO-06.** Closing ends requests whose write has not started. It neither cancels nor hides a write that has: that one ends in storage and is compared like any other. Inkspace never says that discarded or unanswered changes were saved, or that a started write was undone.
- **FR-CLO-07.** When the active document closes, the one to its right becomes active, or else the one to its left. It is shown before the closed one is released. If it cannot be shown, nothing closes, and the reason is given.
- **FR-CLO-08.** After the last document, the library opens.
- **FR-CLO-09.** Closing an inactive document that is safe to close does not disturb a pending opening. Any other close replaces an opening that has not finished.
- **FR-CLO-10.** Closing affects only its own document, its requests and its later results.
- **FR-CLO-11.** *Reload* inside Inkspace goes through all documents that are not safe to close, in tab order, with the questions above. *Save* choices are carried out at once. *Discard* choices are only noted, with the state they were made for.
- **FR-CLO-12.** Before the page reloads, all noted decisions are checked again in one step. A document that changed meanwhile, or became unsafe, is asked about again.
- **FR-CLO-13.** *Keep drawing* at any point stops the reload. All documents stay open with artwork, undo steps and unsaved changes, and all noted decisions are dropped. Saves that were already confirmed stay, and the text of the question says so.

### 5.10 Memory (FR-RAM)

F002 FR-MEM-01 to 07 stay, with the same provisional ceiling of 1 GiB and the same reduction by device memory, and with the exact meaning below.

- **FR-RAM-01.** There is one configurable budget for the whole workspace, not one per document. It covers the layers of all open documents, the display canvas, temporary rasters such as previews, exports and resized layers, rasters of an opening that is not finished, and the decoded image that an operation needs. *(Since F007, it also covers the pixels that a smaller canvas cut off and that are kept for undo.)*
- **FR-RAM-02.** Every open document stays completely in memory until it is closed. Nothing is compressed, released or reloaded because of memory, time or inactivity.
- **FR-RAM-03.** Estimates use everything in use now plus the highest need of the operation. The display counts with the size of the largest open document. So switching to it later never exceeds what was already checked.
- **FR-RAM-04.** New canvas, resized copy, new layer, duplicate and merge are refused if they do not fit, before anything is allocated (F002 FR-MEM-03). There is no way around this. *(Since F007, resizing and cropping in place take the place of the resized copy, with the same check.)*
- **FR-RAM-05.** Opening an existing project that does not fit **next to other open documents** is refused as well. F002's question (FR-MEM-04) appears only if **no other document is open**, so that a project that is too large by itself can still be opened. So at most one document can be in memory over the budget, and only alone.
- **FR-RAM-06.** A confirmation counts for this one opening. It switches off no check: allocations of the opening itself and every later one are still checked. While a document is open over the budget, nothing further can be opened or created, and no layer can be added. Drawing, undo, saving, export and closing stay possible (F002 FR-MEM-05).
- **FR-RAM-07.** *Open the newer version* counts both versions until the older one is released. It follows FR-RAM-05; the document it replaces does not count as another one. The question says that the document here is kept if opening fails.
- **FR-RAM-08.** A refusal says what is needed, what is available, and that closing other documents frees memory. It names the number of open documents and offers a way to their tabs. Inkspace closes none by itself.
- **FR-RAM-09.** The New canvas dialog shows its estimate against the memory that all open documents leave. It follows closing and opening without being reopened.
- **FR-RAM-10.** Closing releases layers, previews, encoded layers, undo steps and requests at once. Memory held by a running write is released with its answer. Without open documents, no layer raster exists and the display canvas holds no pixels.
- **FR-RAM-11.** Failed, refused, cancelled and replaced operations release everything they allocated, and leave the counted bytes as before.
- **FR-RAM-12.** Known memory beside rasters is counted separately: encoded layers, undo and redo steps, snapshots, archives in preparation or without an answer, and other data that is kept. An image that layer cache, undo steps and snapshot share is counted once. These figures have no limit in F006, and none is called the memory of the browser or its process.
- **FR-RAM-13.** Several open documents do not multiply temporary work: no copies of images that already exist, FR-SAV-05 and FR-SAV-07 for saving, one opening and one undo step at a time.

### 5.11 Drawing (FR-DRW)

- **FR-DRW-01.** There is one engine, one display canvas, one active input target and one set of input listeners, however many documents are open.
- **FR-DRW-02.** Showing a document cancels the pending frame and changed area of the previous one, sets the canvas size if it differs, and draws the whole picture before anything can be painted on the screen.
- **FR-DRW-03.** A stroke, an undo and a failed-stroke recovery stay with the document and layer they started on. A result for a document that is no longer open is dropped.
- **FR-DRW-04.** A switch releases captured pointers. A pointer that is still held down draws nothing in the new document until it is pressed again.
- **FR-DRW-05.** Inactive documents get no input and draw no frames. Only the library picture for their own save may be made.
- **FR-DRW-06.** Pointer positions are converted with the size and place of the active document.
- **FR-DRW-07.** Cached previews belong to a document. Layer ids do not identify a layer across documents, because copies share them.
- **FR-DRW-08.** If showing a document fails, the previous one is visible and usable again, and list, title and panels never changed.
- **FR-DRW-09.** The brush is shared. The separation of computing and writing, and the change to Canvas 2D after a failure, stay (F002 FR-BRU). A damage warning concerns only the document where it happened.

### 5.12 Library (FR-LBR)

- **FR-LBR-01.** Every project with an open document says "Open".
- **FR-LBR-02.** Opening such a project activates its document instead of reading its file.
- **FR-LBR-03.** Going to Home or the library keeps all documents and asks nothing. Unsaved changes are treated as in FR-SWI-06.
- **FR-LBR-04.** While documents are open, the header of Home and library offers *Studio*, which returns to the active document.
- **FR-LBR-05.** *Duplicate* and *Export* in the library use the last stored version, as today. If the open document has other content, the project dialog says so.
- **FR-LBR-06.** A thumbnail repair belongs to its session. It may finish after a switch, and stops when the document is changed, closed or replaced.

**Renaming an open project**

- **FR-LBR-07.** A rename takes its turn among the writes of the project (FR-SAV-04). It is compared with the revision that the user saw; a save of this tab that finished since does not make it outdated, if **own lineage** is proven: beginning with the revision the user saw, every later revision up to the stored one was confirmed to this tab as a write of the same project, and each replaced exactly the one before. One change from elsewhere in between breaks the lineage, whatever was saved after it. Because no snapshot exists before its turn (FR-SAV-05), no save can later store the previous title.
- **FR-LBR-08.** After a confirmed rename, the document takes title and new revision in one step, if it is the same session and binding, it knew exactly the revision the rename replaced, and it is not marked as changed or deleted elsewhere. Artwork, undo steps and unsaved state stay. With autosave off nothing further is written.
- **FR-LBR-09.** Otherwise title, revision and mark of the document stay. In particular, renaming the newer version never clears a conflict; its dialog then shows the new name of the stored project.
- **FR-LBR-10.** A refused, failed or cancelled rename changes neither document nor project. If its answer is missing, the project's saves wait, the document says so, and nothing is repeated. A late answer follows FR-LBR-08 and 09, and has no effect on a document that was closed or replaced since.
- **FR-LBR-11.** The title is right in storage as soon as the rename is confirmed. It does not depend on a later save, so a later save that fails changes nothing about it.

**Deleting an open project**

- **FR-LBR-12.** The question names the project, says whether it is open in this tab, and whether unsaved changes will be lost. This text follows the document while the question is open.
- **FR-LBR-13.** The confirmation counts for the stored revision that was shown and for session and content revision of the open document. Both are compared when the deletion takes its turn, directly before it starts. If one changed, nothing is deleted and the question is asked again. The only exception is a save of this tab with own lineage (FR-LBR-07), from the same session and binding, that stored exactly the confirmed content revision.
- **FR-LBR-14.** After a confirmed deletion, only the document of this project closes, and only if its session and content are still the confirmed ones. Otherwise it stays, is marked as deleted elsewhere, and offers FR-EXT-05. It also stays, with the same mark, if it is active and its neighbour cannot be shown (FR-CLO-07). The deletion itself is done and is reported as done.
- **FR-LBR-15.** If the deletion is refused or fails, the document stays. If its answer is missing, project and saves wait as in F005 and nothing is repeated. No save, requested before or after, brings the project back.
- **FR-LBR-16.** F005's protection against double clicks, outdated confirmations and late results stays.

### 5.13 Interface (FR-UX)

- **FR-UX-01.** Layout, fonts, colors, icons and components stay. The new markers lie in the existing padding of a tab, so nothing moves when they appear.
- **FR-UX-02.** The markers differ in shape as well as in color, and are not animated.
- **FR-UX-03.** Every painted frame shows canvas size, artwork, title and active tab of the same document. No blank, white or black frame appears between two documents.
- **FR-UX-04.** Everything works from 360 to 1920 px, in both themes and with reduced motion, with controls of at least 44 px on small screens. A switch is not animated.
- **FR-UX-05.** Tabs, menu list and questions work with keyboard and screen reader. State is available as text.

## 6. Non-functional requirements

- **NFR-01 Work of a switch.** Between stored documents: 0 file reads, 0 unpacks, 0 image decodes, 0 new layer rasters, 0 writes, at most 1 entry read, 1 whole-canvas drawing. Previews that were already made are not made again.
- **NFR-02 Repetition.** 50 switches leave rasters, canvases, listeners and pending frames as after the first round.
- **NFR-03 Release.** 20 times opening and closing leaves rasters, their bytes, and all figures of FR-RAM-12 as before.
- **NFR-04 Idle.** Without input, no document causes frames. There are no more autosave timers than unsaved documents.
- **NFR-05 Local.** Everything works offline and without a backend.
- **NFR-06 Feasible tests.** All checks run on the development machine with 16 GB RAM, with at most two Playwright workers. Memory limits are tested with injected small budgets. No test tries to exhaust memory, and none of F029's workloads is run.
- **NFR-07 Regression.** F001 to F005 behaviour stays, except §13. All existing suites pass, and tests change only as listed in D13.
- **NFR-08 Timings.** Switching times are recorded for a 1280 × 800 and an A4, 300 DPI document. They are information, not a pass criterion.
- **NFR-09 Structure.** The rules in `CLAUDE.md` hold. The engine imports nothing from Vue, `features/`, `session/` or `services/`. No second authority for open documents and no new cyclic import.

## 7. State ownership

| Owner | Owns |
|---|---|
| Workspace (one) | List and order of open documents, active document |
| Open document (one per tab) | Everything in FR-STA-01, its session and binding, its save request |
| Engine (one) | Display canvas, renderer, brush, raster budget, running stroke or undo step. It holds pixels of documents, but does not decide which are open |
| Save preparation (one) | Which preparation runs, and which wait |
| Page | Home, library or studio; open dialog; tool settings; preferences |
| Browser storage | Stored projects and their revisions |

What Vue shows about a document is derived from these owners.

## 8. Lifecycle and concurrency

### 8.1 Independent dimensions

| Dimension | Values |
|---|---|
| Life | opening → open → closed. *Open the newer version* starts a new session in the same tab |
| On screen | active, inactive |
| Edit (active only) | idle, drawing, restoring an undo step |
| Changes | stored, unsaved |
| Save | none, requested, preparing, writing, without an answer |
| Last save | succeeded, failed |
| Stored project | as known, changed elsewhere, deleted elsewhere |
| Integrity | good, possibly damaged |

They combine freely; drawing and undoing need an active document. An inactive, unsaved document with a running write that is also marked as changed elsewhere is valid.

### 8.2 What is possible when

| Operation | Active, idle | Active, drawing | Active, undoing | Inactive | Changed or deleted elsewhere | Possibly damaged |
|---|---|---|---|---|---|---|
| Draw, undo, edit layers | yes | F002 | F002 | no | as usual | as usual |
| Activate | nothing to do | nothing to do | nothing to do | at once | yes | yes |
| Save | yes | after the stroke | after the undo | yes | refused, leads to the choices | paused |
| Save as a copy | yes | after | after | yes | yes | no |
| Download project | yes | ends the stroke | after | yes | yes | yes |
| Export PNG | yes | ends the stroke | after | no | when active | when active |
| Open the newer version | – | – | – | – | if changed, after a confirmation | same |
| Close | at once or FR-CLO | ends the stroke | after | at once or FR-CLO | asks | asks |

### 8.3 Overlapping operations

| Pair | Result |
|---|---|
| Open and switch | The later one wins. The earlier one releases its rasters |
| Switch and draw | The stroke ends in its document and is one undo step there |
| Switch and undo or redo | The switch waits until the step is complete |
| Switch and save | Both go on. The result reaches the session that was saved |
| Save A and save B | One preparation at a time. The writes are independent in Inkspace, ordered by the browser |
| Save A without an answer, save B | B is prepared and requested. Whether it completes depends on the browser's storage |
| Close and save | A request ends. A running write is awaited for at most 10 s before a question |
| Close, reopen, old save finishes | Opening waits for the write. Its result does not touch the new session |
| Close and thumbnail repair | The repair stores nothing after the close |
| Rename and requested save | The rename takes its turn first or after. The save then takes a snapshot with the new title and revision |
| Rename and running save | The rename waits. It then works on what that save stored (FR-LBR-07) |
| Rename and conflict | The stored project is renamed if the user saw its current revision. The conflict stays |
| Rename and close | The rename ends in storage. The closed document is not affected |
| Delete and draw, save or change elsewhere | FR-LBR-13 before it starts, FR-LBR-14 after it ended |
| Save as a copy and switch | The copy completes in its session |
| Save as a copy and pending results of the original | They no longer fit the binding and are dropped |
| Save as a copy and close | Closing waits for the copy as for a save |
| Open the newer version and draw | Loading stops, the document stays |
| Several quick choices | Only the last one is shown |
| Page hidden with several unsaved documents | All are requested; they are prepared one after the other |
| Two browser tabs save one project | F004: the first wins, the second is marked as changed elsewhere |

### 8.4 Points of no return

| Operation | Can be cancelled until |
|---|---|
| Opening, *Open the newer version* | The engine shows the new document |
| Save, rename, delete, copy | Its write is requested from storage |
| Close | Its document is released |
| Reload | All decisions are checked and the page reloads |

## 9. Integrity invariants

| ID | Invariant |
|---|---|
| INV-1 | A write contains one document's content, goes to that document's project, and is compared with that document's stored revision |
| INV-2 | No result, failure or cancellation of one session changes another |
| INV-3 | Artwork that is not stored as it is, and undo steps, are given up only by a decision that names the document |
| INV-4 | The canvas shows the active document, or none is open |
| INV-5 | Counted rasters are exactly those of open documents, the display and running operations |
| INV-6 | Switching and changes made elsewhere alter no pixel, undo step or setting of an open document |
| INV-7 | A deleted project is never brought back |
| INV-8 | The engine holds pixels for exactly the documents of the workspace, and shows the active one |
| INV-9 | A document's stored revision changes only through a confirmed write of this tab for the same binding |
| INV-10 | At most the set number of save preparations run at the same time |

## 10. Memory

Raster bytes are width × height × 4 for each layer. *b* is one layer of the document concerned.

| Canvas | One layer | Document | Fits into 1 GiB, about |
|---|---|---|---|
| 1280 × 800, 3 layers | 3.9 MiB | 11.7 MiB | 86 documents |
| A4, 300 DPI, 5 layers | 33.2 MiB | 166 MiB | 5 documents |
| 4096 × 4096, 5 layers | 64 MiB | 320 MiB | 2 documents |
| 4096 × 4096, 10 layers | 64 MiB | 640 MiB | 1 document |

| Operation | Highest estimate, next to everything in use | If it does not fit |
|---|---|---|
| Switch | Nothing: layers exist, and the display is already counted | Cannot happen |
| Open an existing project | layers × b + display + one decoded image | Refused; alone: question |
| Open the newer version | The same, next to the version it replaces | Refused; alone: question |
| New canvas | layer + display + b | Refused |
| Resized copy | F002 value; the original stays open | Refused *(Since F007: the document itself is resized, or refused if old and new layers do not fit together.)* |
| Add, duplicate, merge | F002 values | Refused |
| Undo, PNG export | F002 values, one at a time | Allowed as in F002; a failed allocation changes nothing |

**Memory beside rasters** (FR-RAM-12), and what several documents add to it:

| Resource | Grows with | Kept small by |
|---|---|---|
| Encoded layers | Layers of all open documents | One image per state, shared with undo steps and snapshots |
| Undo and redo steps | Up to 13 different images for each edited document | Not limited in F006; F014 owns limits. Never cut to save memory |
| Snapshots | Documents being saved | At most one per document; refers to existing images |
| Archive in preparation | Size of one project, several times over: text, packed file, copy for storage | One preparation at a time |
| Archives without an answer | Writes that storage holds | One per project until its answer |
| Project file being opened | One project | One opening at a time |

An A4 layer with 150 broad strokes had a PNG of 3.5 to 4.5 MiB. So 12 steps on such a layer mean roughly 50 MiB for one document. Ten such documents would hold several hundred MiB beside the budget. This risk is reported and documented, not solved.

## 11. Errors and recovery

| Failure | Result |
|---|---|
| Opening fails, is refused or cancelled | No new tab; the previous document stays active |
| Not enough budget | FR-RAM-08; nothing changes |
| Browser gives no canvas memory although the budget allows it | Message of F002; nothing changes, and nothing is tried again by itself |
| Showing the next document fails while switching or closing | The previous one stays active; nothing is closed |
| Save fails | Only that document shows it. All others go on |
| Preparation fails | Same as a failed save. The place is given back |
| Storage is silent | Each document with a write says so. Switching, drawing and downloading go on |
| Rename or deletion fails or gives no answer | FR-LBR-10, FR-LBR-15 |
| Brush write cannot be undone | Only that document is marked and stops saving |
| Entry check fails | Written to the console. The next save compares anyway |
| Engine cannot start | As today: message, library usable, no document can be opened |

## 12. Edge cases

| Case | Result |
|---|---|
| The same project is clicked twice quickly | One document |
| Two samples of the same picture are opened | Two documents, because each sample is a new project |
| A copy and its original are open | Independent, although their layers have equal ids |
| A document becomes a copy while its original is changed elsewhere | The original stays untouched. The tab now belongs to the copy, without a mark |
| A document that was never stored is closed with storage unavailable | The question of FR-CLO-04 |
| Another tab renames an open project without changing the artwork | Changed elsewhere: Inkspace compares revisions, not content |
| The document has an unsaved title, and the project is renamed in this tab's library | The later name counts |
| The newer version is changed or deleted before it was opened | The latest stored version is opened, or the mark becomes "deleted" and the document stays |
| A project is deleted elsewhere, and another one with the same id appears | It has another revision and is never overwritten |
| Window size changes while a document is inactive | Zoom and position stay. *Fit canvas* helps, as today |
| Two large documents that do not fit together | The second is refused until the first is closed. Until now they replaced each other |
| The only open document is over the budget, and a small one is to be opened | Refused, with the reason |
| A tab is closed while its first save runs | Closing waits for that save |
| Autosave is turned on with several unsaved documents | All are requested, and prepared one after the other |
| Autosave is turned off while saves wait | Requested automatic saves end. A running one finishes |
| The page ends while a save is prepared | This change is lost; the last stored version stays. F008 owns recovery |
| A pinch or second finger is on the canvas during a switch | All pointers are forgotten; the next touch starts fresh |
| Text in the layer name field, then a click on a tab | The field is confirmed first, in its own document |

## 13. Compatibility

Files, database, other tabs with F004 or F005, and earlier builds are not affected. These existing rules change on purpose:

| Rule | Until now | With F006 |
|---|---|---|
| F002: one live document; opening releases the previous one and the undo steps | FR-LIFE-04, FR-MEM-01 | Opening adds a document. Atomicity stays |
| F002 FR-MEM-04: question when an opening exceeds the budget | Asked on every such opening, also next to another document | Asked only without other open documents. Refused otherwise |
| F002 FR-INT-11: save before every switch | Waits for it | Requested after the switch, only with autosave on |
| F002, F004: a snapshot is taken when a save is queued | One may wait, a newer one replaces it | It is taken when the project's turn comes. The order rules stay |
| F004 FR-INT-07, FR-ERR-09: question when leaving for library, new canvas, import or another tab | Asked if not stored | Not needed there, because the document stays open. Asked on close and reload |
| F004 FR-EXP-02: an export stops if another document opens | Stops | Stops only if its document closes or is replaced |
| F004, F005: a tab whose project was deleted or renamed elsewhere closes or takes the new version when it is chosen | Reloaded from storage | The document stays and is marked (FR-EXT) |
| F005 FR-REN, FR-DEL: rename and delete wait for running saves | Wait, then run beside later saves | Take a turn in the same order as saves |
| F005 FR-OPN-04: returning to the library asks about unsaved work | Asked | Not asked |
| F005 FR-THM-08: leaving stops a repair | Stops | Closing, replacing or changing stops it. Switching does not, because the document stays open |
| F005 NFR-03: the studio reads nothing when another tab saves | No read | One entry read, only if that project is open here. The library list stays unread |

F003 keeps the settings of *New canvas* after *Stay*. T06 checks whether any way to this code is left, and removes it only if there is none.

## 14. Acceptance criteria

Browser criteria apply to Chromium, Firefox and WebKit unless stated.

| ID | Criterion | Requirements |
|---|---|---|
| AC-01 | Three documents with different sizes, DPI, backgrounds and layers are drawn on in turn. After any order of switches, each shows and exports exactly its own content | FR-DOC-05, FR-DOC-06, FR-STA-01, INV-2 |
| AC-02 | All pixels of every layer, including translucent ones, are byte for byte equal before and after 20 switches | FR-STA-04, FR-RAM-02, INV-6 |
| AC-03 | Opening an open project from card and tab, also twice quickly, gives one tab and one document; two projects with equal names give two | FR-DOC-03, FR-LBR-02 |
| AC-04 | After every step of a random sequence of opening, switching, copying, replacing and closing, tabs, "Open" in the library and the engine's documents agree, and the canvas shows the active one | FR-DOC-01, FR-DOC-04, FR-LBR-01, INV-8 |
| AC-05 | After *Save as a copy*, tab place, session, artwork and undo steps are the same, and the project id is new | FR-DOC-02, FR-TAB-01, FR-HIS-02, FR-SAV-11 |
| AC-06 | After a reload no document is open, and Home and library work before the first one | FR-DOC-07 |
| AC-07 | The markers appear for unsaved, failed, unanswered, changed, deleted and possibly damaged documents, active and inactive, each only on its own tab, and go away when solved. Their text is in the accessible description | FR-TAB-02, FR-TAB-03, FR-UX-02, FR-UX-05 |
| AC-08 | With ten documents, some with long and equal names, the active tab is in view after opening, switching, closing and resizing from 1440 to 360 px, and the page does not scroll sideways | FR-TAB-03, FR-TAB-04 |
| AC-09 | The studio menu lists documents from the second one on, and choosing one activates it. With one document the menu is as before | FR-TAB-05 |
| AC-10 | Tabs can be reached, moved through, activated and closed by keyboard alone, and the focus is where FR-TAB-07 says after closing active, inactive and last documents and after cancelling | FR-TAB-06, FR-TAB-07, FR-UX-05 |
| AC-11 | Zoom, position and active layer return after a switch and after the library. A new document is fitted once | FR-STA-02 |
| AC-12 | Tool, brush settings, color, panel and canvas mode are the same before and after a switch | FR-STA-03 |
| AC-13 | Twenty switches between stored documents write nothing and leave database and undo steps identical. Each switch has the counts of NFR-01 | FR-STA-04, FR-SWI-02, NFR-01 |
| AC-14 | Choosing five tabs quickly shows only the last. With decodes held, each replaced opening releases its rasters, and its late image changes nothing | FR-SWI-03, FR-RAM-11, INV-2 |
| AC-15 | Choosing the active tab during a held opening cancels it; the document can be drawn on at once | FR-SWI-04 |
| AC-16 | While an opening is held, the previous document is visible, marked active and complete. After a failure or cancellation it can be drawn on at once | FR-SWI-05 |
| AC-17 | With autosave on, an unsaved document is stored after a switch with its own content. With autosave off, a switch and a visit to the library write nothing | FR-SWI-06, FR-LBR-03 |
| AC-18 | With storage full, silent and conflicting, and with a possibly damaged document, switching, library, new canvas, resizing, import and opening go on without a question or wait. Only opening the same project again after closing waits for its own unresolved write | FR-SWI-07, FR-ISO-04 |
| AC-19 | A switch during a stroke leaves one complete undo step in the first document and no pixel in the second, also when the pointer is still down and moves on. No pointer stays captured | FR-SWI-01, FR-DRW-03, FR-DRW-04 |
| AC-20 | A switch during a held undo happens after the step is complete; the result is in the right document | FR-SWI-01, FR-HIS-05, FR-DRW-03 |
| AC-21 | A dialog that was opened for one document acts on it, also if another one became active by a result meanwhile | FR-SWI-08 |
| AC-22 | Another tab changes, renames and deletes projects that are open here, active and inactive, unsaved and not. Each document keeps every pixel, undo and redo step, title and view, and is marked correctly. Nothing is read or written beyond one entry read per message or activation | FR-EXT-01, FR-EXT-03, FR-HIS-02, INV-3, INV-6 |
| AC-23 | A message without a changed entry marks nothing. An entry answer that arrives after a save, rename, close, reopening or copy marks nothing wrongly. A failed or silent read changes nothing | FR-EXT-01, FR-EXT-02, FR-ISO-02 |
| AC-24 | After a mark, drawing, autosave, manual save and closing never store over the newer project or bring back the deleted one. The revision the document knows stays the old one until a confirmed own write | FR-EXT-04, INV-7, INV-9 |
| AC-25 | The dialog shows the right choices for changed, deleted and damaged, and each does what it says. *Save as a copy* keeps artwork and undo steps | FR-EXT-05 |
| AC-26 | *Open the newer version*: declining, a held and then cancelled load, a damaged file, a refusal for memory, and a stroke during loading each keep the document with its undo steps. Confirmed and complete, it shows the stored version in the same place with empty undo | FR-EXT-06, FR-HIS-04, FR-RAM-07 |
| AC-27 | Choosing a marked project in the library activates the document here and does not replace it | FR-EXT-07, FR-LBR-02 |
| AC-28 | Undo and redo in A and B, mixed with switches, edits and layer removal, change only their own document, and editing B leaves the redo steps of A | FR-HIS-01, FR-HIS-02, FR-HIS-03 |
| AC-29 | After closing and opening again, undo is empty and the artwork complete | FR-HIS-04 |
| AC-30 | A project is closed and opened again while results of its first session are held: save (stored, refused, failed), rename, repair, entry check and export. None changes status, revision, title, picture or undo of the new session | FR-ISO-01, FR-ISO-02, FR-ISO-03, FR-ISO-04, INV-2 |
| AC-31 | A document becomes a copy, or is replaced by the newer version, while results for its earlier binding or session are held: save, timer, repair, entry check. None affects the new one, and nothing is written to the wrong project | FR-ISO-02, FR-ISO-05, FR-SAV-11, INV-1 |
| AC-32 | Undo, brush write, stroke recovery and frame callbacks that end after their session was closed or replaced change no pixel, history or screen of another document | FR-ISO-02, FR-DRW-03 |
| AC-33 | An export held while packing downloads the document it was started from after a switch, and nothing after that document was closed or replaced. Drawn on while the export waits for its place, the file holds the content of the moment of the choice | FR-ISO-06, FR-SAV-07 |
| AC-34 | With saves of A held before the write request, drawing and saving in B completes. Late results of A, stored, failed and refused, change only A; title, id, revision and status of B stay | FR-SAV-01, FR-SAV-02, FR-SAV-03, INV-1, INV-2 |
| AC-35 | A failing, a conflicting, an unanswered and a saved document are open together. Each tab and each status shows its own state through ten switches | FR-SAV-01, FR-SAV-03, FR-TAB-02 |
| AC-36 | A save requested for A and prepared after switching to B stores the latest content of A, and nothing of B. If A was closed, replaced or became a copy before its turn, no snapshot is taken for the old request | FR-SAV-02, FR-SAV-06, FR-ISO-05, INV-1 |
| AC-37 | Ten changes while a save waits for its turn lead to one snapshot with the last state. While it waits, no copy of the artwork exists | FR-SAV-05 |
| AC-38 | A snapshot does not change when the document is drawn on, renamed or turned into a copy during packing. It is never taken in the middle of a stroke or an undo step | FR-SAV-06 |
| AC-39 | With six unsaved documents and held packing, exactly one preparation runs, also with a manual save, a copy, a download and a rename among them. They follow in order. With a limit of two, exactly two run | FR-SAV-07, FR-RAM-13, INV-10 |
| AC-40 | A failed and a cancelled preparation give their place back. A write without an answer holds none: the next document is prepared and its write is requested | FR-SAV-08 |
| AC-41 | After a missing answer, nothing is repeated and nothing further is packed for that project. Newer changes are stored exactly once when the answer arrives. A failed save is tried again only as FR-SAV-09 says | FR-SAV-04, FR-SAV-09 |
| AC-42 | With the database blocked by another tab, every document with a write says that storage does not respond, none says saved, and all finish correctly after it is freed | FR-SAV-10 |
| AC-43 | *Save as a copy*, held while the user switches, completes in its own document | FR-SAV-11 |
| AC-44 | Hiding the page with four unsaved documents requests a save for each and prepares one at a time. With autosave off, none is requested. No text claims that it finished | FR-SAV-12 |
| AC-45 | Leaving the page warns for an unsaved inactive document, a marked one and an unanswered write, also from the library, and does not warn when all are safe to close | FR-SAV-13 |
| AC-46 | Documents that are safe to close, active and inactive, close without a question or write | FR-CLO-01 |
| AC-47 | With autosave on, an unsaved document closes after its save, with the last stroke stored | FR-CLO-02 |
| AC-48 | With autosave off, all three choices work for active and inactive documents: stored and closed; closed and the stored project unchanged; nothing changed | FR-CLO-03 |
| AC-49 | Each reason in FR-CLO-04 shows its choices with the name of the document, also for an inactive one and for a marked one without unsaved changes, and each choice does what it says. Possible damage together with each other reason never offers or starts a save or copy, and stays after the other reason is solved | FR-CLO-04, INV-3 |
| AC-50 | A cancelled close leaves active document, order, view, undo, status and stored project identical. A change of content or state during the question leads to a new question | FR-CLO-05 |
| AC-51 | After *Discard changes*, a request is never prepared. After *Close without waiting*, the started write ends in storage once, and no text says that it was cancelled or saved before its answer | FR-CLO-06, FR-CLO-10 |
| AC-52 | Closing the first, middle and last of three active tabs shows the right document in the same frame; closing the only one opens the library. If the neighbour cannot be shown, nothing closes | FR-CLO-07, FR-CLO-08 |
| AC-53 | Closing an inactive document that is safe to close during a held opening does not disturb it. Closing the active one replaces it | FR-CLO-09 |
| AC-54 | *Reload* with three unsaved documents, active and inactive: each is asked about by name. *Discard* at the first and *Keep drawing* at the third keeps all three with artwork and undo steps; a save confirmed at the second stays stored, and the text says so | FR-CLO-11, FR-CLO-13, INV-3 |
| AC-55 | If a document changes after its *Discard* was noted, for example by a late result or a mark, it is asked about again before the page reloads | FR-CLO-12 |
| AC-56 | For every sequence in a randomized unit test, counted rasters equal the sum in INV-5 after each step, and estimates match §10 | FR-RAM-01, FR-RAM-03, INV-5 |
| AC-57 | With several documents and a long idle time on a controlled clock, no raster, preview, encoded layer or undo step is released, and nothing is encoded | FR-RAM-02 |
| AC-58 | With an injected budget for three documents, a fourth opening, a new canvas, a resize, a new layer, a duplicate and a merge are refused before any allocation. All documents and figures stay as they were. After closing one, the same operation works | FR-RAM-04, FR-RAM-05, FR-RAM-08, FR-RAM-11 |
| AC-59 | A project over the budget is asked about when nothing else is open, and refused without a question next to another document. While it is open, further openings and creations are refused, repeated attempts add nothing, no layer can be added, and drawing, undo, saving, export and closing work. A failing allocation during the confirmed opening still ends it without a trace | FR-RAM-05, FR-RAM-06, FR-RAM-11 |
| AC-60 | Switching between a small and the largest document never raises the counted bytes above what was checked when they were opened | FR-RAM-03, FR-SWI-02 |
| AC-61 | A refusal in studio, library and New canvas dialog names need, available memory and open documents, and leads to the tabs. The dialog's estimate and *Create* follow when a document closes | FR-RAM-08, FR-RAM-09 |
| AC-62 | After closing all documents, no layer raster exists, display bytes are 0, the display canvas has no pixels, and all figures of FR-RAM-12 are 0. An archive of a running write is released with its answer | FR-RAM-10, INV-5 |
| AC-63 | The figures beside rasters match a known example, count shared images once, and are named as estimates of known data | FR-RAM-12, FR-RAM-13 |
| AC-64 | With five documents, one display canvas and one set of listeners exist; without input no frame is drawn, and drawing in one makes no preview or frame for another | FR-DRW-01, FR-DRW-05, NFR-04 |
| AC-65 | A frame that was requested for A before a switch never draws on B. Strokes after switches between canvases of different size land under the pointer | FR-DRW-02, FR-DRW-06 |
| AC-66 | *Resize canvas* with a failing, a silent and a refused save: no question appears and the resized copy opens. After a refusal for memory, the form still shows the entered width and height. This is the reproduction of §2.5, run against the finished feature | FR-SWI-07, FR-RAM-08 |
| AC-67 | An original and its copy, with equal layer ids, show their own thumbnails after changes in either | FR-DRW-07 |
| AC-68 | If showing a document fails, the previous one is drawn again, list, title and panels never changed, and a stroke, undo and save work | FR-DRW-08, FR-SWI-05 |
| AC-69 | With the Canvas 2D brush, and with the real WASM brush in the full-stack run, strokes in two documents of different size are correct, and a brush failure in one changes only that one's integrity | FR-DRW-09 |
| AC-70 | A visit to the library, unsaved or not, asks nothing, and *Studio* returns to the same document, view and undo steps. Without open documents there is no *Studio* button | FR-LBR-03, FR-LBR-04 |
| AC-71 | *Duplicate* and *Export* give the last stored version, and the dialog says so while the document has other content | FR-LBR-05 |
| AC-72 | A repair held while its document is closed or replaced stores nothing. Held during a switch, it stores the picture of its own project only | FR-LBR-06, FR-CLO-10 |
| AC-73 | Renaming an open project, active and inactive, saved and unsaved, with autosave on and off: title and revision of the right document change, artwork, undo steps and unsaved state stay, and the next save is no conflict. After a chain of own saves the rename works; with one change from elsewhere anywhere in the chain it is refused | FR-LBR-07, FR-LBR-08, INV-9 |
| AC-74 | A rename requested while a save is requested, preparing and writing: storage never holds the previous title after the rename is confirmed, checked after every single write | FR-LBR-07, FR-SAV-04 |
| AC-75 | With autosave off, the new title is stored after the rename alone. With a next save that fails, stored title and document title stay the new one, and the document stays unsaved | FR-LBR-08, FR-LBR-11 |
| AC-76 | A refused, failed and cancelled rename changes neither title nor revision. A rename of a newer stored version leaves the mark and the known revision of the document. A rename with a missing answer is not repeated, and its late answer changes only a document that is still the same | FR-LBR-09, FR-LBR-10, FR-ISO-03 |
| AC-77 | The delete question names the project, says that it is open, and whether unsaved changes are lost, and follows a change of this while it is shown | FR-LBR-12 |
| AC-78 | If the stored revision or the content of the document changes after the confirmation and before the deletion starts, nothing is deleted and a new question appears. This tab's own save of the confirmed content does not ask again. An own save of other content, and an own save after a change from elsewhere, do | FR-LBR-13 |
| AC-79 | A deletion closes only the document of its project, active and inactive. If that document changed while the deletion ran or before a late answer, it stays, is marked and can be kept as a copy. The same happens if the neighbour of the active document cannot be shown after the deletion | FR-LBR-14 |
| AC-80 | A refused, failed and unanswered deletion keeps the document. Requested and later saves never bring the project back. Double clicks and late results behave as in F005 | FR-LBR-15, FR-LBR-16, INV-7 |
| AC-81 | During 20 switches between documents of different size, color and name, every painted frame shows matching canvas size, artwork, title and active tab, and none is blank | FR-UX-03, INV-4 |
| AC-82 | Bars, rail, inspector and viewport keep their boxes during switching, marker changes and closing | FR-UX-01 |
| AC-83 | Tabs, menu list and questions fit and work at 360, 390, 768, 1024 and 1440 px in both themes, with 44 px controls where required | FR-UX-04 |
| AC-84 | The accessibility scan finds nothing in studio, menu and questions in both themes (Chromium) | FR-UX-05 |
| AC-85 | The counts of NFR-02 and NFR-03 hold after 50 switches and 20 openings and closings | FR-RAM-10, NFR-02, NFR-03 |
| AC-86 | Creating, switching, closing, saving and importing with several documents work offline and with every API call failing | NFR-05 |
| AC-87 | All existing unit, browser, visual, Rust, backend and full-stack checks pass. Tests and screenshots change only as listed in §17.4. Import rules and ownership are checked in review | NFR-06, NFR-07, NFR-09 |
| AC-88 | Switching times for the two sizes of NFR-08 are recorded for each browser | NFR-08 |

## 15. Dependencies

**Uses:** F002 (engine, budget, generations), F003 (New canvas dialog), F004 (saving, conflicts, leaving), F005 (library, renaming, deleting, thumbnails).

**Used later by:** F007 (rotation joins the view of a document), F008 (recovery of several documents), F014 (history limits across documents), F020 to F022 (cloud status per document), F024 (shortcuts, layout), F029 (suspending, tiles behind the same document, budget calibration).

## 16. Known limitations and deferred work

### 16.1 Limitations

- The number of open documents is limited by the budget. Two very large documents that could replace each other until now may no longer be opened one after the other without closing.
- Undo steps and encoded layers of many documents need memory outside the budget (§10), without a limit until F014.
- Open documents are not reopened after a reload. Stored projects are in the library.
- Undo steps end with closing, reloading and a confirmed *Open the newer version*.
- Saving when the page is hidden is an attempt. With several unsaved documents, the last ones have the smallest chance.
- If the browser blocks its database, saves of all projects can wait, because the browser orders them.
- A change in another tab is noticed after a message, an activation or a save. Between them, a document can look current.
- Taking a snapshot still encodes changed layers in one step and can interrupt drawing for a moment, as today. Only one document does this at a time.
- Each browser tab has its own budget. Inkspace cannot see the memory of other tabs or programs, and a browser can still end a tab that needs too much.
- The 1 GiB ceiling stays provisional, and limits of phones and tablets are not measured (F029).
- On screens around 390 px, about one tab is visible at a time. The list in the studio menu shows all.

### 16.2 Deferred to F029: suspending inactive documents

An earlier draft compressed inactive documents when memory ran short. This is removed. PNG through the canvas is not exact in every browser: in WebKit, translucent pixels changed by one level. Encoding one A4 layer blocked the page for 120 to 570 ms. A valid PNG prefix or signature only shows that a file begins like a PNG, not that every pixel is in it.

Added to F029 in [`docs/tasks.md`](../../docs/tasks.md): suspending and restoring with exact pixels, limited peak memory during conversion, conversion that can be interrupted, unsaved artwork and undo steps kept, recovery from failures, device and browser support, and matching performance checks.

## 17. Decisions

### 17.1 D1 to D13, as directed on 2026-12-27

| ID | Decision |
|---|---|
| **D1** | **Approved.** One engine, independent document sessions, one renderer and one workspace that decides |
| **D2** | **Revised.** Open documents stay completely in memory. No suspension in F006; deferred to F029 |
| **D3** | **Revised.** One provisional budget for all documents. What does not fit is refused, with the reason and the way out: closing documents |
| **D4** | **Approved with safeguards.** At once only if safe to close. Autosave on: save, ask if it fails. Autosave off: ask. Started writes are never misrepresented. Reload checks its decisions again |
| **D5** | **Approved.** Switching, library, new canvas and import neither ask nor wait, and do not save with autosave off |
| **D6** | **Revised.** A document changed or deleted elsewhere stays with its undo steps. It is marked, and the user chooses |
| **D7** | **Approved.** Zoom and position per document, tools and brush shared |
| **D8** | **Approved with safeguards.** Rename takes a turn among the saves, and is adopted only by the same session, binding and expected revision |
| **D9** | **Approved with safeguards.** The confirmation is tied to stored revision and content of the open document |
| **D10** | **Approved.** Markers in the tab, *Studio* in the page header, document list in the studio menu, right neighbour after closing |
| **D11** | **Approved.** Reordering, middle click and *Close others* stay out |
| **D12** | **Revised.** Independent order per project, one preparation at a time for all |
| **D13** | **Approved for intentional changes only**, as listed in §17.4 |

### 17.2 E1 to E6, approved on 2026-12-27

These follow from the directions but were not stated in them.

| ID | Detail | Reason |
|---|---|---|
| **E1** | F002's over-budget question appears only when no other document is open (FR-RAM-05) | Otherwise every confirmed opening would add to the excess, which is the unlimited growth that must be ruled out |
| **E2** | One save preparation at a time (FR-SAV-07) | One packing holds a project several times over in memory and uses a worker. Two would double the peak and gain little. It is one constant |
| **E3** | A document changed or deleted elsewhere asks on close even without unsaved changes (FR-CLO-04) | Its state is no longer in storage. Closing could remove the only copy |
| **E4** | A save takes its snapshot when its turn comes, not when it is requested (FR-SAV-05) | Rules out an old title or an old state waiting in the queue, and copies nothing for waiting saves |
| **E5** | This tab's own save does not make a rename outdated, and its save of exactly the confirmed content does not make a deletion outdated (FR-LBR-07, 13) | Otherwise the usual autosave would refuse the user's own action |
| **E6** | The status of a document whose project is gone reads "Project deleted" instead of "Changed in another tab" | The two cases need different choices |

### 17.3 Clarifications of the final approval

They make approved rules more exact and are part of them. They allow no new architecture.

| Subject | Clarification | Where |
|---|---|---|
| E1 | A confirmed oversized opening keeps every allocation check and allows no later growth | FR-RAM-05, 06; AC-59 |
| E2 | The limit concerns save preparation, not the memory of the browser. Archives of unresolved writes are counted separately | FR-SAV-07, FR-RAM-12; AC-39, 63 |
| E4 | The snapshot is the latest content of the intended document, after checking session and binding, never of another active one | FR-SAV-06; AC-36 |
| E5 | Only confirmed writes with proven own lineage and matching identity count. Deleting skips a new question only for exactly the confirmed content | FR-LBR-07, 13; AC-73, 78 |
| Delete with a neighbour that cannot be shown | The document stays and is marked as deleted | FR-LBR-14; AC-79 |
| Several problems at once | Possible damage keeps its protection in every combination | FR-CLO-04, FR-EXT-05; AC-25, 49 |
| "Switching is never refused" | Means the memory budget. Real failures roll back completely | FR-SWI-02, FR-DRW-08; AC-68 |
| Navigation and saves | Unrelated saves never delay it. Reopening the same project waits as before | FR-SWI-07, FR-ISO-04; AC-18, 30 |
| Explicit exports | They hold the content of the moment of the choice; packing stays limited | FR-ISO-06, FR-SAV-07; AC-33, 39 |

The limitations in §16.1 are accepted. Suspending, advanced limits for undo memory and calibration stay with F029 and F014. The *Resize canvas* note under F007 stays until AC-66 has passed and its removal is approved separately.

### 17.4 Tests and screenshots affected (D13)

T01 confirms the list. Anything else is reported before it is changed.

| Test | Change |
|---|---|
| `library-tabs`: document tabs follow a project that another tab renamed or deleted | The document stays with its title and is marked. Its undo steps are checked |
| `library-actions`: closes the document tab, and nothing brings the project back; `project-storage`: a project deleted elsewhere stays deleted; `project-dialogs`: deleted case | New status text (E6). All storage checks stay |
| `project-storage`: leaving a refused document asks first, on every way out | *Close* still asks. Library, new canvas and import now keep the document and its conflict, which is checked instead |
| `project-storage`: storage switched off; save without an answer; reload with a missing answer; cancelled switch with a failing save | The question is reached by closing or reloading. Switching without a question is checked |
| `project-storage`: newer changes are saved once when the answer arrives | The way to the library no longer waits. The two writes stay as checked |
| `project-storage`: a start reads no project file | Returning to an open project reads no file: the expected count is one lower |
| `project-dialogs`: leaving with a conflict, leaving after a failed save | Reached by closing |
| `library-actions`: action during an unanswered save; copy after leaving without saving | No question on the way to the library. The copy still has the stored version |
| `library`: repair when another project is opened, repair when the document is left | The repair completes for its own project. New: all other stored pictures are unchanged. Closing takes over the check that nothing is stored |
| `canvas`: pending creation (closing leaves no trace, a dialog knows nothing of the one before it, another project wins) | A slow save no longer delays a creation, so a held undo step does |
| `canvas`: staying in an unsaved document keeps the settings (two cases); storage failures before and after | The first two are replaced by a check that creation needs no question. In the third, the first half expects success |
| `engine`: choosing the open project during a load; quick switching | Same expectations; they no longer depend on a held save |
| `engine`: over-budget opening | Still asked, without another open document. New: refused next to one |
| Unit tests of engine, autosave, save queue, binding, copy and leaving | Follow the new owners. "Opening releases the previous rasters" becomes "closing releases them". A waiting snapshot becomes a waiting request. Session and binding checks stay and get more cases |

**Screenshots** (Windows and Linux). *Changed:* `leave-unsaved` and `save-conflict` at 1440 and 390 px (name, label, marker). *New:* `documents`, `documents-menu` and `close-unsaved` at 1440 and 390 px. All others must stay identical.

**Assumptions:** most artists have fewer than ten documents open; browsers as supported today.
