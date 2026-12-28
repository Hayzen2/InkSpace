# F006 — Multi-Document Workspace: Technical Design

How the rules in [spec.md](spec.md) are built. Order of work: [implementation-plan.md](implementation-plan.md).

**Status:** Approved on 2026-12-27 with decisions D1 to D13 and E1 to E6 and the clarifications in spec §17.3. Implementation was authorized separately on the same day (G4). Differences from this design are listed in [verification-log.md](verification-log.md).

Diagrams were made with Archify; the JSON next to each SVG is its source.

Pseudocode shows order and conditions, not final code.

## 1. Current architecture and gaps

`DrawingEngine` holds one document, its undo steps, its integrity, one session number and one generation. `studio-session.ts` holds one binding, one revision counter, one dirty flag and one autosave timer. `use-documents.ts` holds a list of names. Opening replaces everything (spec §2.2).

What already helps:

- `DocumentState` owns layers and metadata and knows no renderer.
- `RasterFactory` counts all rasters it made, whoever holds them.
- `createAutosaver`, `createCopier` and `createThumbnailRepair` get their document through functions, so they can be created once per session.
- The save queue is ordered per project, and every queued write carries the binding it was made for.
- The brush is stateless. It gets the pixels of a region and returns them.

What is in the way:

- Engine state and document state share one class. Undo steps, previews and integrity belong to the engine or the renderer.
- Opening always reads storage, and the studio session cannot say *which* document changed.
- A snapshot is taken when a save is queued. It can wait behind a rename and still hold the old title.
- Nothing limits how many projects are packed at the same time. With one document this did not matter.
- Memory estimates assume that one document replaces another.

## 2. Evidence

Gathered on 2026-12-27 from a production build of `c73275d` with the Canvas 2D brush. No application file was changed. The probes were temporary and are not in the repository.

| Question | Result |
|---|---|
| What does a clean switch cost? 1280 × 800, two layers | 1 file read, 4 image decodes, 5 canvases, 3 encodes. 266 / 121 / 287 ms in Chromium / Firefox / WebKit, including the test's own overhead |
| Is a PNG round trip exact? | Yes in Chromium and Firefox. Not in WebKit: translucent colors move by one level |
| What does encoding cost? One A4 layer, 300 DPI, 150 broad strokes | 120 / 336 / 566 ms, blocking the page. 33.2 MiB become 4.5 / 4.4 / 3.5 MiB |
| Does *Resize canvas* lose its values? | Yes, after *Keep drawing* in the question about unsaved work, in all three browsers. No, after a failed allocation |
| Does the brush keep state? | No `static` or thread-local data in `rust/ink-brush/src/lib.rs` |
| Are layer ids unique? | Not across documents: copies and imports keep them |

These are single measurements on one machine. The second and third are why inactive documents are not compressed (spec §16.2).

## 3. Architecture

![Modules](diagrams/01-workspace.svg)

**One engine holds the pixels of all open documents and shows one of them. One workspace decides which are open and which is active.** Everything that exists once stays once: display canvas, renderer, input listeners, brush, raster budget. Everything that belongs to a document moves into an object of its own.

### 3.1 Alternatives

| | A: engine per tab | B: one engine, reload on switch (today) | **C: one engine, all documents retained** | D: C, plus suspending when room is needed |
|---|---|---|---|---|
| Memory | Layers plus one display canvas per tab; budgets must be connected | One document | All documents; what does not fit is refused | All while they fit, then compressed |
| Switching | Swap DOM canvases | Read, unpack, decode | One redraw | One redraw, or decoding |
| Pixels and undo steps | Kept | Undo lost | Kept exactly | Not exact in WebKit |
| Complexity | High: shared budget, input and shortcuts per engine | None | Low | One more state, a policy and a conversion |
| Later (F029) | Tiles in every engine | – | Tiles or suspending behind the same document | – |

**Chosen: C (D1, D2).** B cannot keep undo steps. A solves a problem this app does not have, because only one document is drawn on. D changes artwork and blocks the page, and is optimization before a need is measured. C leaves room for it: only `EngineDocument` knows how its pixels are kept.

### 3.2 Modules

| Module | Responsibility |
|---|---|
| `editor/engine/engine-document.ts` *new* | One document inside the engine: session, layers, undo steps, integrity, previews. Serializes itself |
| `editor/engine/drawing-engine.ts` | Opening, showing and closing documents. Strokes, undo and layer edits on the shown one. One operation at a time |
| `editor/rendering/renderer.ts` | Draws the document it is given. No longer owns previews. Frees display pixels without a document |
| `editor/raster/memory-budget.ts`, `raster-factory.ts` | Estimates and counts for the whole workspace |
| `session/workspace.ts` *new* | **The** list of open documents, their order, and the active one |
| `session/workspace-document.ts` *new* | One tab: key, session, binding, revision, unsaved flag, status, mark, timer, view; its own autosaver, copier and repair |
| `session/stored-version.ts` *new* | Pure rule: what an entry read means for a document (FR-EXT-02, 03) |
| `session/save-preparation.ts` *new* | The limited places for encoding and packing |
| `session/save-queue.ts` | Turns per project, for saves, renames and deletions |
| `session/studio-session.ts` | App-wide state: notices, busy, dialogs, write count, page events. Shows the active document to components through computed values |
| `session/open-document.ts`, `open-requests.ts` | Steps and order of opening. The "save and ask" step goes away |
| `session/leave-document.ts` | Safe to close or not, the question and its choices, for a given document |
| `app/use-documents.ts` | Open, create, import, activate, open the newer version |
| `app/use-closing.ts` *replaces* `use-leaving.ts` | Close and reload, with their questions |
| `app/use-project-actions.ts` | Rename and delete with the open document |
| `features/studio/DocumentTabs.vue` *new* | Tab strip, taken out of `Workspace.vue` |

Dependencies point one way: `features/` and `app/` → `session/` → `editor/` and `persistence/`. `editor/` does not know the workspace; it reports changes with the document they belong to.

### 3.3 Two registries, one authority

The engine needs its own set of documents for one reason: to count and release their rasters and to check for leaks. It is a holder, not an authority.

| | Workspace | Engine set |
|---|---|---|
| Answers | What is open, in which order, what is active | Which rasters exist, what is on the canvas |
| Changed by | `open`, `activate`, `replace`, `remove` in `workspace.ts` | Only these four, through the handle in the workspace entry |
| Read by | Tabs, library, dialogs, saving | Budget and leak check |
| Has order or selection | Yes | No. It knows only the attached document |

Rules, checked in development and tests after every change:

1. The set equals the engine handles of the workspace entries.
2. The attached document is the active one, or none if the workspace is empty.
3. A document enters the workspace in the same step in which the engine shows it, and leaves the engine in the same step in which it leaves the workspace. There is no `await` in between.
4. The engine never opens, activates or closes by itself.

## 4. Who owns what

![State ownership](diagrams/02-ownership.svg)

| State | Owner | Switch | *Save as a copy* | *Open the newer version* | Ends |
|---|---|---|---|---|---|
| Tab key, place | Workspace document | kept | kept | kept | Close |
| Session, layers, pixels, active layer, undo and redo, integrity, previews | Engine document | kept | kept | new | Close, replacement |
| Binding: project id, known revision, mark, no answer | Workspace document | kept | new | new | Close |
| Content revision, unsaved flag, status, timer, save request | Workspace document | kept; the timer becomes a request | kept; request ends | new | Close |
| Zoom, position, shown before or not | Workspace document | kept | kept | new, fitted | Close |
| Mock cloud status | Workspace document | kept | reset | reset | Close |
| Snapshot, archive | The save that made it | – | – | – | Answer or failure |
| Order, active document | Workspace | changes | kept | kept | Reload |
| Running stroke or undo step, pending frame, pressed pointers | Engine, renderer, canvas input | end first | end first | end first | End of operation |
| Preparation places | Save preparation | shared | shared | shared | – |
| Tool, brush, color, canvas mode, panel, shortcuts | Tool settings store and page | shared | shared | shared | Reload, as today |
| Theme, autosave on or off, inspector side and width | Preferences | shared | shared | shared | Never |

Zoom moves out of the Pinia tool store, and the pan position out of `canvas-input.ts`. Both read and write the view of the active document. Neither is stored in the browser, so nothing has to be migrated.

Vue state stays small: ids, texts and counters. Rasters, images and engine documents stay in shallow references.

## 5. Documents in the engine

```
EngineDocument
  session                unique in this page
  layers, active layer, history, integrity, previews
  serialize()  preview()  meta()  becomeCopy()  updateMeta()

DrawingEngine
  open(data, options)    → EngineDocument    decodes, then shows
  show(document)         already in memory, at once
  close(document, next)  shows next or nothing, then releases
```

- One generation number and one state (`idle`, `opening`, `drawing`, `restoring`) stay for the whole engine. This makes operations of different documents impossible to mix.
- **Showing is all or nothing.** The renderer attaches the new document. If that throws, it attaches the previous one again and reports the error. The workspace is changed only after success.
- A stroke and an undo step take their `EngineDocument` and layer when they begin, and write only there. Late results compare generation and session.
- `close` shows the next document first. If that fails, nothing is released. With no next one, the display becomes 0 × 0 and its counted bytes 0.
- Every event carries its document. A listener never asks "which one is active now?" to find out what changed.

### Life of a document

![Life of a document](diagrams/10-document.svg)

## 6. Opening and switching

### 6.1 Opening

![Opening](diagrams/03-open.svg)

```
request(project)
  document = workspace.byProject(project.id)
  if document: activate(document); return
  data = read(project)                      ; stop if replaced
  wait for a stroke or undo                 ; stop if replaced
  check the budget (§10)                    ; refused, or asked and declined: stop
  engine.open(data)                         ; decodes into new rasters
  on commit, in one step:
    keep the previous view, add document to the list, make it active
  fit, then request a save of the previous document (§9.2)
```

The list is searched again just before the commit, because a copy may have taken the id in the meantime. New canvas, import, sample, recovery and *Open as a copy* differ only in where `data` comes from.

### 6.2 Switching

![Switching](diagrams/04-switch.svg)

```
activate(B)
  if B is active: cancel a pending opening; return
  end the stroke, release pointers, wait until idle    ; stop if replaced
  in one step:
    A.view = current view
    engine shows B                          ; on failure A stays, stop
    workspace.active = B                    ; title, tabs, layers, view follow
  A.requestSave()                           ; if §9.2 says so, not awaited
  B.checkStoredVersion()                    ; not awaited
```

**No mixed frame.** Attaching draws synchronously, and the Vue update and the CSS size of the canvas are applied before the task ends. The browser paints afterwards. Nothing is awaited between the two.

**View.** `fit()` runs once per document, when the viewport has a size. Afterwards the stored zoom and position are applied.

### 6.3 Cancelling

![A newer choice](diagrams/08-cancel.svg)

`open-requests.ts` stays as it is: a token per request, `current()` after every wait, `committed()` at the point of no return.

### 6.4 Changes made elsewhere

![Changed or deleted in another tab](diagrams/11-external.svg)

A `BroadcastChannel` message is a hint, as in F005. Only an entry read from storage counts, and even that only sets a mark.

```
checkStoredVersion(document)
  asked = session, binding, binding.revision
  entry = read entry                        ; failure or silence: log, stop
  stop if asked no longer fits, or this project has a write waiting or running
  entry has the known revision  → nothing
  entry is newer                → binding.mark = changed(entry)
  no entry                      → binding.mark = deleted
```

- The mark uses what a refused save already sets today (`refused` and `current` in `document-binding.ts`). So saving, status and dialog work the same, whether the change was found by a save or by a read.
- `binding.revision` is **not** touched. It changes only after a confirmed own write (INV-9). This is why no notification can lead to an overwrite.
- The timer and a waiting request of this document end. A write that already runs is compared by storage.
- Several messages about one project lead to one read at a time.

*Open the newer version*:

```
confirm: names lost undo steps, and unsaved changes if any
confirmed = session, binding, content revision
load the stored project, check the budget, decode   ; the document stays open
stop if confirmed no longer fits
in one step: show the new session in the same tab, then release the old one
```

It is an ordinary opening with a tab to replace. Every failure ends before the last step.

## 7. Identity, input, rendering and undo

### 7.1 Identity

Each session has its own autosaver, copier and repair. That alone proves nothing: the same autosaver outlives a new binding after *Save as a copy*, and an old one can answer after its tab got a new session. So every operation keeps a small note of what it started with:

```
owner = { document, session, binding, contentRevision }
stillOwned(owner)   session is open in this tab, and binding is the same
sameContent(owner)  and contentRevision is the same
```

The operations check it as listed in spec FR-ISO-02. The existing checks of `autosave.ts`, `save-as-copy.ts` and `thumbnail-repair.ts` stay and use this note instead of reading "the" session of the engine. The generation check of the engine stays for everything that touches pixels.

### 7.2 Input and rendering

![Input and rendering](diagrams/09-input.svg)

- **Listeners** are attached once to the viewport, as today. A switch calls the existing `finish()`, extended to release pointer capture. Move events of a pointer that was never pressed in this document do nothing.
- **Frames.** `attach` cancels the pending frame and changed region. A frame callback also compares its document. Inactive documents never call `invalidate`.
- **Previews** move from the renderer to the engine document. This removes the collision of equal layer ids, and lets previews survive a switch.
- **Undo.** `StrokeHistory` moves into the engine document unchanged.
- **Integrity** moves too. A failed stroke that cannot be undone marks its own document.
- **Brush.** One instance. The fallback to Canvas 2D after a WASM failure stays valid for the whole page.
- **Export.** PNG export draws the active document at the start, a project download serializes at the moment of the choice and only then waits for its place (§9.3). Both keep a signal that ends with their session.

## 8. Closing

![Closing](diagrams/05-close.svg)

**Safe to close** is one function in `leave-document.ts`, used by closing, reloading and the browser's warning: no unsaved changes; no request, preparation, running or unanswered write; no mark; good integrity.

```
close(document)
  if a close of this document is running: return it
  if document is active: end the stroke, wait until idle
  until document is safe to close:
    only unsaved and autosave on, first round
          → request a save, wait; at most 10 s from its write request
    else  → decided = owner(document)
            choice = ask(document, reason)
              save, try again, wait → go on
              copy            → save as a copy
              download        → download, ask again
              keep drawing    → return, nothing changed
              discard, close  → if sameContent(decided) and same reason: leave the loop
                                else ask again
  close document in the engine, showing the neighbour first   ; on failure stop
  in the same step: end its requests and timer, mark the binding as left, remove the tab
```

A write that has started goes on. Its result finds a binding that is left, so nothing on screen changes; the library shows what is stored.

**Several reasons.** The question lists all that apply. Integrity is checked first: with possible damage, saving and copying are not offered, whatever else is wrong. Each reason has its own state, so solving one leaves the others.

Only one question is open at a time. The next one waits until it is answered. An older close whose save fails late must not put its question in place of an open one, because the answer would then count for the wrong document. A question goes away when its document closes for another reason.

**Reload** uses the same questions and releases nothing:

```
decisions = {}
repeat
  document = first one that is neither safe to close nor in decisions with
             the same content revision and the same reason
  if none: reload in this step; stop
  choice = ask(document)
    keep drawing → drop decisions, stop. The text says that saves already done stay
    save         → save, go on
    discard      → decisions[document] = content revision, reason
```

The search starts again after every answer, so a late change of an earlier document is found. Nothing is awaited between the last search and the reload.

**Leaving the page.** `beforeunload` asks if any document is not safe to close, or a write of a closed one has no answer. When the page is hidden, saves are requested as in §9.2. Nothing relies on them finishing.

## 9. Saving

![Autosave of several documents](diagrams/06-autosave.svg)

### 9.1 Stages

```
request      a flag on the document; more changes only keep it set
  wait for the turn of this project           (save-queue)
  wait for a place, and until the document is idle   (save-preparation)
prepare      snapshot in one step → encode changed layers → pack → bytes
  give the place back
write        ask storage, compared with binding.revision
answer       stored, refused, failed; or none yet
  end the turn
```

| Stage | Lasts | Holds the turn | Holds a place | Can be dropped |
|---|---|---|---|---|
| Request | Until turn and place are free | no | no | yes, nothing exists yet |
| Preparation | Finite: no storage involved | yes | **yes** | yes |
| Write | Until storage answers; perhaps never | yes | no | no |

**Late snapshot (E4).** It is taken after turn and place are given, not at the request. This does three things at once: changes join without copying anything, at most one snapshot per document exists, and no older snapshot can wait behind a rename. The request holds the owner note, and the snapshot is taken from *its* document. Session and binding are checked first; if they no longer fit, the request ends without a snapshot. The active document is never consulted.

If the document is being drawn on when the place comes, the place goes to the next one and this document asks again when it is idle.

The snapshot holds the owner note, title, artwork and the binding. The write reads `binding.revision` when it starts, as today, because the write before it stored a new one.

**The skip rule** of the queue (an older snapshot is skipped if a newer one is queued) stays as a second protection. It should never be needed.

### 9.2 When a save is requested

| Event | Autosave on | Autosave off |
|---|---|---|
| Change | 1.2 s after the last one | – |
| Leaving the document by a switch or the library | At once, if unsaved | – |
| Page hidden | All unsaved ones | – |
| *Save* | Yes | Yes |
| Close | Yes | After the question |
| Late answer to an earlier write | If changes came meanwhile | If *Save* or closing asked for it meanwhile |

No request with possible damage or a mark. No repetition of a write without an answer.

### 9.3 Limited preparation

`save-preparation.ts` is a counter with a waiting line, about the size of `save-queue.ts`:

```
createPreparation(limit = 1)
  run(work)     waits for a place, runs, always gives it back
```

**Why one.** Packing holds a project as text, as compressed data and as the bytes for storage, each up to the limits of `project-archive.ts`. `fflate` packs in a worker, so a second one would double the peak and gain little for the usual case, one unsaved document. The number is a constant given to the factory, and tests use others.

Everything that packs goes through it: saves, copies, project downloads, and the repacking of a rename. Order is first come, first served. No priorities, no persistence, no retry.

A **project download** is the one case that is captured before it waits, because the user chose that moment. It holds the text of one document, which mostly refers to images that already exist. A second choice for the same session and content revision joins the first, because today nothing prevents several downloads at once.

**Different projects.** Inkspace makes no write wait for another project. IndexedDB runs writing transactions on the same stores one after the other, though. If one is blocked, others usually are, too. Then every document shows "Storage is not responding", which is true. A better separation would need another database structure and is not part of this feature.

**What can add up:** one archive per project while its write has no answer. Its document prepares no second one. The limit does not cover these archives; they appear as their own figure (§10.2).

### 9.4 Rename in the library

![Renaming an open project](diagrams/12-rename.svg)

The queue gets one more entry point for changes that are not saves:

```
queue.inTurn(projectId, work)      waits like a write, is never skipped

rename(project, name)
  owner = owner of the open document of this project, if there is one
  queue.inTurn(project.id):
    read the stored project
    refuse unless its revision is the one the user saw,
              or ownLineage(seen, its revision)
    before = its revision
    repack with the new title                       ; takes a place
    storage.save(content, before)                   ; compared in the transaction
    if stored, in the same step as the answer:
      if stillOwned(owner), no mark, and binding.revision = before:
        binding.revision = new revision
        document title = new name                   ; unsaved state as before
```

`ownLineage(from, to)` is true only if confirmed writes of this tab lead from one revision to the other without a gap. Each confirmed write already knows both ends: the revision it was compared with, and the new one. The queue keeps these pairs per project while something can still refer to them. It is a list of ids, not of contents. For a deletion, the last pair must also carry the confirmed session, binding and content revision. If another tab stored something in between, its revision is in no pair, so the chain is broken, even if a save of this tab followed after *Open the newer version*.

**Why this is safe**

- *Old title:* when the rename has its turn, no snapshot of this project exists. A save before it is finished; a save after it takes its snapshot later, with the new title.
- *Wrong document:* the owner note covers closing, reopening, copies and replacement.
- *Hidden conflict:* if the document did not know `before`, somebody else changed the project. Then nothing is adopted, and the mark stays.
- *Failure:* nothing on the document changes before the answer.
- *Later failures:* the stored project already has the new title. A save that fails afterwards leaves it there.
- *No answer:* the turn stays taken, so no save can overtake it. The document says that storage does not respond.

A rename in the studio is an ordinary change of the document, as today. If its title was unsaved when the library rename is confirmed, the library's name counts, because it is the later decision.

### 9.5 Delete in the library

```
confirmed = stored revision shown, owner of the open document
queue.inTurn(project.id):
  ownLineage to the stored revision, with exactly the confirmed content → use that revision
  else compare both; if one changed → nothing deleted, ask again
  storage.remove(confirmed revision)                ; compared in the transaction
  if deleted, in the same step:
    if sameContent(confirmed) and the neighbour can be shown: close the document
    else binding.mark = deleted                     ; stays open with its work
```

Requests of this project that wait behind the deletion are dropped: they find a closed session or a mark. Lock, late answers and double-click protection of F005 stay.

## 10. Memory

![Shared budget](diagrams/07-memory.svg)

### 10.1 Rasters

```
in use  = all live rasters + display reserve
reserve = one layer of the largest open document
peak    = in use + highest need of the operation (F002 table)
over    = peak > budget
```

The reserve replaces today's "bytes of the display". When a larger document is active and a smaller one is shown, the smaller display is real, but the larger one stays counted. So a switch never needs a check.

F002's table stays. For an opening it also counts the display of the new document in full. This counts a little too much when another document is open, which is the safe direction.

| Request | Fits | Does not fit, others open | Does not fit, alone |
|---|---|---|---|
| Open an existing project, import | Go on | Refuse | Ask (F002) |
| Open the newer version | Go on | Refuse | Ask |
| New canvas, resized copy, add, duplicate, merge | Go on | Refuse | Refuse |
| Undo, PNG export | Go on | Go on, as in F002 | Go on |

"Alone" means that the workspace is empty, or holds only the document that is replaced. The engine gets this answer as the existing option `allowOverBudget`; it makes no decision about documents. The option counts for one call and only skips the refusal: probing each canvas, releasing after a failure and the generation checks stay. Every later request is checked against the budget again, which is then exceeded, so it is refused. The factory's own check stays the last word before every allocation.

Decoding stays one layer at a time. An opening that was replaced releases its rasters before the next one allocates.

**Refusing** uses one text everywhere (§12). In the library it leads to the studio, where the tabs are. No list of candidates, no automatic closing.

### 10.2 Memory beside rasters

Each owner reports its known bytes; `workspace.usage()` adds them up when asked. No timer, no limit, no display for users.

| Figure | Reported by | Counts |
|---|---|---|
| Encoded layers | Engine documents | Length of each distinct PNG text |
| Undo and redo steps | Engine documents | Texts not already counted as layers. Redo is new here; today only undo is counted |
| Snapshots | Running saves | Only what is not shared |
| Archives | Save preparation and running writes | Text, packed file, bytes |
| Opening | Open request | Project file and its text |

A PNG text is one JavaScript string that layer cache, undo step and snapshot share. The code must pass it on and never build it again. A test compares the figures before and after a save to protect this.

Not done: releasing by time or pressure, shortening undo steps, reloading from storage. F014 and F029 own the next steps.

## 11. Library

- `openIds` is computed from the workspace.
- `goTo('Library')` and Home no longer ask. They end a stroke, request a save of the active document as in §9.2 and change the page. `Workspace.vue` stays hidden as today. The engine keeps its documents and draws nothing.
- The header shows *Studio* while the workspace is not empty.
- An empty library is only called empty when nothing is missing in it. With an open drawing whose first save is not confirmed, or whose project was deleted elsewhere, it says "Your drawing is not saved. It is still open in the studio."
- Changes of other tabs that arrive while the list is read cause one more read together, not one each.
- Rename and delete: §9.4, §9.5. Both replace the "wait for saves, then act" of today with a turn in the queue. The steps and cancelling of `project-change.ts` stay.
- Rename, duplicate or opening may find out that a project is gone. Until now this removed the tab. Now the document is marked.
- *Duplicate* and *Export* still read storage. The dialog gets one more sentence when the open document has other content.
- F005's rules for late results (`project-news.ts`) stay unchanged.
- Repair runs per session and may finish while another document is active.

## 12. Interface

- `DocumentTabs.vue` keeps today's elements: a `nav` "Open documents" with a title button (`aria-pressed`) and a close button per document. The ARIA tab pattern is not used, because it requires tab panels and forbids a close button inside a tab. The accessible names stay.
- **State text** is connected with `aria-describedby`. **Markers** are drawn into the left padding of the tab: a small dot for unsaved, a triangle in the error color for "needs attention". No element changes its size.
- **Keyboard:** roving `tabindex` over the titles; arrow keys, Home, End, Enter, Space, Delete. The strip handles its keys only while it has the focus. WebKit on Linux starts Shift+Tab at the clicked text of a button, which leads back to the button itself. `app/shift-tab-after-click.ts` therefore focuses a clicked button again just before Shift+Tab moves on, on every page.
- **In view:** `scrollIntoView` for the active tab after changes of selection, order or number, and from a `ResizeObserver` on the strip.
- **Many documents:** entries in the existing studio menu, as text with state, from two documents on. Nothing is added to the bar.
- Titles longer than the tab end with an ellipsis, as today.
- The conflict dialog `SaveConflict.vue` is used for all marks and gets its document as a property.

New texts:

| Place | Text |
|---|---|
| Close, autosave off | "Save changes to “{title}”?" *Save and close*, *Discard changes*, *Keep drawing* |
| Close, not stored | "Changes to “{title}” are not saved", then the F004 reason |
| Close, no answer | "Inkspace started to save “{title}”, but your browser’s storage has not answered. The save may still succeed." *Close without waiting* |
| Changed elsewhere, no unsaved changes | "Another tab saved a newer version of “{title}” on {date}. What you see here is the earlier version with your undo steps." |
| Changed elsewhere, unsaved | As today |
| Open the newer version | "Open the newer version of “{title}”? Your undo steps here will be lost." With unsaved changes: "Your unsaved changes and undo steps here will be lost." |
| Deleted elsewhere | Status "Project deleted". "“{title}” was deleted from the library. What you see here is no longer stored." With unsaved changes also "Your unsaved changes exist only here." |
| Not enough memory | "“{title}” needs about {x} MiB of canvas memory, and {y} MiB are free. {n} documents are open. Close one or more and try again." *Show open documents* in the library |
| Not enough memory, one document open | As today: "… Use fewer or smaller layers." |
| Reload, one of several | "“{title}” has unsaved changes. Documents saved before stay saved if you keep drawing." |
| Delete an open project | "It is open here and will be closed." and, if needed, "Its unsaved changes will be lost." |
| Delete, changed since | "“{title}” was changed since you decided. Delete it anyway?" For a change in another tab, the F005 text |
| Duplicate, export of other content | "Uses the last saved version." |

## 13. Files

```
frontend/src/
  editor/engine/     drawing-engine.ts · engine-document.ts (new) · stroke-history.ts
  editor/raster/     memory-budget.ts · raster-factory.ts
  editor/rendering/  renderer.ts · preview-cache.ts
  session/           workspace.ts · workspace-document.ts · stored-version.ts
                     save-preparation.ts (new)
                     studio-session.ts · autosave.ts · document-binding.ts · leave-document.ts
                     open-document.ts · save-as-copy.ts · save-queue.ts · thumbnail-repair.ts
                     project-change.ts
  persistence/       project-storage.ts (bytes are read during preparation)
  app/               App.vue · use-documents.ts · use-closing.ts (replaces use-leaving.ts)
                     shift-tab-after-click.ts
                     use-export.ts · use-project-actions.ts · dialogs/
  features/studio/   DocumentTabs.vue (new) · Workspace.vue · Inspector.vue · canvas-input.ts
                     tool-settings-store.ts · start-engine.ts · ResizeCanvasForm.vue
  features/library/  DeleteProject.vue · ProjectInformation.vue · Gallery.vue
  features/canvas-creation/  NewCanvasDialog.vue
  styles/studio.css
frontend/tests/      workspace.spec.ts · workspace-closing.spec.ts
                     workspace-storage.spec.ts (new) · specs in spec §17.4
```

`drawing-engine.ts` has 916 lines. Moving document state, history and serialization out reduces it. It is not split further in this feature.

## 14. Compatibility

- **Files and database:** nothing written changes. `earlier-builds` runs once against `c73275d` to confirm it.
- **Other tabs:** a tab with an earlier build sees ordinary writes and messages.
- **F004:** transactional revision checks, conflict and copy stay. The question appears in fewer places (spec §13).
- **F005:** library states, actions, locks and late results stay.
- **Canvas 2D fallback, offline, no backend:** same paths.

## 15. Testing

**Unit** (Vitest, existing fakes with small canvases): `engine-document`, `drawing-engine` with several documents, budget, `stored-version`, `workspace`, `workspace-document`, `save-preparation`, queue turns, rename, delete, closing and reload. A seeded random sequence of open, switch, draw, undo, copy, replace, fail and close checks INV-2, INV-5, INV-6 and INV-8 after every step.

**Browser:** `workspace` for tabs, switching, isolation and memory; `workspace-closing` for closing, reloading and leaving; `workspace-storage` for other tabs, late results, rename, delete and preparation. Existing specs change as in spec §17.4.

- Races are made by holding a step (storage write or read, image decode, worker answer) and releasing it. No fixed waits.
- For identity, each operation of FR-ISO-02 is held once across each change: close, close and reopen, copy, replacement. This is one table-driven unit test, and browser tests for save, copy, rename and repair.
- Pixel tests compare `getImageData` of every layer, with translucent strokes.
- The title after a rename is read from storage after every single write, not only at the end.
- Counts come from wrapped browser functions and engine figures.
- Budgets of a few MiB are injected through the existing engine option. Nothing fills real memory, and no F029 workload runs.
- "Every painted frame" is checked by reading size, one pixel, title and active tab in a `requestAnimationFrame` loop during the switches.
- The WASM brush with several documents is tested in `tests/stack`, where the real module exists. A failing brush is injected in unit tests.

Every new browser test must fail once for the right reason, either before the code exists or with a fault put in on purpose.

## 16. Technical decisions

| ID | Decision | Reason | Not chosen |
|---|---|---|---|
| TD-01 | One generation and state for the engine | Only one document is edited; one rule is easier to prove | One per document: allows overlaps nobody needs |
| TD-02 | Tab key, session, binding and content revision are separate | Each can change without the others | Project id or tab as identity |
| TD-03 | One autosaver, copier and repair per session, **and** an owner check | Clear ownership; the check covers new bindings and late answers | Relying on separate objects |
| TD-04 | Documents are always retained | Exact pixels, no conversion | Suspending: F029 |
| TD-05 | Snapshot at the turn, not at the request | §9.1 | Correcting queued snapshots after a rename: more cases, same result |
| TD-06 | A mark reuses the refused state of the binding | One path for conflicts found by reading or by saving | A second state |
| TD-07 | Events carry their document | A late event cannot be given to the wrong one | "The active one" |
| TD-08 | Entry check after activation, not before | A silent storage must not delay a switch | Waiting for it |
| TD-09 | Workspace is a module of functions with one reactive list | Same style as `studio-session.ts` | A Pinia store: would make engine objects reactive |
| TD-10 | Turns include rename and delete | They change the revision, like saves | Waiting for saves first: a new save could start in between |
| TD-11 | Display reserve for the largest document | Switching can never be refused | Checking at every switch |

**Known weak points for review:** `encodeLayer` still encodes synchronously, so a snapshot of several changed layers can interrupt drawing, as today. The one-step promise of §6.2 depends on Vue applying its update before the paint; AC-81 checks it in all browsers.

## 17. Diagrams and documentation

Twelve diagrams cover the eleven requested views. Closing and closing with unsaved changes share one. Changes made elsewhere and renaming have their own.

To update during implementation, with the existing `render.mjs` scripts:

| Document | Change |
|---|---|
| [`docs/architecture/system`](../../docs/architecture/README.md) | Workspace between interface and engine |
| [`docs/flows/01-user-journey`](../../docs/flows/README.md) | Several open documents, way back from the library, closing |
| `docs/flows/02-drawing-rendering` | Active document; only if a label is wrong afterwards |
| `docs/flows/03-layer-editing` | Undo steps per document |
| `docs/flows/04-autosave-recovery` | Saving per document, one preparation at a time, question on close |
| `README.md`, [`frontend/STUDIO.md`](../../frontend/STUDIO.md) | Feature text, module map, switching and undo |
| `CLAUDE.md` | Rows for the new specs |
| `docs/tasks.md` | F029: done with this specification. F006 after the merge. The note under F007 only after AC-66 and approval |

The database diagram does not change.
