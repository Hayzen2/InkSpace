# F005 — Project Library and Management: Specification

| Field | Value |
|---|---|
| Feature | F005 — Project Library and Management (original F008) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Suggested branch | `feat/005-project-library-and-management` |
| Status | Approved on 2026-12-26, including decisions D1 to D10 (§16). Implemented, verified and merged into `main` on 2026-12-27, see [verification-log.md](verification-log.md) |
| Audit | 2026-12-26, `main` at `66b3054` (F004 merged, clean tree) |

"F004" with a requirement number means the [F004 specification](../004-native-project-format-and-local-persistence/spec.md). Its rules stay in force and are not repeated here.

## 1. Overview and objectives

The library already lists, opens, renames, duplicates, exports and deletes real local projects. F004 made those changes safe. F005 finishes the feature: it fixes what is wrong or unclear in daily use, and does not replace what works.

Objectives:

1. The library shows what is stored, also when another tab changes it.
2. Every thumbnail shows its own project, complete and undistorted.
3. A project can be found by the name the artist remembers.
4. Projects are ordered by the last change that was really stored, or by name.
5. Rename, duplicate and delete say what they are doing, can be cancelled while that is still safe, and never claim something that is not known.
6. Opening the library stays cheap, whatever the size of the projects.

## 2. Current implementation

### 2.1 Works and is reused

| Area | Where |
|---|---|
| The list comes from the `entries` store and reads no project file | [`project-storage.ts`](../../frontend/src/persistence/storage/project-storage.ts), [`use-library.ts`](../../frontend/src/features/library/composables/use-library.ts) |
| Loading, slow, blocked, failed, newer-version and empty states; an unknown library is never called empty | `use-library.ts`, [`Gallery.vue`](../../frontend/src/features/library/components/Gallery.vue) |
| Cards, grid and list, source filters, search field, sort dropdown, information dialog | `Gallery.vue`, [`ProjectInformation.vue`](../../frontend/src/features/library/components/ProjectInformation.vue) |
| Rename, delete and save compare the seen revision in the transaction that makes the change | `project-storage.ts` |
| A stale delete is refused and asks again with the current title and date | [`use-project-actions.ts`](../../frontend/src/app/composables/use-project-actions.ts) |
| Thumbnails are made from the visible layers with each saved snapshot and stored in the same transaction | [`renderer.ts`](../../frontend/src/editor/rendering/renderer.ts), [`autosave.ts`](../../frontend/src/session/saving/autosave.ts) |
| The latest opening wins; a failed one keeps the open document; leaving asks about unsaved work | [`open-requests.ts`](../../frontend/src/session/documents/open-requests.ts), [`leave-document.ts`](../../frontend/src/session/documents/leave-document.ts) |
| Import, and export of the stored bytes | [`use-documents.ts`](../../frontend/src/app/composables/use-documents.ts), [`stored-projects.ts`](../../frontend/src/app/stored-projects.ts) |

**Simulated:** the *Mock cloud* filter, demo sign-in and uploads exist for the session only. **Samples** are fixed pictures that open as new projects. Both stay as they are.

### 2.2 Confirmed gaps

Reproduced on 2026-12-26 with a production build of `66b3054` in Chromium, Firefox and WebKit, unless marked *code* (read from the source, not run).

| Gap | Kind | Evidence |
|---|---|---|
| **G1** The library does not notice other tabs | Missing | A project created in tab B was not listed in tab A, which showed its library |
| **G2** A duplicate can get an outdated thumbnail | Defect | Tab B drew on the project; tab A duplicated it. The copy had the new artwork and the old thumbnail |
| **G3** Thumbnails of tall canvases are squashed | Defect | An 800 × 4000 canvas gave a 360 × 720 thumbnail; the correct shape is 1:5 |
| **G4** A damaged thumbnail shows the browser's broken-image symbol | Defect | Missing thumbnails do get a placeholder |
| **G5** Cards crop the artwork, and transparency looks like a plain colour | Limitation | Portrait pages show only their middle; transparent areas show the card colour |
| **G6** Search treats spaces and Unicode literally | Defect | " untitled " and three spaces find nothing. "Café" typed with a single é does not find a title stored with a combining accent |
| **G7** Slow preparation of a rename is reported as an unknown storage result | Defect | With the file check held for 10 s, the dialog said "does not know yet whether this worked", although nothing was being written |
| **G8** Running actions are invisible in the dialog | Defect | During a duplication there was no status and no toast, and all buttons looked available |
| **G9** A finished action closes a dialog the user opened since | Defect | Duplicate, Escape, *New canvas*: that dialog vanished when the copy was stored |
| **G10** The delete question does not name the project | Defect | "Delete this project from this browser?" |
| **G11** Rename: Enter does nothing, and an unchanged name writes a new revision | Defect | Both observed |
| **G12** The keyboard focus is lost | Defect | After a delete in all three browsers, after a rename in WebKit |
| **G13** Equal dates or names have no fixed order; "Canvas 10" comes before "Canvas 2" | Defect, *code* | The sort compares one value only |
| **G14** A late failure is silent; a project found missing when opened stays listed | Defect, *code* | The late handler only refreshes the list; `openStored` only shows a message |
| **G15** Search, filter, order and view are reset on each visit | Limitation, *code* | They live in a component that is recreated |

**The F004 limitation about duplicating.** Its log says that the 10 s limit also counts packing. This is confirmed in the code: `duplicate` puts `storeNewProject`, which packs, inside the limit. G7 is the same fault for rename, and there it also covers reading and checking the file.

**Checked, not a defect.** Pressing *Duplicate* again after an unknown result stored only one copy in all three browsers. The second attempt stops while reading, because the first write still blocks the database. That is a side effect, not a rule. FR-OPS-04 makes it one within a tab.

**Already right.** Saving a document without a reported change writes nothing, moving a project of an earlier version keeps its date, and export file names come from the library title (*code*). F005 keeps this.

**Measured:** 200 entries with typical thumbnails (35 KB each) were read in 44 to 50 ms in Chromium. A detailed transparent thumbnail takes 290 KB, and 806 KB at the largest size.

### 2.3 UX review

The existing library was reviewed with Impeccable, from screenshots at 1440 px (light) and 390 px (dark). It is calm, the artwork leads, and controls are 44 px on small screens. No redesign is needed. The findings are G4, G5, G8, G10 and G12, plus one from the accessibility scan: the filter navigation has no name of its own. *Recent* and *Local* show nearly the same projects. This is noted and left alone.

## 3. Scope

**In scope:** the gaps above, rules for every library operation, tests, and matching documentation.

**Out of scope**

| Item | Owner |
|---|---|
| Several documents in memory, tab behaviour in the studio | F006 |
| Checkpoints, older versions, rescue of damaged projects | F008 |
| Real cloud projects, synchronization, quotas, server-side "safe deletion" | F020 to F022 |
| Offline start of the app | F023 |
| Storage usage display, saved view preferences | F024 |
| Tiled rasters, workers, memory calibration, large-canvas measurements | F029 |
| Folders, tags, bulk actions, trash, sharing, collaboration, animation | Not in the backlog for local projects |

No change to the file format, the database version, the backend, Rust or Docker, and no new dependency. The local library lives in the browser only. No server takes part in it.

## 4. User stories

| ID | Story |
|---|---|
| US-01 | As an artist, I recognise each project by its picture and name, and open it with one click. |
| US-02 | As an artist with many projects, I find one by typing part of its name. |
| US-03 | As an artist, I rename a project without risking its artwork. |
| US-04 | As an artist, I duplicate a project to try something, and the original stays as it is. |
| US-05 | As an artist, I delete a project only after seeing which one it is. |
| US-06 | As an artist with two tabs, I see the same library in both. |
| US-07 | As an artist using a keyboard, a screen reader or touch, I can do all of this. |

## 5. Functional requirements

### 5.1 Library (FR-LIB)

- **FR-LIB-01.** The library lists local projects from their stored entries, including projects of earlier versions that could not be moved. It reads, unpacks and decodes no project for this.
- **FR-LIB-02.** A card shows thumbnail, name, source and "Modified" with the date of the last stored change. The project dialog also shows the time and the canvas size. A project without a name is shown as "Untitled"; the stored name is not changed.
- **FR-LIB-03.** The loading, slow, blocked, failed, newer-version and empty states of F004 stay.
- **FR-LIB-04.** When a save, import, rename, duplication or deletion in this tab ends, its result updates the affected card without reading the list. If the result came late, only that project is read again.
- **FR-LIB-05.** While the library or the home page is visible, a change in another tab appears without a reload. When the page becomes visible again, the list is read once.
- **FR-LIB-06.** A project with an open document tab in this browser tab has the word "Open" in its detail line.
- **FR-LIB-07.** Local projects, samples and mock cloud items stay distinguishable by source, and the filters stay. Samples and mock items cannot be renamed or deleted.
- **FR-LIB-08.** Filter, search text, order and view stay as chosen until the page is reloaded.
- **FR-LIB-09.** An update changes only the cards it concerns. Other cards are not recreated, and their thumbnails do not flash.
- **FR-LIB-10.** What the library knows about a project never goes back in time. A list, a single entry or a result that was requested before newer news about that project is not shown for it; the project is read again instead. A confirmed deletion is final: no earlier read brings the card back, not even for a moment. News that arrives during a read is not lost.

### 5.2 Dates (FR-DAT)

- **FR-DAT-01.** The library shows and sorts by the existing `updatedAt`. It changes only with a stored change:

| Gets a new date | Keeps its date |
|---|---|
| Creating a project | Opening it, or moving between pages and tabs |
| Saving changed artwork, layers, canvas or name | Saving without a change |
| Renaming | Repairing its thumbnail |
| Duplicating: the copy only | Duplicating: the original |
| Importing: the new project | Exporting |
| | Moving or recovering a project of an earlier version |
| | A failed, refused or cancelled change |
| | Refreshing the library |

- **FR-DAT-02.** A new date appears only after storage has confirmed the change. After an unknown result, the date shown is the one read from storage once the answer is there.
- **FR-DAT-03.** "Without a change" means that the document has reported none since it was last stored. Drawing and undoing are changes, even if the picture looks the same again.

### 5.3 Thumbnails (FR-THM)

- **FR-THM-01.** As today, a thumbnail is made from the visible layers when a snapshot is taken for saving, and is stored with that snapshot.
- **FR-THM-02.** It keeps the shape of the canvas. It is scaled evenly to fit 360 × 720 px, and each side has at least 1 px. Opaque canvases are stored as JPEG with today's quality, transparent ones as PNG.
- **FR-THM-03.** A card of a local project shows the whole thumbnail inside the existing 8:5 frame. Transparent artwork has the checkerboard of the canvas behind it. Samples and mock cloud items keep their present look.
- **FR-THM-04.** A missing thumbnail, or one that cannot be shown, is replaced by the existing placeholder of the same size.
- **FR-THM-05.** When a local project is opened, its thumbnail is made again only if it is missing, cannot be loaded, or does not have the shape of the canvas. This changes nothing but the thumbnail: file, name, date and revision stay. If the project has changed or was deleted meanwhile, nothing is stored. A failure is not shown and never disturbs the document.
- **FR-THM-06.** The library never opens a project to make a thumbnail.
- **FR-THM-07.** Making a thumbnail uses one small temporary canvas, released at once. It never runs during a stroke, undo or redo, and it never delays a save.
- **FR-THM-08.** A repair belongs to one project, one opening of it and one state of its artwork. Its picture is taken only while exactly that document is open, unchanged, bound to that stored project and not marked as possibly damaged. This is checked again after every wait. A document opened as a copy or recovered never repairs the project it came from.

### 5.4 Search and order (FR-FND)

- **FR-FND-01.** Search finds names that contain the text. Upper and lower case, spaces at the ends, repeated spaces and the Unicode form of a character make no difference. Accents do.
- **FR-FND-02.** A search text of spaces only counts as empty.
- **FR-FND-03.** Without a match, the library says so and offers to clear the search.
- **FR-FND-04.** There are four orders: *Last modified — newest first* (the default), *Last modified — oldest first*, *Name — A to Z* and *Name — Z to A*. Names are compared in the language of the browser, with numbers by value: "Canvas 2" comes before "Canvas 10".
- **FR-FND-05.** Equal dates are ordered by name from A to Z, equal names by the newest change, and what is still equal by project id. Samples have no date and keep their given order when sorted by date.
- **FR-FND-06.** Projects that change, appear or disappear are filtered and ordered in the same way at once.

### 5.5 States of an action (FR-OPS)

Rename, duplicate and delete go through these states. *Moving* and *Preparing* are skipped when they are not needed.

| State | What happens | Closing the dialog | After 10 s without an answer |
|---|---|---|---|
| Checking | Waits for saves of this project that this tab has already started. Reads what is stored. Writes nothing itself | Cancels the action | The action ends for good. A silent read: "nothing was done". A silent earlier save: that save is not confirmed yet, and the action was not started |
| Moving | Only for a project of an earlier version: moves it into the current stores (F004 FR-DB-06). **This writes** | Cancels the action, not the move | The result of the *move* is unknown. The action ends for good |
| Preparing | Works on data already read; storage is not involved | Cancels the action | No limit; it is not a storage problem |
| Storing | The transaction of the action was requested | Only hides the dialog | The result of the *action* is unknown. It is not repeated |
| Finished | Stored, refused or failed | – | – |

- **FR-OPS-01.** The dialog names the state in a status line and disables what cannot be used. It keeps its size.
- **FR-OPS-02.** An action that was cancelled or has ended early never goes on to rename, duplicate or delete, whatever is answered later. A move that was already requested may still finish; it is complete or did not happen, and changes neither content nor date.
- **FR-OPS-03.** Only silence after a write was requested is called an unknown result, and the message names that write. "Nothing was done" is said only if no write of this project is waiting for an answer.
- **FR-OPS-04.** While the result of a move or an action is unknown, this tab starts no other rename, duplication or deletion of that project and says why. Other projects are not affected. Nothing is repeated automatically.
- **FR-OPS-05.** A late answer ends the lock, updates the card and is reported at most once, as what it was: success, refusal or failure. It may close the document tab of a deleted project or rename its tab, but it never touches a newer dialog or the open document.
- **FR-OPS-06.** A finished action closes its own dialog only. It never closes or changes another one.
- **FR-OPS-07.** The lock lives in the memory of one tab. After a reload, actions are possible only on projects that were read from storage since. Inkspace does not promise that an action happens exactly once across reloads: a user who repeats a duplication after a reload can get two copies.

### 5.6 Renaming (FR-REN)

- **FR-REN-01.** A name is stored in Unicode form NFC, without spaces at the ends and with single spaces inside. It must not be empty and has at most 100 characters as counted by the browser's text field, as today. All other characters are allowed.
- **FR-REN-02.** Several projects may have the same name. The name never identifies a project.
- **FR-REN-03.** *Rename* is available when the cleaned name is valid and differs from the stored one. Enter does the same as the button. Closing the dialog discards the text.
- **FR-REN-04.** The rename compares the revision shown in the dialog (F004 FR-INT-08). A refusal keeps the dialog open and shows the current state.
- **FR-REN-05.** After a rename, card, document tab and project file have the new name. The thumbnail is the one stored at that moment, so a repair that finished meanwhile is kept.
- **FR-REN-06.** A damaged or unreadable project is not renamed, and the reason is shown, as in F004.
- **FR-REN-07.** An imported name longer than 100 characters stays until the user changes it.

### 5.7 Duplicating (FR-DUP)

- **FR-DUP-01.** Duplicating a local project copies its last stored version. File, thumbnail and size are read and written in one transaction, and the file is copied byte for byte, without unpacking or packing. Layers, artwork, resolution, background and information unknown to this version are all kept.
- **FR-DUP-02.** The copy of "Name" is called "Name copy", then "Name copy 2", "Name copy 3" and so on: the first one not used by a listed local project. Copying a copy continues the same series. A long name is shortened so that the result has at most 100 characters.
- **FR-DUP-03.** The copy has its own id, revision and date and no active cloud link. Its library entry decides its id and name, whatever the copied file says (F004 FR-DB-10). Its first save writes both into the file. Original and copy never affect each other.
- **FR-DUP-04.** Work that is not stored is not in the copy. Reaching the library already required storing it or giving it up (F004 FR-INT-07).
- **FR-DUP-05.** A damaged or unreadable project is copied as it is. The existing warning or explanation appears when the copy is opened.
- **FR-DUP-06.** Samples and mock cloud items have no stored file. They are opened and packed as today while *Preparing*, then stored as new projects.
- **FR-DUP-07.** If storage is full or fails, no copy exists, and the original is unchanged.

### 5.8 Deleting (FR-DEL)

- **FR-DEL-01.** Deleting asks inside the project dialog. The question contains the project's name and says that this cannot be undone. *Keep project* has the focus.
- **FR-DEL-02.** The deletion compares the revision shown with the question. If the project has changed, it stays, and a new question shows the current name and date (F004 FR-INT-10).
- **FR-DEL-03.** Entry, thumbnail and file are removed in one transaction. The note that an earlier project was moved stays, so old tabs cannot bring it back (F004 FR-DB-08).
- **FR-DEL-04.** Saves of this tab that are already queued end first. Later saves from any tab are refused (F004 FR-INT-05).
- **FR-DEL-05.** The project's document tab in this browser tab closes. A tab that is editing the project keeps its work and offers a copy, as in F004.
- **FR-DEL-06.** Deletion is permanent. There is no trash.

### 5.9 Opening, returning, import and export (FR-OPN)

- **FR-OPN-01.** Opening uses the existing requests. The latest choice wins, and a failed, refused or cancelled opening leaves the open document and the stored project unchanged.
- **FR-OPN-02.** If a project no longer exists when it is opened, the message says so and its card disappears.
- **FR-OPN-03.** Opening a project whose tab already exists shows that tab again and adds none.
- **FR-OPN-04.** Returning to the library stores or asks first, as in F004. It never waits for the list.
- **FR-OPN-05.** An imported or recovered project appears under its own id once it is first stored.
- **FR-OPN-06.** *Export* in the library stays a download of the stored bytes, also when they cannot be read, and changes nothing. The file is named after the project's current name in the library.

### 5.10 Interface (FR-UX)

- **FR-UX-01.** Existing layout, components, fonts, icons and colours stay. The studio and the welcome page do not change, except that recent projects there follow FR-LIB-02 and FR-THM-03. The closed sort control and the toolbar keep their size at every width. The control shows a short form of the chosen order; the open list shows the full names.
- **FR-UX-02.** Everything works by keyboard. When a dialog closes, the focus returns to the project's options button, also if the card has moved. After a deletion it goes to the next card, else the previous one, else *New canvas*.
- **FR-UX-03.** Filters and page navigation have different names for screen readers. States and results are announced, and the sort control announces the full name of the chosen order.
- **FR-UX-04.** Controls are at least 44 px high on touch screens and narrow windows. Everything fits from 360 px, in both themes.
- **FR-UX-05.** No update, state or thumbnail changes the size of a card, toolbar or dialog while the user is in it. A dialog may change its size only when its content is replaced by the delete question. Reduced motion is respected.

## 6. Non-functional requirements

These are checked by counting, not by time.

- **NFR-01 Start.** Opening the library causes one read of the entry list, no read of a project file, no write, and no making of a thumbnail. Looking for projects of earlier versions reads ids only. If some are found, they are moved after the list is shown: one transaction each, one at a time, without unpacking. These are the only writes a start may cause.
- **NFR-02 Search and order.** Searching, sorting, filtering and changing the view read nothing from storage, also with 200 projects. Cards that stay visible are not recreated.
- **NFR-03 Changes in other tabs.** One change causes one read of one entry. Several changes to a project that is waiting to be read cause one read. A hidden page, or one that shows the studio, reads nothing.
- **NFR-04 Work per action.**

| Action | Reads of a project file | Unpack and check | Pack | Transactions that write | List reads |
|---|---|---|---|---|---|
| Open, healthy thumbnail | 1 | 1 | 0 | 0 | 0 |
| Open, thumbnail to repair | 1 | 1 | 0 | 1 | 0 |
| Rename | 1 | 1 | 1 | 1 | 0 |
| Duplicate a local project | 1 | 0 | 0 | 1 | 0 |
| Delete | 0 | 0 | 0 | 1 | 0 |

A project of an earlier version that still waits to be moved needs one more transaction for the move. Moving, duplicating and exporting never unpack a stored project, so they also work for unreadable ones. Where a file is unpacked, the F004 checks and limits apply.

- **NFR-05 Memory.** Library actions on local projects create no raster. One action runs in the foreground, with one project file. A write without an answer keeps its own data until the answer comes, because the browser may still need it; at most one file per project is held this way, and it does not count as the foreground action. Everything else is released when an action, a repair or a read ends, also after a failure or cancellation. The library holds no object URLs, canvases or files. The raster budget of F002 is unchanged.
- **NFR-06 Independence.** Everything for local projects works offline once the app is loaded, and never needs the backend.
- **NFR-07 Regression.** F001 to F004 behaviour stays, except where §16 says so. No assertion is weakened.

Requirements are checked by counting operations with 200 projects. Timings are recorded for information and decide nothing. Larger workloads belong to F029.

## 7. Business rules

1. A project is identified by its stored id. Names, dates and what the file says never identify it.
2. "Last modified" means the last stored change (FR-DAT-01). It is for display and sorting only and never decides a conflict.
3. A thumbnail is derived data. It may be replaced at any time and never decides a conflict.
4. A copy contains what is stored, not what is on a screen.
5. A message from another tab is only a reason to look. Only the comparison inside a transaction decides.

## 8. Data integrity invariants

| ID | Invariant |
|---|---|
| INV-1 | Everything that replaces, renames or deletes a project compares the seen revision in the transaction that changes it |
| INV-2 | Entry and file are written and removed together |
| INV-3 | A new project never uses an existing id |
| INV-4 | A deleted id never returns to the library |
| INV-5 | All writes go through `change()`, so a newer database is never changed |
| INV-6 | An action that was cancelled or ended before *Storing* has not renamed, duplicated or deleted anything and never will. Only a requested move of an earlier project can still finish |
| INV-7 | Repairing a thumbnail changes no other field and no file, and stores only a picture of the revision it replaces the thumbnail of |
| INV-8 | A message between tabs contains only a project id and never leads to a write |
| INV-9 | A date never decides whether something may be written or which result is newer |

INV-1 to INV-5 come from F004.

## 9. Concurrent operations

The transaction that commits first takes effect. "Refused" means that nothing changes and the user is told.

| First ↓ then → | Save | Rename | Delete | Duplicate | Thumbnail repair |
|---|---|---|---|---|---|
| **Save** | Refused in another tab; in order within one tab | Refused, shows current | Refused, asks again | Copies the new version | Dropped |
| **Rename** | Refused, offers a copy | Refused, shows current | Refused, asks again | Copies under the new name | Dropped; made at the next opening |
| **Delete** | Refused, offers a copy | Refused, card disappears | "Nothing left to delete" | Nothing copied, card disappears | Dropped |
| **Duplicate** | Both take effect | Both take effect | Both; the copy stays | Two copies, if each was asked for | Both take effect |
| **Thumbnail repair** | Both; the save brings its own | Both; the rename keeps the repaired one | Both take effect | Copies the repaired one | The same result twice |

| Opening a project and… | Result |
|---|---|
| Delete commits before it is read | Not opened, message, card disappears |
| Delete commits after it was read | It opens; its next save is refused and offers a copy |
| Rename or save commits after it was read | It opens; its next save is refused |

| What the library is doing | What happens meanwhile | Result |
|---|---|---|
| Reading one project | It is deleted, renamed or saved here | The earlier answer is not shown; the project is read again |
| Reading one project | Another tab announces a change of it | It is read once more afterwards |
| Reading the list | A project is deleted, renamed, saved or announced | The list is shown without its older state of that project, which is then read by itself |
| Reading the list | The list is requested again | Only the later list is shown |
| Waiting for a late answer | The project was read again since | The late answer is not shown as the state; the project is read again |

| Repairing a thumbnail and… | Result |
|---|---|
| Another document is opened, or this one is left | Before the picture is taken: nothing is stored. After: it is stored only if the revision is still the same |
| Something is drawn or renamed in the studio | Nothing is stored; the next save brings a thumbnail |
| The document becomes a copy | Nothing is stored for the original |
| Making the picture fails | Nothing is stored or shown |

*Refused in another tab* covers save, rename and delete that start from an older revision. Within one tab, library actions wait for queued saves first.

## 10. Errors and recovery

F004 §7 stays. In addition:

| Situation | Behaviour |
|---|---|
| Storage does not answer a read | "Nothing was done", the action ends |
| A save of this tab has no answer yet | Said so; the action was not started. Whether the save worked is not claimed |
| Storage does not answer while moving an earlier project | "It is not known yet whether this project was moved. It was not renamed" (or duplicated, or deleted); its actions are locked until the answer |
| Storage does not answer while storing | Result unknown; the project's actions are locked; the late answer is reported |
| Storage full, aborted or unavailable | The F004 message; nothing changed |
| Project changed elsewhere | Current name and date shown; rename or delete needs a new decision |
| Project deleted elsewhere | Said once; the card disappears |
| Thumbnail cannot be shown | Placeholder; made again when the project is next opened |
| Messages between tabs not supported or lost | The library is current at the next visit, or when the page becomes visible again |

## 11. Edge cases

| Case | Result |
|---|---|
| Name of spaces only, or cleaned to the same name | *Rename* stays unavailable |
| Name with emoji, right-to-left text, line breaks or `<b>` | Shown as text; line breaks become spaces |
| "Hard copy" is duplicated | "Hard copy 2" |
| Two tabs duplicate at the same moment | Two copies, possibly with the same name |
| A copy is exported before it is ever changed, then imported | The import shows the name inside the file, which is the original's (§15) |
| Project of an earlier version that cannot be moved | Listed and exportable. Rename, duplicate and delete try the move first and show why it failed |
| Delete, while the last save of this tab is still waiting | The save ends first; its new revision then counts as a change, and the question comes again |
| Another tab changes a project while its dialog is open here | The dialog keeps what the user saw; the action is refused and shows the new state |
| Card moves while another tab saves | It moves once to its place; the focus stays on it |
| Very wide canvas (4096 × 1) | Thumbnail 360 × 1, shown complete |
| Newer database | Listing and opening as in F004; every action and repair is refused, and no repair picture is made |
| Drawing something and undoing it | Counts as a change and gets a new date |
| The clock was set back | A newer change can show an older date and sort lower. Nothing else is affected |
| Reload while a result is unknown | The browser finishes or drops the write. The list is read behind it, so it shows what is stored |
| *Duplicate* for an unreadable project of an earlier version | It is moved, then copied, both without reading its content |
| Rapid clicks on several cards | Only the last project opens |

## 12. Compatibility

- Database version 2, its stores and fields stay. An F004 build in another tab works with everything F005 stores.
- An F004 tab sends no messages. Its changes appear when this page becomes visible again or the library is visited.
- Project files do not change. Copies follow the identity rule that F004 already uses for recovered projects.
- Squashed thumbnails that are already stored are replaced when the project is next opened or saved.

## 13. Acceptance criteria

Browser criteria apply to Chromium, Firefox and WebKit unless stated.

| ID | Criterion | Requirements |
|---|---|---|
| AC-01 | With 200 stored projects, a start reads the entry list once and no file, writes nothing and makes no thumbnail | FR-LIB-01, FR-THM-06, NFR-01 |
| AC-02 | Card and dialog show name, source, date after "Modified", canvas size and time; an empty stored name shows as "Untitled" and stays stored as it is | FR-LIB-02 |
| AC-03 | The existing checks of the loading, slow, blocked, failed, newer and empty states pass unchanged | FR-LIB-03 |
| AC-04 | Create, save, import, rename, duplicate and delete each update the library without reading the list again, apart from the one read when the page is visited | FR-LIB-04, FR-OPN-05, NFR-04 |
| AC-05 | With the library visible in tab A, create, save, rename, duplicate and delete in tab B show up in A; each causes one entry read and no list read | FR-LIB-05, NFR-03 |
| AC-06 | A hidden page and a page in the studio read nothing when another tab saves; on becoming visible, the library reads the list once. Without `BroadcastChannel` the same visit shows the current state | FR-LIB-05, NFR-03 |
| AC-07 | A project with a document tab says "Open"; closing the tab removes the word | FR-LIB-06 |
| AC-08 | Samples and mock items offer neither rename nor delete, and the filters work as before | FR-LIB-07 |
| AC-09 | Filter, search, order and view survive a visit to the studio and to Home | FR-LIB-08 |
| AC-10 | After a rename and after a change in another tab, all other cards are the same page elements as before | FR-LIB-09, NFR-02 |
| AC-11 | Thumbnail sizes: 800 × 4000 gives 144 × 720, 1280 × 800 gives 360 × 225, 4096 × 1 gives 360 × 1; hidden layers are missing from the picture | FR-THM-01, 02 |
| AC-12 | A portrait, a tall and a transparent project show completely in the frame, with a checkerboard behind the last; cards of all shapes have the same size | FR-THM-03, FR-UX-05 |
| AC-13 | A missing and a damaged thumbnail both show the placeholder at the same size | FR-THM-04 |
| AC-14 | Opening a project with a missing, damaged or wrongly shaped thumbnail repairs it, and every other stored field and the file stay identical; opening a healthy one writes nothing | FR-THM-05, NFR-04, INV-7 |
| AC-15 | A repair that overlaps a save, a rename or a deletion never replaces newer data and never brings a project back. A failing repair shows nothing, and the document can be edited and saved | FR-THM-05 |
| AC-16 | Making thumbnails leaves the number of rasters as before; none is made during a stroke or undo | FR-THM-07 |
| AC-17 | Search ignores case, outer and repeated spaces and Unicode form, respects accents, and treats spaces only as empty. No match offers *Clear search* | FR-FND-01 to 03 |
| AC-18 | Newest first is the default. All four orders give one fixed result for equal dates and names, whatever the order they were read in; "Canvas 2" comes before "Canvas 10" from A to Z and after it from Z to A; samples keep their order. The open list shows the full names of the orders, the closed control the short ones, and assistive technology gets the full name of the chosen one | FR-FND-04, 05, FR-UX-01, 03 |
| AC-19 | With a search active, a project renamed or created in another tab appears or disappears according to the search | FR-FND-06 |
| AC-20 | Searching, sorting, filtering and changing the view with 200 projects read nothing from storage | NFR-02 |
| AC-21 | With each state held, the dialog names it, its size stays the same, and only valid controls are available | FR-OPS-01, FR-UX-05 |
| AC-22 | A held read ends with "nothing was done", and after its release nothing is stored. Preparing held for more than 10 s shows no error and goes on. Neither is called unknown | FR-OPS-02, 03, INV-6 |
| AC-23 | Closing the dialog while checking or preparing stores nothing, also after the held step goes on | FR-OPS-02, INV-6 |
| AC-24 | While storing is held for more than 10 s, the result is called unknown, the project's actions are locked, and after the release exactly one change exists. A late success and a late failure are each reported once | FR-OPS-02 to 05 |
| AC-25 | A dialog opened after an action was hidden stays open when the action ends | FR-OPS-06 |
| AC-26 | Name rules: spaces, NFC, empty, 100 characters, emoji, markup, and a longer imported name | FR-REN-01, 07 |
| AC-27 | An unchanged name writes nothing; Enter renames; closing discards; two projects may share a name | FR-REN-02, 03 |
| AC-28 | After a rename, card, document tab, entry and file have the name, the date is new, and a reload shows the same | FR-REN-05 |
| AC-29 | A rename based on an older revision, or of a damaged project, changes nothing and explains itself | FR-REN-04, 06 |
| AC-30 | A copy has identical file bytes, thumbnail and size, and its own id, revision, name and date. Editing, renaming and deleting either one leaves the other byte-identical | FR-DUP-01, 03 |
| AC-31 | Copying from a library that has not noticed a later save gives a copy whose thumbnail and file belong together | FR-DUP-01 |
| AC-32 | Copy names follow the series, continue it for copies of copies, and stay within 100 characters | FR-DUP-02 |
| AC-33 | After leaving without saving, a copy holds the last stored version | FR-DUP-04 |
| AC-34 | A project with unknown information, a damaged one and an unreadable one are copied byte for byte and behave on opening like the original | FR-DUP-05 |
| AC-35 | A sample and a mock item can be duplicated, and cancelled while preparing | FR-DUP-06, FR-OPS-02 |
| AC-36 | With storage full, no copy exists, the original is unchanged, and the message names the reason | FR-DUP-07 |
| AC-37 | Duplicating a local project and moving an earlier one unpack and pack nothing and create no raster | FR-DUP-01, NFR-04, 05 |
| AC-38 | The delete question contains the name and says it is permanent, *Keep project* has the focus, and Escape and *Keep project* change nothing | FR-DEL-01, 06 |
| AC-39 | A delete based on an older revision is refused and asks again with the current name and date; confirming then deletes | FR-DEL-02 |
| AC-40 | After a delete, entry and file are gone and the document tab is closed. A waiting save, a tab that edits the project and an old tab do not bring it back, also after a reload | FR-DEL-03 to 05 |
| AC-41 | Every pair in the first table of §9 gives the listed result, in two tabs | INV-1, INV-4 |
| AC-42 | Rapid clicks open only the last project. A damaged, unreadable, over-budget or cancelled opening keeps the open document | FR-OPN-01 |
| AC-43 | Opening a project that another tab deleted shows a message and removes the card | FR-OPN-02 |
| AC-44 | Opening the project of an existing tab adds no tab; returning to the library asks about unsaved work as before | FR-OPN-03, 04 |
| AC-45 | Export from the library gives the stored bytes and leaves entry and file identical | FR-OPN-06 |
| AC-46 | The whole library works by keyboard, and the focus is where FR-UX-02 says after rename, duplicate, delete, cancel and a change in another tab | FR-UX-02 |
| AC-47 | The accessibility scan finds nothing in library and dialogs in both themes, including `landmark-unique` (Chromium) | FR-UX-03 |
| AC-48 | Library, project dialog and delete question fit at 360, 390, 768, 1024 and 1440 px in both themes, with 44 px controls where required and no layout shift | FR-UX-04, 05 |
| AC-49 | All existing screenshots stay unchanged, except the open sort list (`drop-1280`, `drop-390`; D10). Only the new ones listed in D6 are added | FR-UX-01, NFR-07 |
| AC-50 | Rename, duplicate, delete, search and a reopened project work offline and with every API call failing | NFR-06 |
| AC-51 | On a newer database, rename, duplicate, delete and repair change nothing | INV-5 |
| AC-52 | Leaving the library and coming back ten times leaves the number of rasters, object URLs and listeners as after the first visit | NFR-05 |
| AC-53 | All existing unit, browser, visual, Rust, backend and full-stack checks pass. Tests change only as listed in D9 and D10 | NFR-07 |
| AC-54 | Each operation in the table of FR-DAT-01 gives a new date or keeps the old one as listed, in entry and card. *Save* without a change writes nothing | FR-DAT-01, 03 |
| AC-55 | While a rename or save is held, the card keeps its old date. After success it has the stored one; after a refusal or failure the old one stays | FR-DAT-02 |
| AC-56 | A single read or a list read is held with the old state while the project is deleted, renamed or saved here. After its release, the deleted card never appears, and the changed card shows the newer state | FR-LIB-10 |
| AC-57 | Messages that arrive during a single read, a list read and a running action are not lost: after the release, the card shows the last stored state. Several messages for one waiting project cause one read | FR-LIB-10, NFR-03 |
| AC-58 | With a repair held while the thumbnail is checked: opening another project, leaving, drawing, renaming, or becoming a copy stores no repair. No project ever gets a picture of another one | FR-THM-08, INV-7 |
| AC-59 | A damaged project opened as a copy, an imported file and a document marked as possibly damaged never repair a stored thumbnail | FR-THM-08 |
| AC-60 | A rename that was prepared before a repair commits keeps the repaired thumbnail | FR-REN-05 |
| AC-61 | After a repair that succeeds, is cancelled or fails, rasters are as before, and drawing, undo and saving work | FR-THM-07, NFR-05 |
| AC-62 | A held move: closing the dialog or 10 s of silence ends the action. After the release, the project is moved once with the same bytes and date and is neither renamed, duplicated nor deleted. The message never says that nothing was done, and the actions are locked until the answer | FR-OPS-02 to 04, INV-6 |
| AC-63 | With an earlier save held, an action ends with a message about that save, and does not start after the release | FR-OPS-03 |
| AC-64 | After a reload with an unknown result, no action is possible before the list is read, nothing is repeated, and the list shows what was stored | FR-OPS-07 |
| AC-65 | A late result arrives while another dialog is open and another project is being edited: only its card and tab change, and it is reported once | FR-OPS-05, 06 |
| AC-66 | An untouched copy exports the original's bytes under its own library name. After its first save, its file has its own id and name. It never has a cloud link | FR-DUP-03, FR-OPN-06 |
| AC-67 | A start with projects of an earlier version shows the list first, then moves each in one transaction, unpacks nothing and keeps dates. The next start writes nothing | FR-DAT-01, NFR-01 |

INV-2, INV-3 and INV-8 are checked by AC-30, AC-40 and AC-05 together with code review, INV-9 by review and the F004 test with a clock set back.

## 14. Dependencies

**Uses:** F002 (engine, memory budget, open requests), F003 (dialog patterns, tab messages of the preset store), F004 (storage, revisions, leaving, import and export).

**Used later by:** F006 (tabs and library), F008 (recovery in the library), F020 to F022 (cloud items in the library), F024 (saved view settings, storage usage).

## 15. Known limitations

- A byte-exact copy still contains the id and name of the original inside its file until its first save. Inkspace never uses them, so this is no identity conflict. It only shows when the untouched copy is exported and imported again: the exported file has the copy's name, but the imported project has the original's.
- A thumbnail that has the right shape but shows older artwork, made by the defect G2, is corrected at the next save, not by opening.
- The library order can change while the user looks at it, if another tab saves.
- Changes made by a tab that runs an F004 build appear only at the next visit or return to the page.
- After leaving the studio, the last document stays in memory, as today. F006 decides about documents in memory.
- Deleting cannot be undone. An exported file is the only backup.
- Storage may stay silent for ever. The affected project's actions then stay locked until a reload.
- Actions are protected against repetition within one tab, not across reloads (FR-OPS-07).
- The effect of very many projects (more than 200) and of low-memory devices was not measured (F029).

## 16. Decisions

D1 to D10 were approved on 2026-12-26, D5 and D9 with the corrections included here. The recommendation column is what was decided.

| ID | Decision | Recommendation and reason | Alternative |
|---|---|---|---|
| **D1** | Where thumbnails are stored | **Keep them in the entry.** They are always as current as the project, 200 were read in 50 ms, and no database change is needed | A store of their own: database version 3, which makes every open F004 tab read-only |
| **D2** | How a local project is copied | **Copy the stored bytes in one transaction.** Loses nothing, needs little memory, and removes the slow packing behind the F004 limitation. The question about duplicating a damaged project disappears, because opening the copy asks. Cost: the first limitation in §15 | Unpack and pack again, as today, with separate states. The file then carries the new name, but large projects take long, unknown information must be handled, and damaged projects cannot be copied exactly |
| **D3** | Whether repairing a thumbnail counts as a change | **No: revision and date stay.** Otherwise opening an old project would refuse the saves of another tab and move it to the top. This is an exception to F004 FR-INT-03 | Treat it as a change |
| **D4** | Deletion policy | **Permanent, after a question that names the project.** The backlog has no trash for local projects | A trash: its own specification, with storage and expiry rules |
| **D5** | Dates | **Show and sort by the last stored change (`updatedAt`), newest first.** The rules are in FR-DAT-01. No creation date | A creation date: missing for all existing projects |
| **D6** | Whole artwork in cards of local projects | **Show it completely, with a checkerboard for transparency.** No existing screenshot changes. New ones, at 1440 and 390 px for Windows and Linux: `library-projects`, `project-information`, `project-delete` | Keep cropping: fuller frames, but portrait work is hard to recognise |
| **D7** | Names | **May repeat; new names have at most 100 characters; Unicode is kept, and accents matter in search** | Unique names, or a search that ignores accents |
| **D8** | Messages between tabs | **Yes, with the project id only, to refresh the library.** F004 decided against them for *protecting* data; that stays | Refresh only when the page becomes visible: two windows side by side would disagree |
| **D9** | Existing tests that must change | **Change how they act, not what they check**, as listed below | – |
| **D10** | Effect of the new sort names on existing checks | **Full names in the open list, a short form in the closed control** ("Newest", "Oldest", "A to Z", "Z to A"). The control is 94 to 104 px wide, so the full names do not fit. Only the screenshots of the open list change: `drop-1280` and `drop-390`, for Windows and Linux. In `dropdown.spec.ts`, the expected text of the selected option and of the name order changes | Full names in the control too: a wider toolbar on every page, and new versions of all library screenshots |

**Tests affected by D9**

| Test | Change |
|---|---|
| `project-storage`, `earlier-builds`, `studio`: steps that accept the browser's question when deleting | Use the new question in the dialog. Texts that are checked, such as "“…” was changed in another tab", stay |
| `project-storage`: opening, renaming and deleting without an answer | For rename, storage is held at the write instead of the read. A held read now correctly says "nothing was done" |
| `project-storage`: a large project may take long to check and is still duplicated | A local copy is no longer checked. The same check moves to rename and to duplicating a sample |

**Assumptions:** at most a few hundred local projects; browsers as supported today; the library keeps its place, name and filters.
