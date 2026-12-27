# F005 — Project Library and Management: Technical Design

Companion to [spec.md](spec.md) and [implementation-plan.md](implementation-plan.md). Audited on `main` at `dd5e34a`. Status: approved on 2026-12-26 with decisions D1 to D10. Implemented, verified and merged into `main` on 2026-12-27, see [verification-log.md](verification-log.md).

"Local" means the browser database `inkspace-local`. Everything in this document runs in the browser. The backend, PostgreSQL and MinIO are not used, asked or changed.

## 1. Current architecture and gaps

`use-library.ts` owns the list and lives as long as the app. `Gallery.vue` filters and draws it. `use-project-actions.ts` runs the actions of the project dialog through `project-storage.ts`, where the revision checks are. This structure is sound and stays.

| Cause | Gaps (spec §2.2) |
|---|---|
| Only this tab's own saves reach the list | G1 |
| `duplicate` takes the thumbnail from the list item, but the file from storage | G2 |
| `Renderer.preview` limits the height and then scales both sides separately | G3 |
| The card has no answer to a failed image and always crops | G4, G5 |
| Filter and sort are one expression inside the component | G6, G13, G15 |
| One time limit covers preparing and storing | G7, F004 limitation |
| Actions have no visible state and assume that their dialog is still open | G8, G9, G14 |
| The browser's `confirm` and a field without a form | G10, G11 |
| Focus is left to the browser, which cannot return it to an element that was moved or removed | G12 |

## 2. Evidence

A production build of `dd5e34a` was made in a temporary folder and driven with Playwright 1.66.0 in the three browsers. No file of the repository was changed, and the scripts were temporary. The plan rebuilds the useful ones as tests.

| Question | Method | Result, the same in all three browsers unless stated |
|---|---|---|
| Other tabs | Create in B, wait 1.5 s with the library open in A | Not shown |
| Thumbnail of a copy | B draws and saves, A duplicates without a refresh | Differs from the original's thumbnail |
| Tall canvas | 800 × 4000, size of the stored thumbnail | 360 × 720 |
| Slow preparation | `Blob.arrayBuffer` held during a rename, page clock moved 10.1 s | "does not know yet whether this worked" |
| Two duplications after an unknown result | Store `moved` held, *Duplicate* twice | One copy; the second attempt stopped while reading |
| Focus | Rename and delete | Rename: kept in Chromium and Firefox, lost in WebKit. Delete: lost in all |
| List reads for one rename | Calls of `getAll` on `entries` counted | 1 |
| 200 entries, 35 KB thumbnails | Read time and time to the next frame after typing (Chromium only) | 44 to 50 ms; 12 to 58 ms |

## 3. Proposed architecture

![Components of the project library](diagrams/01-components.svg)

Everything shown runs in the page; IndexedDB is the browser's own storage. Components ask for actions, actions change storage, and what storage reports updates the one list. A message from another tab enters at the same place as a result of this tab.

### Modules

| Module | Change | Responsibility |
|---|---|---|
| `persistence/project-changes.ts` | New | Sends and receives "project *id* changed" between tabs. Knows nothing about projects |
| `persistence/project-storage.ts` | Change | Adds `entry`, `copy` and `replaceThumbnail`; splits `rename` into preparing and saving, and keeps the stored thumbnail; announces committed changes |
| `persistence/earlier-projects.ts` | Small change | Announces a move and a recovery |
| `session/project-news.ts` | New | Remembers which news about a project is the latest, so older answers are not shown (§4) |
| `session/project-change.ts` | New | The states of one action: check, move, prepare, store, late answer, lock. No Vue component, no storage of its own |
| `session/thumbnail-repair.ts` | New | Decides after opening whether the thumbnail is good, and replaces it if not |
| `features/library/library-view.ts` | New | Pure rules for search, filter and order, and the chosen view |
| `features/library/project-title.ts` | New | Pure rules for cleaning, comparing and copying names |
| `features/library/use-library.ts` | Change | Applies single changes; listens to other tabs and to visibility |
| `features/library/ProjectThumbnail.vue` | New | Picture, checkerboard or placeholder in a fixed frame; used by card and dialog |
| `features/library/DeleteProject.vue` | New | The delete question |
| `features/library/Gallery.vue`, `ProjectInformation.vue` | Change | Use the above; focus; states; form |
| `app/use-project-actions.ts` | Change | Rename, duplicate and delete as steps; no `confirm` |
| `app/use-documents.ts`, `App.vue` | Small change | Repair after opening, missing project, open tabs for the library |
| `editor/rendering/renderer.ts` | Small change | Even scaling of previews |
| `shared/Dropdown.vue` | Small change | Optional short text for the closed control; the list becomes as wide as its longest option |

Not changed: the database and its version, `change()`, the save queue, autosave, bindings, leaving, open requests, the project reader, the file format, the memory budget and the services. No wrapper is added around `project-storage`.

## 4. Library state

`use-library.ts` stays the only owner of the list. It gets one way to show a single project, and one rule that keeps older answers out.

```ts
// What is known about one project. Null: it is no longer stored.
function applyChange(id: string, entry: ProjectEntry | null)
```

**Which answer is newer.** Answers can arrive in another order than they were asked for, and neither dates nor revisions say which is newer. So this tab counts: every piece of news about a project gets the next number, and every request notes the number at which it started. `session/project-news.ts` does only this and knows no Vue and no storage.

```text
start()                 → mark                  // before a request goes to storage
heard(id)               latest[id] = next       // a message from another tab
accept(id, mark)        → latest[id] > mark ? false : (latest[id] = next, true)

single read:   mark = start(); entry = storage.entry(id)
               accept(id, mark) ? applyChange(id, entry) : read id again
own result:    mark = start() before storing
               accept(id, mark) ? applyChange(id, result) : read id again
deletion:      confirmed → always applied, at once    // the id never returns
list:          mark = start(); entries = storage.list()
               for each id with latest[id] > mark: keep what is shown, read id afterwards
               all others: as in the list
```

- Example: a read of a project starts, the user deletes it, the old entry arrives. The deletion was newer than the read's mark, so the entry is not shown. Reading again finds nothing.
- "Read again" needs no loop of its own: the id goes back to the waiting ids of §5.
- Saves already report through `lastStored`. It now carries the mark, and the library follows it synchronously. Today two results in the same moment could become one, because a `watch` sees only the last value.
- An action that moves an earlier project removes it from the separate list of unmoved ones.
- The entries are held in a `shallowRef`. Unchanged entries keep their object, so Vue leaves their cards alone (FR-LIB-09).

![A read that was overtaken by a deletion](diagrams/10-overtaken-read.svg)

The library is loaded as in F004, with one more way in at the end:

![Loading the library](diagrams/02-loading.svg)

| Event | Reads |
|---|---|
| Home or library is opened, or the page becomes visible there | The entry list, once |
| Message from another tab while Home or the library is visible | One entry |
| Message while the page is hidden or shows the studio | Nothing; the next visit reads the list |
| Own rename, duplicate, delete, save, move | Nothing; the result has the entry |
| Late answer after an unknown result | One entry |
| Answer that was overtaken by newer news | One entry |

**Start and earlier projects.** A normal start only reads. If projects of an earlier version are waiting, the existing code moves them after the list is shown: one transaction each, one after the other, with bytes and date unchanged. Nothing is unpacked.

**View settings.** `library-view.ts` holds filter, search text, order and view in one reactive object for the lifetime of the page. `Gallery.vue` binds to it. They are not stored; that belongs to F024.

**Open tabs.** `App.vue` passes the ids of `documents.tabs` to the gallery, which adds "Open" to the detail line. No copy of this state is kept.

## 5. Changes in other tabs

![Two tabs and one project](diagrams/08-tabs.svg)

The preset store of F003 already refreshes other tabs with a `BroadcastChannel`. Projects get their own channel, `inkspace-projects`.

```text
after a transaction of this tab has completed and changed project id:
  channel.post(id)

on message(id):
  news.heard(id)
  page hidden or in the studio: note that the list is old; the next visit reads it
  otherwise: add id to waiting; start reading if nothing is being read

reading, while waiting is not empty and no list is being read:
  take one id out of waiting        // a message from now on adds it again
  read and accept it as in §4
```

- The message is sent after the transaction is complete and only if something changed. A refused change sends nothing.
- It contains no name, date or picture. The receiver always reads the current state, so messages that are lost, late, doubled or out of order do no harm.
- Reading one id after the other limits the work and turns many messages about one project into one read. It does not decide which answer is newer: an own deletion can overtake a read. The numbers of §4 decide that.
- An id is taken out of the waiting ids *before* it is read, so a message during the read causes another one. Messages during a list read wait until the list is there.
- A message is never a reason to write, refuse or allow anything (INV-8). F004 rejected messages as protection for the same reason (its §7.8), and that stays.
- An open dialog keeps the revision the user saw. It does not quietly take on the new one, or a delete could hit a version nobody looked at.
- A failed single read notes that the list is old. A new visit starts over and does not wait for a silent read.

Dexie can report changes across tabs itself (`liveQuery`). It would read the whole list again for each save of another tab, so it is not used.

## 6. Thumbnails

![Life of a thumbnail](diagrams/03-thumbnail.svg)

**What exists is enough.** `Renderer.preview` draws the visible layers onto a small temporary canvas, waits out strokes, caches by content version, and its result is stored in the same transaction as the file. A thumbnail therefore cannot fall behind its project. No second generator, cache or store is added.

**Size.** One scale for both sides, and never less than one pixel per side:

```text
scale  = min(width / canvas.width, 2 × width / canvas.height)      // width is 360 for documents
size   = max(1, round(canvas.width × scale)), max(1, round(canvas.height × scale))
```

Canvases up to twice as high as wide keep exactly today's result. The function is shared with layer thumbnails and the navigator. Only pictures of taller canvases change there, from squashed to correct; both places already fit the picture into a fixed box.

**Showing it.** `ProjectThumbnail.vue` always has the 8:5 frame of today.

| Item | Look |
|---|---|
| Local, opaque | Whole picture, centred on the existing raised surface |
| Local, transparent | The same, with the checkerboard limited to the picture. A stored PNG means a transparent canvas, because opaque ones are stored as JPEG, so no new field is needed |
| Sample or mock cloud | Fills the frame, as today |
| Missing, or the image reports an error | Existing placeholder icon |

The checkerboard rule moves from `new-canvas-dialog.css` to `app.css`, because three places use it now. The image keeps its element while its address stays the same, so an update of other fields cannot make it flash. Images decode asynchronously. No object URLs are made, so nothing has to be released.

**Repair.** After the engine has opened a stored project and the studio is shown:

```text
repairThumbnail(entry):
  if the document was not opened as exactly this stored project: done     // copies, recovered, imported
  owner = { binding, session, revision counter of the document }          // taken at once
  same() = that binding is still the current one, open, not refused, and has entry.revision
           and engine session, project id and revision counter are unchanged
           and the document is not marked as possibly damaged

  if entry.preview loads and has the shape of the canvas (±1 px): done
  wait until no stroke or undo is running
  if the database is newer, or not same(): done
  preview = engine.preview()                    // in the same step as same(), nothing in between
  storage.replaceThumbnail({ id, revision }, preview)

replaceThumbnail(seen, preview), inside change():
  stored = entries.get(seen.id)
  if stored is missing or its revision differs: nothing
  put { ...stored, preview }                    // same revision, same date, unknown fields kept
```

- **Never another picture.** `same()` and taking the picture are one step without waiting, so the engine cannot hold another document in between. The project id alone would not be enough: a document can become a copy without a new session, and a project can be opened twice.
- **After the picture is taken**, leaving or switching does no harm. The picture belongs to `entry.revision`, and storage takes it only for that revision.
- **Drawing goes first.** The repair is not awaited, does not use the save queue and takes no part in the save status. It makes one small picture, usually cached already, and gives up instead of trying again.
- **Clean-up.** The temporary canvas is released in `finally`, as today. The test image is dropped, and its listeners are removed, on every way out. A failure is only logged.
- **Same revision (D3).** Every save writes its own thumbnail together with a new revision. If the save commits first, the comparison drops the repair. If the repair commits first, the save replaces it.
- **Rename.** A rename is prepared from an entry read earlier. Writing that entry's thumbnail would undo a repair that committed meanwhile, without any refusal, because the revision is the same. So the rename takes the thumbnail from the stored entry inside its transaction (§8.2).
- **Healthy thumbnails** are only looked at, not made again and compared. A comparison would write once per project after each browser update, and the F004 check "opening writes nothing" would fail.

## 7. Search and order

Pure functions in `library-view.ts`, tested without a browser:

```text
comparable(text) = NFC, trimmed, spaces collapsed, lower case
matches          = comparable(title) contains comparable(query)
names            = Intl.Collator(numeric)

newest (default) = updatedAt descending, then name A to Z, then id
oldest           = updatedAt ascending,  then name A to Z, then id
name A to Z      = name,                 then updatedAt descending, then id
name Z to A      = name reversed,        then updatedAt descending, then id
samples by date  = their given order
```

They run in one computed value over the list in memory. The names are compared again on each key press; with 200 projects this was not noticeable, so nothing is indexed or delayed. The search uses exact accents (D7). Samples all have the date 0; without their own rule, the order of the sample page would change.

**Names of the orders (D10).** The list shows "Last modified — newest first" and so on. The closed control is 104 px wide, 94 px on phones, and shows "Newest", "Oldest", "A to Z" or "Z to A". Its size and the toolbar stay as they are. Its accessible name stays "Sort projects", and the full name of the chosen order is announced as its value, not only the short text.

**Dates.** `updatedAt` is written in one place each for `save` and `copy`, inside the transaction. Moving, recovering and repairing keep it. The library shows only entries that storage has returned, so an unconfirmed date cannot appear. Whether a save is needed is decided by the existing `dirty` state; choosing *Save* without a change already writes nothing.

## 8. Actions

### 8.1 States

`session/project-change.ts` runs one action and holds what the dialog shows.

```ts
type ChangeState = 'checking' | 'moving' | 'preparing' | 'storing' | 'unknown'

interface ProjectAction<Checked, Ready, Result> {
  check(): Promise<Checked>
  prepare?(checked: Checked, current: () => boolean): Promise<Ready>
  store(ready: Ready): Promise<Result>
}
```

![States of an action](diagrams/09-action-states.svg)

Not drawn: *Checking* ends in the same way as *Moving* when it is cancelled or silent. After a silent move, the project is locked too, until the answer comes.

```text
run(id, action):
  refuse if id is locked
  wait for saves of id that were already started     // 10 s, else "an earlier save is not confirmed"; end
  if id still belongs to an earlier version:
    state = moving; moveEarlierProject(id)           // a write: 10 s, else unknown(move); end
  checked = action.check()                           // only reads: 10 s, else "nothing was done"; end
  ready   = action.prepare(checked, current)         // no limit
  if not current(): end
  state = storing; result = action.store(ready)      // 10 s, else unknown(action)

unknown(write):
  lock id; free the interface; say which write is not confirmed
  when the answer comes: unlock, read the entry again (of the copy, for a duplication), report once
```

- `current()` becomes false for good when the dialog is closed or a step took too long. It is asked after every wait, so a late step starts nothing (INV-6).
- **Moving is not checking.** The check only reads. The move is the F004 transaction `moveEarlierProject`, unchanged: complete or not at all. It gets its own state because it can still finish after a cancellation. The late answer then only updates the card and says that the project can be changed again.
- **Three messages.** `NOTHING_DONE` only after a silent read, when no write is waiting; `RESULT_UNKNOWN` for a silent action; and one that names the earlier save or the move and says that the action was not started. *Export* uses the first and the third in the same way.
- **The lock** is a set of ids in this tab. It is necessary: a duplication that is one transaction would otherwise be queued a second time. Today only a side effect prevents that (spec §2.2). A sample is locked by its own id.
- **Reload.** The lock is gone, but so are the cards. They come back with the list, and the browser runs that read after any write that is still open on the same stores. So the list shows what was stored, or stays "slow". Repeating the action is then the user's new decision. This is protection within a tab, not exactly-once execution; a stored journal would need a new store and is not worth it.
- **Late results** know the project id, not the current dialog or document. They change the card and, by id, a tab. If the deleted project is open in the studio after all, its tab stays, and its next save is refused as in F004.
- `runExclusive` still allows one foreground action at a time. A write without an answer is not a foreground action any more. Opening keeps its own requests.
- An action remembers the dialog it was started from. When it ends, it closes that dialog only if it is still the one shown.

### 8.2 Rename

![Renaming a project](diagrams/05-rename.svg)

| Step | Work |
|---|---|
| Check | Read entry and file; compare the revision early |
| Prepare | Check the file, set the name, pack. As today: unknown fields survive, damaged projects are refused |
| Store | `storage.save`, which compares the revision again in its transaction. For a rename it takes the thumbnail from the stored entry, not from the prepared one (§6) |

`storage.rename` is replaced by `renamedContent(stored, title, current)` and the existing `save`, which gets one option to keep the stored thumbnail. No new way to write is added.

The file keeps being rewritten, although changing only the entry would be faster. An F004 tab that opens the project shows the title in the file and would store the old name with its next save.

### 8.3 Duplicate

![Duplicating a project](diagrams/06-duplicate.svg)

```text
check:  entry = storage.entry(id); missing → say so, remove the card
store:  storage.copy(id, title => next free name)

copy(sourceId, nameFor), inside change():
  entry = entries.get(sourceId), file = files.get(sourceId)
  missing → nothing, report as deleted
  add { id: new, revision: new, title: nameFor(entry.title), updatedAt: now,
        preview, width, height of entry }
  add { id: new, file }
```

- Entry, thumbnail and file come from one transaction, so they belong together (G2).
- The entry of the copy is built from the known fields only. The file keeps everything, but an entry field this version does not know, such as a later link to a server, must not become active for the copy.
- `moveEarlierProject` and `recoverEarlierProject` already copy bytes in exactly this way.
- The file still names the original. `withStoredIdentity` already replaces id and title when such a project is opened, renamed or uploaded, and removes the cloud link. The first save writes them into the file. Until then, an exported copy has the right file name, taken from the entry, and the original's name inside. The export is not repacked to change that: it would lose the guarantee that exports are the stored bytes, and unreadable files could not be exported.
- No unpacking, no packing, no worker and no raster are needed. One file is in memory, and the browser makes its own copy while writing.
- `add` fails instead of replacing if an id existed (INV-3).
- The free name is chosen from the titles in this tab's list. Two tabs may choose the same one; names are not unique.

**Samples and mock cloud items** have no stored file. *Prepare* opens them through the services and packs them; *Store* saves them with `seen = null`. `storeNewProject` is split accordingly, because it packs inside the write today.

### 8.4 Delete

![Deleting a project](diagrams/07-delete.svg)

- The question replaces the content of the project dialog, as the import dialog already does with its question. `DeleteProject.vue` gets the item the user is looking at, and that item's revision is the one compared.
- *Store* is `storage.remove(seen)`, unchanged. The thumbnail is in the entry, so there is nothing else to clean up.
- If it is refused, the same component shows the current name and date and asks again. The new revision counts only after the new confirmation.
- A project of an earlier version is moved first, in the state *moving*. If another tab moved it, the user is asked again.
- The document tab closes through the existing `removeTab`. The queue is empty at that point, and a save from any other tab fails its comparison, so the project cannot return.

### 8.5 Transactions

| Operation | Stores | Compares | Writes |
|---|---|---|---|
| `save` (existing) | `entries`, `files` | Revision, or absence for a new project | Both |
| `remove` (existing) | `entries`, `files` | Revision | Removes both |
| `copy` (new) | `entries`, `files` | Source exists | Adds both |
| `replaceThumbnail` (new) | `entries` | Revision | One field |
| `moveEarlierProject` (existing) | All four | Not moved yet | Moves one project |
| `entry` (new) | `entries` | – | Nothing |

All changing operations go through `change()`, with its version gate and its opening of all four stores. That makes the browser run them one after the other, also across tabs. The table in spec §9 follows from this and from the comparisons above; no lock, delay, date or order of messages takes part. The numbers of §4 decide only what is *shown*.

## 9. Opening and returning

![Opening a local project](diagrams/04-open.svg)

Everything up to the swap is F002 and F004 code and stays. Two additions: the repair of §6 after the studio is shown, and a typed "no longer stored" result from `readStoredProject`, so that `use-documents.ts` can remove the card (FR-OPN-02).

After leaving, the document tab stays, as today. Opening its project again reads it from storage and does not add a tab.

Import and library export do not change. An import appears in the library through its first save.

## 10. Errors

No new error classes and no new storage messages are needed. New texts:

| Situation | Text (final wording during implementation) |
|---|---|
| Checking, moving, preparing, storing | "Waiting for your browser’s storage…", "Updating how this project is stored…", "Preparing…", "Saving…" |
| Earlier save silent | "Your browser has not confirmed the last save of this project yet. It was not renamed." |
| Move silent | "Your browser has not confirmed yet that “Name” was moved to the current library. It was not renamed." |
| Actions locked | "Inkspace is still waiting for the result of your last change to this project." |
| Late result | "“Name” was renamed.", "“Name copy” was added.", "“Name” was deleted.", or the reason why not |
| Delete question | "Delete “Name”? It will be removed from this browser for good." |
| Missing on opening | "“Name” is no longer in this browser." |

Refusals keep the F004 texts, because tests and users know them.

## 11. Memory and resources

| Resource | Rule |
|---|---|
| Entries with thumbnails | One list per tab. About 35 KB each when opaque, up to about 800 KB for a detailed transparent picture at the largest size |
| Project files | Only for the foreground action, one at a time, dropped when it ends |
| Writes without an answer | Keep their data until the browser answers; at most one file per project. They cannot be released earlier, because the browser may still be writing them |
| News numbers | One number per project seen in this tab |
| Rasters | None for the library or its actions on local projects. The temporary preview canvas is released in `finally`, as today. Duplicating a sample uses a small canvas outside the budget, as opening one does today |
| Listeners | One channel and one visibility listener for the lifetime of the app, made once in `use-library.ts` |
| Images | Data addresses inside the page; released with their elements |

At the end of implementation, development servers, browsers and containers are stopped, and temporary builds are removed, following `CLAUDE.md`.

## 12. Interface, accessibility, small screens

- **Dialog.** Name field and *Rename* form a `<form>`, so Enter works. A line for the state is always there, so nothing moves when it fills. *Delete* comes last. Buttons keep their style; the confirming one uses the existing error colour for its text. No shadow, badge or new colour is added.
- **Focus.** `Gallery.vue` offers `focusProject(id)`, which `App.vue` calls after the dialog has closed. It finds the card by id, not by element, because a sorted list moves or replaces elements. If the card is gone, it uses the neighbour that was noted before the deletion. When a card with the focus is moved by a change in another tab, the gallery gives the focus back after the update.
- **Names for screen readers.** The two navigations are called "Pages" and "Library filters". Pictures stay decorative (`alt=""`), because the name is in the same button.
- **Small screens.** Existing breakpoints and 44 px controls stay. The delete question stacks its buttons when they do not fit.
- **Long names.** They are cut in the grid as today and shown in full in the dialog and as a tooltip.

The UX findings come from an Impeccable review of the existing screens (spec §2.3). It proposed no redesign.

## 13. Files

```text
frontend/src/
├── persistence/
│   ├── project-changes.ts            new
│   ├── project-storage.ts            entry, copy, replaceThumbnail, renamedContent;
│   │                                 with __tests__/project-storage.test.ts
│   └── earlier-projects.ts           announces
├── session/
│   ├── project-news.ts               new, with __tests__/project-news.test.ts
│   ├── project-change.ts             new, with __tests__/project-change.test.ts
│   ├── thumbnail-repair.ts           new, with __tests__/thumbnail-repair.test.ts
│   └── studio-session.ts             packing outside storeNewProject
├── features/library/
│   ├── library-view.ts               new, with __tests__/library-view.test.ts
│   ├── project-title.ts              new, with __tests__/project-title.test.ts
│   ├── ProjectThumbnail.vue          new
│   ├── DeleteProject.vue             new
│   ├── Gallery.vue, ProjectInformation.vue, use-library.ts
├── app/
│   ├── use-project-actions.ts, use-documents.ts, stored-projects.ts, App.vue
├── editor/rendering/renderer.ts      size of previews
├── shared/Dropdown.vue               short text, width of the list
└── styles/app.css                    frame, checkerboard, dialog line
frontend/tests/
├── library.spec.ts                   new: finding, thumbnails, tabs, focus, states
└── project-storage.spec.ts, project-dialogs.spec.ts, visual.spec.ts, …
```

`project-change.ts` and `thumbnail-repair.ts` are in `session/`, next to the save queue and the 10 s limit they build on. Name rules stay apart from the preset rules of F003, which have another limit and forbid repeated names.

## 14. Compatibility

- **F004 tabs.** They read and write the same stores with the same fields. A repair keeps the revision, so their saves still pass. A copy is a normal project for them, because `withStoredIdentity` is F004 code.
- **Earlier builds.** Nothing changes behind the fence of F004. The opt-in `earlier-builds` check runs again, because `earlier-projects.ts` is touched.
- **Files.** Not touched. The opt-in `compat` check runs once against `dd5e34a`.
- **Going back** to the F004 build loses nothing.

## 15. Testing

| Level | Covers |
|---|---|
| Unit (Vitest) | Name rules; search, orders and ties; copy names; which answer is newer; states, limits, locks and late answers with a controlled clock; whether a thumbnail is good and when a repair stops; what `save`, `copy` and `replaceThumbnail` compare and write, on simple in-memory stores; preview sizes and release of the canvas |
| Browser, three engines | Everything that needs IndexedDB, several tabs, focus or real images: `library`, `project-storage`, `project-files`, `studio` |
| Dialogs and accessibility | `project-dialogs`: each state at 360 and 1440 px in both themes; axe in Chromium |
| Screenshots | The new ones of D6, for Windows and Linux; all others unchanged |
| Opt-in | `earlier-builds`, `compat`, and a recorded timing with 200 projects |

- The in-memory stores show the rules of an operation, not transactions. Vitest has no IndexedDB, so atomicity, overlaps and storage failures are tested in browsers, as in F004.
- **Overtaken answers.** A test holds one answer of a read inside the page, lets the deletion or rename finish, and then releases the read. It records every card that appears, so a card that returns for a moment fails too.
- **Repair.** The check of the stored thumbnail is held, then the document is switched, changed, left or copied. The stored pictures of all projects are compared.
- **Counting.** The method of the F004 test "a start reads no project file" is extended: calls on `entries` and `files`, read-write transactions, calls of `toDataURL`, and unpacking.
- **Order.** Overlaps use `holdProjectChanges`, which holds a store until the test releases it. States are held by withholding one answer. No new test waits for a fixed time.
- **Same elements.** Cards are marked in the page before an update and looked for afterwards (AC-10).
- **Other tabs.** Tests wait for the visible card or for the counted read, never for "enough time". That nothing was read is checked after a later, visible signal.
- **D9 and D10.** Shared helpers `confirmDelete` and `keepProject` in `studio-actions.ts` replace the handling of the browser's question. The expected texts and stored data in those tests stay. `dropdown.spec.ts` gets the new option names and its two open-list screenshots.

## 16. Decisions and alternatives

| ID | Decision | Alternative and why not |
|---|---|---|
| TD-1 (D1) | Thumbnails stay in the entry | Own store: smaller list, but a new database version, two reads per card and a way to get out of step |
| TD-2 (D2) | Copy bytes in one transaction | Unpack and pack: slow, needs memory, may lose what it does not know |
| TD-3 (D3) | Repair keeps the revision | New revision: conflicts in other tabs just from opening |
| TD-4 | Repair on opening | Repair for all in the library: would decode every project. A background job: competes with drawing |
| TD-5 (D8) | One message with an id | `liveQuery`: whole list per save. Entry in the message: could be older than what is stored |
| TD-6 | States in `session/project-change.ts` | Inside `use-project-actions.ts`: not testable without the app, and it would mix three concerns |
| TD-7 | Lock per project until the answer, in memory | A fixed copy id for retries: solves duplicates only. A stored journal: new store, new failure cases |
| TD-8 | No list virtualization | 200 cards respond within a frame or a few; more is not measured and not promised |
| TD-9 (D6) | Transparent canvas recognised by PNG | A new field: would be missing for all existing projects |
| TD-10 | Count news per project to order answers | Compare dates: clocks go back. Compare revisions: they have no order. Only one read at a time: an own result can still overtake it |
| TD-11 | Rename keeps the thumbnail stored at that moment | Write the one read earlier: silently undoes a repair |
| TD-12 (D10) | Short text in the closed sort control | Full names there: wider toolbar and new versions of all library screenshots |

## 17. Diagrams and documentation

The diagrams of this design are in [`diagrams/`](diagrams): an SVG and its Archify source for each. To change one, edit the JSON, then run `finalize` and `export-svg.mjs` of the Archify skill as described in [`docs/architecture/README.md`](../../docs/architecture/README.md).

To update during implementation:

| File | Change |
|---|---|
| `docs/flows/01-user-journey` (JSON, SVG) | Library as the place to find and manage projects |
| `docs/flows/04-autosave-recovery` (JSON, SVG) | Library follows other tabs. Conflict handling itself is unchanged |
| `docs/flows/README.md`, `docs/architecture/README.md` | Source notes for new modules and the channel |
| `README.md`, `frontend/STUDIO.md`, `CLAUDE.md` | Library rules, permanent deletion, the `library` spec in the table of specs |
| `docs/tasks.md` | F005 as complete, only after CI |

Not changed: `docs/architecture/system` and `docs/architecture/database`, because stores, services and connections stay, and `07-import-export`, because files stay.
