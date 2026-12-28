# F004 — Native Project Format and Local Persistence: Specification

| Field | Value |
|---|---|
| Feature | F004 — Native Project Format and Local Persistence (original F006 and F007) |
| Backlog source | [`docs/tasks.md`](../../docs/tasks.md) |
| Companion documents | [design.md](design.md) · [implementation-plan.md](implementation-plan.md) |
| Suggested branch | `feat/004-native-project-format-and-local-persistence` |
| Status | Revision 2 approved on 2026-12-22, with D1 to D9 and the three final safeguards (§12). Implemented and verified, see [verification-log.md](verification-log.md). The merge into `main` needs a separate approval |
| Audit | 2026-12-22, `main` at `0887649` (F001, F002, F003 and the codebase refactor merged, clean tree) |

Status markers: **Works**: present and covered by a check. **Defect**: wrong today, reproduced or read directly from the code. **Missing**: not present.

## 1. Overview and objectives

Inkspace already saves editable projects in the browser and as `.inkproj` files, and the basic paths work. F004 closes the gaps that can lose or damage artwork, and stops the library from loading every project to show a list. It does not replace the file format or the storage technology.

Objectives:

1. A project that Inkspace saves or exports can be opened again with the same layers and pixels.
2. No save, rename or delete silently affects artwork that the acting tab has not seen, and earlier builds cannot change projects stored by F004.
3. A damaged, foreign or newer file is explained and never harms existing projects.
4. Opening the library costs about the same whether projects are small or large.
5. Slow or failed storage is always visible, and drawing and exporting keep working.
6. The Firefox startup stall is investigated with evidence. No cause is claimed without proof.

## 2. Existing implementation assessment

### 2.1 Four separate versions

| Version | Today | Changes when |
|---|---|---|
| Application release | `0.1.0` in `package.json`; not stored anywhere | Every release |
| Project file format | `version: 1` in `project.json` | A reader that does not know the change would lose or misread artwork |
| Browser database `inkspace-local` | Dexie version 1 (the browser reports 10) | Stores or indexes change |
| Stored project record | No marker | F004 adds a revision identifier per change (§6.3), not a format version |

The preset database `inkspace-presets` has its own version and guard from F003 and is not part of F004.

### 2.2 Works and is reused

| Area | Where |
|---|---|
| `.inkproj`: a ZIP with one `project.json`; layers as lossless PNG data URLs | [`project-archive.ts`](../../frontend/src/persistence/project-files/project-archive.ts), [`drawing-document.ts`](../../frontend/src/editor/document/drawing-document.ts) |
| Saved: id, optional cloud id, title, size, DPI, background; per layer: id, order, name, visibility, opacity, lock, blend mode, pixels | [`document-conversion.ts`](../../frontend/src/editor/engine/document-conversion.ts) |
| Unchanged layers keep their exact PNG through open and save | [`layer-image.ts`](../../frontend/src/editor/raster/layer-image.ts) |
| Validation of version, size, DPI, background, layer count and properties, duplicate layer ids | `validateDocument`, compared with a frozen copy in tests |
| Limits on archive size (25 MiB) and unpacked size (100 MiB) | `project-archive.ts` |
| Imports get a new project id and lose any cloud link, so they never replace a project | [`use-documents.ts`](../../frontend/src/app/composables/use-documents.ts) |
| Atomic document replacement, memory budget, over-budget question, release on failure | [`drawing-engine.ts`](../../frontend/src/editor/engine/drawing-engine.ts) |
| Save order per project within one tab; results apply only to the same session and revision | [`save-queue.ts`](../../frontend/src/session/saving/save-queue.ts), [`autosave.ts`](../../frontend/src/session/saving/autosave.ts) |
| A failed save keeps the document open, unsaved and exportable; saving pauses while the document may be damaged | `autosave.ts`, [`studio-session.ts`](../../frontend/src/session/studio-session.ts) |
| A record is replaced in one transaction, so an interrupted save keeps the previous one | [`project-storage.ts`](../../frontend/src/persistence/storage/project-storage.ts) |
| Records hold the file as an array buffer; older records with a Blob are still read | `project-storage.ts` |
| Compatibility fixture, frozen validator, and a two-build browser test | [`fixtures/`](../../frontend/src/editor/fixtures), [`compat.spec.ts`](../../frontend/tests/compat.spec.ts) |

### 2.3 Confirmed gaps

Reproduced on 2026-12-22 in a production build of `0887649`, unless marked *code*. The method is in design §2.

| Gap | Status | Evidence |
|---|---|---|
| **G1** Two tabs overwrite each other's artwork | Defect | Same project open in tabs A and B: A saved a stroke, B saved another, A's stroke was gone. Tab A still said "Saved locally". Chromium, Firefox, WebKit |
| **G2** A project deleted in one tab returns when another tab saves it | Defect | 0 records after the deletion, 1 after the other tab's save. Three browsers |
| **G3** Export can write a file that Inkspace refuses to open | Defect, *code* | `packDocument` has no size check; reading stops at 25 MiB. One 2048 × 2048 layer of random pixels takes 18.4 MiB as a data URL, so two or three detailed layers can pass the limit |
| **G4** Such a project cannot be saved locally either | Limitation, *code* | The save is refused, and the message suggests a PNG, which loses the layers |
| **G5** Damaged data opens without a warning | Defect | One flipped bit in the archive: the project opened normally. The ZIP checksum is never checked |
| **G6** A newer file is not recognised as newer | Defect | `version: 2` gives "Unsupported project version"; with a changed `dpi` field it gives "Invalid document resolution" |
| **G7** Unknown information is dropped silently | Defect | An extra field was gone after the first save, with no message |
| **G8** Layer images are not checked before decoding | Defect | A 200 px and a 10 px image both opened in a 64 px project, one cropped and one padded. The decoded size is not limited |
| **G9** Technical messages reach artists | Defect | "Expected double-quoted property name in JSON at position 13…"; "DatabaseClosedError: InvalidStateError A mutation operation…" |
| **G10** The library loads every project file | Defect | 20 projects of 5 MiB: 313–361 ms (Chromium), 752–845 ms (Firefox), 366–408 ms (WebKit), against 9–16 ms for the same list without files. Switching tabs and the mock upload also read the whole list to find one project |
| **G11** Storage that never answers leaves endless loading | Defect | With a held database open: "Opening library…" and "Saving…" stayed, with no explanation. Drawing and native export still worked |
| **G12** An import cannot be cancelled, and its error disappears | Missing, *code* | Closing the dialog does not stop the import; the error is a 4.5 s notice |
| **G13** The project database accepts writes to a newer version | Defect | A page of this build kept writing after its database was raised to version 2 |
| **G14** Leaving a document whose saving is paused discards its changes without asking | Defect, *code* | `save()` returns `paused`, which the callers ignore |
| **G15** Broken layer images are shown as if they were fine | Defect | A PNG cut in half and one with a flipped bit both load in all three browsers, with wrong or missing pixels. The next save would store them |
| **G16** The ZIP library accepts inconsistent archives | Defect | An entry that declares 100 bytes is cut to 100 bytes without an error. With two `project.json` entries the last one wins. Wrong checksums and the encryption flag are ignored |

The Firefox startup stall is assessed separately in §8.

## 3. Scope

**In scope:** the gaps above, the format rules that keep future versions safe, the startup investigation, tests, and matching documentation.

**Out of scope**

| Item | Owner |
|---|---|
| Search, batch actions, new library features | F005 |
| Several documents in memory; working on one project in several tabs | F006; joint editing is not planned |
| Checkpoints, older versions, recovering single layers of a damaged project, crash recovery UI | F008 |
| Saving undo history | F014 |
| PNG, JPEG, WebP import and export; PSD, PDF | F018, F028 |
| Cloud save, sync, multi-device conflicts, server limits | F020, F021, F022 |
| Storage usage display, persistent-storage permission | F024 |
| Workers for file processing, other codecs, tiled storage, budget calibration, large benchmarks | F029 |
| Animation | Not planned |

No change to PostgreSQL, MinIO, Spring Boot, Rust or Docker, and no new dependency. The backlog lists "Native Project Import and Export" under F008, while this request puts it in F004; see decision D9.

## 4. User stories

| ID | Story |
|---|---|
| US-01 | As an artist, I close the browser and later continue with every layer as I left it. |
| US-02 | As an artist, I keep a project file as a backup and can edit it again after importing it. |
| US-03 | As an artist with two tabs open, I never lose work because the other tab saved. |
| US-04 | As an artist opening a damaged, foreign or newer file, I learn what is wrong and my projects stay as they are. |
| US-05 | As an artist with many large projects, I see my library quickly. |
| US-06 | As an artist whose browser storage fails, I can keep drawing, and I am told how to keep my work. |

## 5. Project file

### 5.1 What belongs in the file

| Kind | Content | Stored |
|---|---|---|
| Document data | Everything in the second row of §2.2 | In the file |
| Derived | Preview, size and title for the library | Beside the file in the database, never in it |
| Session state | Active layer, zoom, tool, panel, save status | No |
| Preferences | Theme, autosave switch, presets | In their own places, as today |
| Undo history | Strokes to undo or redo | No (F014) |

### 5.2 Format and compatibility (FR-FMT)

- **FR-FMT-01.** The format stays a ZIP with `project.json`, `version: 1`. Files exported by F004 open in earlier builds within their 25 MiB limit. This file compatibility is independent of the browser database (§6.4).
- **FR-FMT-02.** Reopening a saved or exported project restores all document data in §5.1. Layers without edits keep byte-identical image data; edited layers decode to the same pixels that were saved.
- **FR-FMT-03.** Correct files and records from every earlier build open: without DPI, background, lock or blend (96 DPI, white, unlocked and Normal are assumed), without preview or dimensions in the record, and with the file stored as a Blob.
- **FR-FMT-04.** The version is checked before any other field. A higher whole number is reported as made with a newer version of Inkspace. A missing or other value is reported as not a valid Inkspace project. Neither is opened or changed.
- **FR-FMT-05.** A change that affects artwork or editing must raise the file version. An optional addition that is safe to ignore may keep it.
- **FR-FMT-06.** If a version 1 project has fields this build does not know, the user is told, before it opens, that a copy will not keep this information. Only after confirmation does it open, as a copy with a new id. The source is not changed.
- **FR-FMT-07.** Missing required data and invalid values are refused as today. `validateDocument` keeps accepting and refusing exactly what it does now; the new checks are separate.
- **FR-FMT-08.** Compatibility covers files that Inkspace wrote correctly. Malformed files that earlier builds happened to accept, such as broken images or layers of another size, are now refused on purpose. No released build writes such files.

### 5.3 Opening files (FR-OPN)

The same checks apply to imported files and stored projects. Checking a file proves that it is consistent, not that it is harmless or from a trusted source.

- **FR-OPN-01.** Checks run from cheap to expensive: file size, archive structure, unpacking with a counter, checksum, text and JSON, version, document fields, layer images, memory, then decoding.
- **FR-OPN-02.** An archive may be at most 64 MiB, and its `project.json` at most 100 MiB unpacked. Both are provisional engineering limits, not sizes known to be safe on every device. The unpacked limit applies to the bytes really produced: unpacking stops as soon as they exceed the limit or the declared size.
- **FR-OPN-03.** Each layer image must be a valid base64 PNG data URL with a complete PNG structure and correct chunk checksums. Its header must name exactly the canvas size, and the decoded image must have that size too. Correct checksums do not prove that the picture is complete, so the compressed pixel data must also unpack to exactly the rows the header announces, with valid row filters and a matching checksum of its own. Otherwise the project is refused.
- **FR-OPN-04.** Empty project and layer ids are refused, in addition to today's checks.
- **FR-OPN-05.** If the archive checksum is wrong but every other check passes, the user is told that the project is damaged and that something may be wrong. Only after confirmation does it open, as a copy with a new id. The source stays unchanged. All limits and memory checks still apply.
- **FR-OPN-06.** Every import gets a new project id and no cloud link. It never replaces or changes a stored project, whatever id the file contains.
- **FR-OPN-07.** The user can cancel an import until the engine shows the new document. Closing the import dialog cancels it.
- **FR-OPN-08.** A failed or cancelled import leaves the open document, its undo history, tabs, stored projects and raster memory unchanged, and the editor ready. The normal save of the open document may still finish.
- **FR-OPN-09.** A failed import shows its reason in the dialog until the next attempt. The same file can be chosen again.
- **FR-OPN-10.** Memory limits, the over-budget question and atomic replacement from F002 apply unchanged to imported and stored projects.
- **FR-OPN-11.** An archive is refused if its directory or offsets point outside the file, sizes disagree, `project.json` is missing or appears twice, or it uses encryption, ZIP64, several disks or a compression other than stored or deflate. Other entries are ignored and never unpacked.
- **FR-OPN-12.** Text that is not valid UTF-8 or JSON is refused.

F004 opens a project completely or not at all. Rescuing single layers belongs to F008. The unchanged file can always be exported (FR-EXP-07).

### 5.4 Exporting files (FR-EXP)

- **FR-EXP-01.** An export holds one moment of the document. It includes unsaved changes and neither waits for nor changes a pending autosave or the save status.
- **FR-EXP-02.** Exporting ends an active stroke and includes it. During undo or redo it waits for the result. If another document opens meanwhile, the export stops.
- **FR-EXP-03.** Exporting creates no raster buffer, so it needs no room in the raster budget. It still needs other memory (§9, NFR-02).
- **FR-EXP-04.** *Normal export* produces only files within the limits of FR-OPN-02. If the project is larger, no file is downloaded yet. The user is told that this version could not reopen the file, and is offered to reduce or merge layers, to download a PNG in addition, or an *emergency download*.
- **FR-EXP-05.** A document that may be damaged can be exported, with a message that a layer may be wrong.
- **FR-EXP-06.** The filename is the title without characters that file systems refuse, with the extension `.inkproj`; "Untitled" when nothing remains.
- **FR-EXP-07.** Exporting a stored project from the library downloads its stored file unchanged, so a project this build cannot open can still be taken out. If it is known to be unreadable, the message says so.
- **FR-EXP-08.** Failed packing is reported and starts no download.
- **FR-EXP-09.** The emergency download needs its own confirmation, contains all editable layers, and is named "… (recovery).inkproj". It is never reported as a backup or a save. The document stays unsaved, and the last stored revision stays.
- **FR-EXP-10.** For files over 25 MiB, the export message says that earlier Inkspace versions cannot open them.

## 6. Local storage

### 6.1 Technology

IndexedDB through Dexie stays the only project storage. OPFS is not introduced (design §6).

### 6.2 Library and records (FR-STO)

- **FR-STO-01.** Creating, saving, opening, listing, renaming, duplicating and deleting local projects keep working offline and across reloads, with today's interface.
- **FR-STO-02.** Showing the library reads titles, dates, sizes and previews, not project files. A project file is read only when that project is opened, exported, duplicated, renamed or uploaded, or once when it is moved from the old store.
- **FR-STO-03.** Every operation on one project reads only that project.
- **FR-STO-04.** Projects of earlier versions are moved to the new store automatically, one at a time (§6.4). The library shows each as soon as it is moved, and says that it is still working until all are.
- **FR-STO-05.** Listing is a pure read. It repairs nothing and writes nothing.
- **FR-STO-06.** An unreadable project does not hide the others. It stays listed, is not changed, and can be exported.

### 6.3 Integrity of every change (FR-INT)

- **FR-INT-01.** A stored revision is the project file, title, size, date, preview and revision identifier of one document moment. It is stored in one transaction: all of it or nothing.
- **FR-INT-02.** "Saved locally" appears only after that transaction has completed, and only if the document has not changed since. It says that this change was stored at that moment. It does not promise that another tab has not changed or deleted the project since then.
- **FR-INT-03.** Every successful change to a stored project gives it a new unique revision identifier. Dates are for display and never decide a conflict.
- **FR-INT-04.** Every operation that replaces, renames or deletes a stored project states the revision the user saw. It is compared with the stored one in the same transaction that makes the change. If they differ, nothing changes. Different projects never affect each other.
- **FR-INT-05.** If the project was deleted elsewhere, a save does not bring it back. It is treated like FR-INT-04.
- **FR-INT-06.** After a refused save, saving pauses for this document, drawing and exporting continue, and the user can choose:
  - *Save as a copy*: the open document becomes a new project (FR-INT-11).
  - *Open the other version*: discards this tab's changes after confirmation. Not offered for a deleted project.
  - *Keep drawing*: decides later; the state stays visible.
  - *Leave without saving*: offered only when the user is leaving the document; says that this tab's changes will be lost.
- **FR-INT-07.** Leaving a document whose changes are not stored (refused, failed, paused because of possible damage, or without an answer) needs an explicit decision. Changes are never discarded silently.
- **FR-INT-08.** Renaming expects the revision shown in the library when the user chose the project, not the latest one at the time of writing. A refused rename changes nothing, says why and shows the current state.
- **FR-INT-09.** The per-project queue, session and revision checks of F002 stay, and there is one autosave.
- **FR-INT-10.** Deleting expects the revision the user saw when confirming. If the project changed, it stays, the change is explained, the current title and date are shown, and only a new confirmation can delete it.
- **FR-INT-11.** *Save as a copy* first stores the copy under a new id and only then lets the open document take that id. The copy keeps artwork and undo history and has no cloud link. If storing fails, the document keeps its old id and its refused state, and the user can try again.
- **FR-INT-12.** Once a save is refused, saves of the same document that are already queued are dropped. None of them can write to the original project or to the copy.
- **FR-INT-13.** The result of an earlier save affects only the document session it came from, even if that project has been opened again since.
- **FR-INT-14.** Possible damage outranks a conflict. While a document may be damaged, *Save as a copy* is not offered, only export and *Open the other version*. Taking a new id never clears the warning or restarts autosave.
- **FR-INT-15.** While a document may be damaged, no new save of it starts, whether automatic, manual, before leaving or as a copy. A snapshot captured completely before the warning is valid and may still be stored. Its result never clears the warning or shows the document as saved.
- **FR-INT-16.** A refusal is final for the document session it belongs to. Closing the document, leaving it or opening the project again never reactivates its dropped saves. A save that is still waiting after its document was closed is compared like any other and cannot replace a newer revision.

### 6.4 Database versions and earlier builds (FR-DB)

Three kinds of compatibility are kept apart:

| | Guarantee |
|---|---|
| Project files | Work in both directions within the limits of FR-FMT-01 and FR-EXP-10 |
| Browser database | Works forward only. After the move, F004 projects live where earlier builds cannot reach them |
| Going back to an earlier build | Loses nothing, but that build does not show moved projects (FR-DB-09) |

- **FR-DB-01.** `inkspace-local` moves from version 1 to 2 by adding three stores: `entries`, `files` and `moved`. From then on, `entries` and `files` are the only authoritative source of projects. The upgrade itself reads no project.
- **FR-DB-02.** Earlier builds know only the old store `projects`. It is kept, because an earlier build recreates it if it is missing. They can write to it, but not to the authoritative stores, so they cannot overwrite, rename, delete or bring back an F004 project.
- **FR-DB-03.** If the upgrade is blocked, the user is asked to close other Inkspace tabs, and startup continues by itself once they are closed.
- **FR-DB-04.** If the database is newer than this build, nothing in it is changed: no save, rename, delete, move, recovery or cleanup, and no automatic adjustment of its structure. Projects can be listed, opened and exported only if the expected stores exist and the record passes its checks. Otherwise the user is asked to reload or update.
- **FR-DB-05.** No failure ever deletes, recreates or clears a database.
- **FR-DB-06.** Each old project is moved in one transaction: it is written to the new stores with its bytes unchanged, noted as moved, and removed from the old store. It is always in exactly one place. Repeating the move, several tabs moving together, or an interruption never loses or doubles a project.
- **FR-DB-07.** If a project cannot be moved, for example because storage is full, it stays in the old store and in the library list. It can be exported, and the move is tried again on the next start or when it is opened.
- **FR-DB-08.** An old-store record whose id was already moved was written by an earlier build afterwards. It never changes the F004 project. The library says that an older Inkspace tab saved changes, asks the user to close or reload that tab, and offers to recover them as separate copies. Nothing is recovered or removed without that action. This also holds if the F004 project was deleted, so a deleted project never returns under its own identity.
- **FR-DB-10.** The id under which a project is stored is its only identity. A recovered copy still contains the original id inside its unchanged file; that id is never used to open, save, rename, duplicate or delete. From the first opening on, the copy has its own id and title and no cloud link, and its first save writes them into the file. Recovery does not need to read the file, so an unreadable one is also recovered with its bytes unchanged, stays listed and can be exported.
- **FR-DB-09.** Going back to an earlier build is not a normal way to undo a release; problems are fixed with a newer build. If it happens, moved projects stay stored and appear again with the next F004 build. Exported files are the way to use them in the earlier build.

**Limit of the guarantee.** F004 cannot change the code of a tab that is already open. Such a tab may show an empty library, and may overwrite its own unrecovered record in the old store, as it does today. It cannot reach the authoritative stores.

## 7. Storage failures (FR-ERR)

- **FR-ERR-01.** Unavailable or disabled storage, a failed open, a full quota, an aborted transaction and an unreadable project each have a short message in plain words that says what happened and what to do. Technical details go to the console, without titles or artwork.
- **FR-ERR-02.** After any failed or interrupted write, the last completed revision stays as it was.
- **FR-ERR-03.** In every failure state the user can draw and export both PNG and `.inkproj`, as far as memory allows.
- **FR-ERR-04.** The studio shows one of these states:

| State | Text in the status area |
|---|---|
| Changes not saved yet | Unsaved |
| Saving | Saving… |
| Stored | Saved locally |
| Write failed | Save failed, with the reason in a notice |
| No answer for 10 s | Storage is not responding |
| Stored project changed or deleted elsewhere | Changed in another tab |
| Document may be damaged | Autosave paused |

- **FR-ERR-05.** A failed save is tried again on the next change or manual save, as today. There is no hidden retry loop.
- **FR-ERR-06.** The interface never promises permanent storage. Browser data can be cleared by the user or the browser; an exported file is the backup.

### Storage that never answers

- **FR-ERR-07.** A write without an answer has an unknown result. It is reported as "not responding", never as failed or cancelled, because it may still complete.
- **FR-ERR-08.** While a write has no answer, no second write for that project starts and no further snapshots pile up. When the answer comes, it is applied, and newer changes are saved once.
- **FR-ERR-09.** No storage operation holds the interface for more than 10 s without a way out:
  - *Leaving a document*: the user can keep waiting, download the project, or leave. Before leaving, it is explained that the last changes may not be stored.
  - *Opening a project*: can be cancelled. Creating a canvas or importing a file does not need an answer from storage once the user decided to leave the open document.
  - *Rename, delete, move*: the interface becomes free again, the result is called unknown, and nothing is repeated automatically.
- **FR-ERR-10.** Results that arrive after the user left never change the status, revision or content of the document now open.
- **FR-ERR-11.** As long as the content of the library is not known, it is not shown as empty.
- **FR-ERR-12.** Reloading from within Inkspace uses the same question as leaving when a document is unsaved or a write has no answer. The browser's own warning covers these cases too.

## 8. Firefox startup stall

### 8.1 What is known

- **Symptom.** Under load, Firefox tests sometimes stay on "Opening library…" for more than 5 s after `goto('/')`. It was recorded before F001, in F001 and in F002, clustered within single runs ([F001 log](../001-system-foundation/verification-log.md), [F002 log](../002-document-raster-engine/verification-log.md)). The complete runs recorded for F003 and the refactor do not show it.
- **A related signature** was seen once in F002: a *write* still pending after 5 s ("Saving…").
- **New measurement, 2026-12-22.** 75 Firefox starts in fresh contexts, two browsers at a time: 21 without extra load, 25 with 14 busy threads, 29 with builds and type checks running. No stall over 5 s. **The failure was not reproduced.**
- In these starts, reading the empty library took at most 194 ms and showing the result at most 107 ms. Opening the database took a median of 77 to 312 ms per run and at most 2,295 ms.
- In that slowest start, an unrelated database without Dexie or app code took 2,748 ms at the same time. This points to work shared by the whole browser process. It is one observation, not proof.

### 8.2 Hypotheses

| Possible cause | Assessment |
|---|---|
| Too much project data, preview or raster decoding | Unlikely for this symptom: the failing tests start with an empty, new database. Still worth fixing as G10 |
| Upgrade blocked, or connections left open | Unlikely: a new context has no other connection to its database |
| Slow creation of a new database (browser storage thread, disk, virus scanner) | Leading hypothesis, not confirmed |
| Process scheduling under load | Possible: page start and main thread were delayed by up to about 4 s and 2.7 s |
| Dexie | Not excluded. It adds no waiting in Firefox that the code review found |
| Result ready but not shown | Not seen in 75 starts; needs the stage marks in a real failure |
| Test timing | The 5 s limit includes page start, so a slow machine can exceed it without a blocked database |

### 8.3 Requirements (FR-FFX)

- **FR-FFX-01.** Startup records the time of each stage: app start, database requested, upgrade, database open, list read, list shown, and any failure or block. Records contain stage names and times only and never leave the browser.
- **FR-FFX-02.** If the library is not ready after 4 s, the loading text explains that storage is slow and that drawing is possible, and offers to reload (FR-ERR-12). The list still appears by itself when the read completes.
- **FR-FFX-03.** A failed read shows a reason and Retry. A result from an older attempt never replaces a newer one.
- **FR-FFX-04.** A bounded investigation compares a pre-F004 build with the F004 build under the same conditions, with a control database, and keeps evidence of failures. It classifies each stall as blocked, slow, not shown, or test-related. It stops rather than overload the machine.
- **FR-FFX-05.** The result is recorded as *cause confirmed* only with a check that fails before the fix and passes after it. Otherwise it is recorded as *unresolved*, with the remaining hypotheses. FR-FFX-02 is feedback, not a fix, and is never reported as one.
- **FR-FFX-06.** No longer timeouts, delays, retries or weaker assertions hide the symptom, and no data is reset.

## 9. Non-functional requirements

- **NFR-01 Raster memory.** All F002 protections stay: the provisional 1 GiB ceiling, device reduction, peak accounting, allocation checks, release, atomic replacement. File reading and saving allocate no uncounted raster buffers.
- **NFR-02 Other memory.** File bytes, text, parsed data, base64 strings and copies for workers are not raster memory and cannot be measured by the app. The limits in FR-OPN-02 bound the input, not the total. Files are processed in pieces, and each intermediate form is released as soon as the next exists (design §11). Not every shortage can be caught: a browser may close the tab. The last stored revision must survive that.
- **NFR-03 Work, not time.** Performance is checked by counting: a normal library start reads no project file, opening a project reads one file, and a save packs once. Machine-dependent timings are recorded but do not decide completion.
- **NFR-04 Interface.** Existing layout, components, themes, fonts and reduced motion stay. New messages cause no layout shift, are announced to screen readers, work by keyboard and touch, and fit from 360 px width.
- **NFR-05 Privacy and safety.** Imported files are untrusted. Their text is only shown as text. Nothing about projects is sent anywhere.
- **NFR-06 Offline.** Everything here works without a network or backend once the app is loaded.
- **NFR-07 Regression.** F001 to F003 behaviour and the current code organization stay. Existing assertions are not weakened.

## 10. Edge cases

| Case | Result |
|---|---|
| Two tabs open the same project and only one edits | That tab saves normally |
| Both edit | The first save wins; the second tab is told and chooses (FR-INT-06) |
| Two tabs save different projects | Both saved |
| Another tab renames the open project | Counts as a change; the next save here is refused |
| An earlier build saves a project that F004 has moved | Lands in the old store; offered as a separate copy (FR-DB-08) |
| An earlier build creates a new project after the move | Moved like any old project; its later saves there are offered as copies |
| A project is deleted, then an old tab saves it | The project stays deleted; the old tab's work is offered as a copy |
| Delete and save of one project overlap | Whichever commits first wins; the other is refused and explained |
| The user deletes a project that this tab just saved | The library shows the revision of that save; deletion works |
| The browser cleared its data while a project is open | Treated as deleted elsewhere |
| Tab closed or crashed while saving | Previous or new revision, never a mixture |
| Power loss right after "Saved locally" | The browser may not have written to disk yet; the previous revision can return |
| System clock moved back | Dates may look wrong; conflicts are still found, because dates are not used for them |
| Import while a save of the open project is slow | The import waits; cancelling works |
| Import when saving the open document fails | The import stops and the open document stays |
| File contains the id of a stored or open project | New id; both exist |
| DPI too large for a PNG field | The project opens and saves; only PNG export refuses, as today |
| Imported project saved with autosave off | Shown as Unsaved until saved, as today |
| Save as a copy fails because storage is full | Document stays open under its old id, still refused, unsaved and exportable |
| Save as a copy gets no answer | Not tried again until the answer comes; a late success is adopted if the same document is still open |
| A layer image has correct checksums and dimensions, but its pixel data is incomplete or invalid | Refused (FR-OPN-03) |
| A layer image is complete and valid, but shows something else than the artist drew | Opens. Inkspace cannot know what the picture should look like |

## 11. Acceptance criteria

| ID | Criterion | Requirements |
|---|---|---|
| AC-01 | A project with transparent background, custom DPI and several layers using every property survives save, reload, export and import: equal metadata, order and properties, byte-identical unedited layers, equal pixels | FR-FMT-01, 02 |
| AC-02 | Correct fixtures of the first format and of builds before F002, during F002 and F003 open with the documented defaults; the opt-in file check passes in both directions against `c86eec7`, `562bdf5` and `0887649` on three browsers | FR-FMT-01, 03, 08 |
| AC-03 | A newer file version is reported as newer even when other fields changed; file and record stay unchanged | FR-FMT-04, 05 |
| AC-04 | A project with unknown fields asks first; declining changes nothing; accepting opens a copy. Its source is unchanged, also when it was a stored project | FR-FMT-06 |
| AC-05 | Each invalid document is refused before raster allocation with its own plain message: missing data, invalid values, duplicate or empty ids, over 40 layers, wrong layer size, invalid UTF-8 or JSON | FR-FMT-07, FR-OPN-01, 03, 04, 12 |
| AC-06 | A file whose only fault is the archive checksum asks first; declining changes nothing; accepting opens a copy and leaves the source. With any other fault it is refused without that question | FR-OPN-05 |
| AC-07 | Importing a file whose id is already stored keeps both projects | FR-OPN-06 |
| AC-08 | Cancelling during reading, questions, saving and decoding, and a failed import, leave document, undo, tabs, records and raster count unchanged and the editor ready | FR-OPN-07, 08 |
| AC-09 | The import error stays in the dialog; choosing the same corrected file works | FR-OPN-09 |
| AC-10 | Over-budget imports ask, and a failed layer decode or a decoded image of another size keeps the previous document | FR-OPN-03, 10, NFR-01 |
| AC-11 | Export contains unsaved changes and the active stroke, is correct while a save is pending and after an undo, leaves the save status unchanged, and creates no raster | FR-EXP-01 to 03 |
| AC-12 | A file at the limits is exported and opens again. A local save above them is refused and the previous revision stays | FR-OPN-02, FR-EXP-04, FR-ERR-02 |
| AC-13 | Possible damage is mentioned on export; filenames are safe for titles with reserved or only invalid characters; failed packing starts no download; files over 25 MiB mention earlier versions | FR-EXP-05, 06, 08, 10 |
| AC-14 | Export from the library returns the stored bytes, also for a project that cannot be opened | FR-EXP-07, FR-STO-06 |
| AC-15 | With 20 moved projects, a library start reads no project file and writes nothing; opening, switching and uploading read exactly one | FR-STO-02, 03, 05, NFR-03 |
| AC-16 | All projects of a version 1 database, including Blob records and records without preview, are listed and open after the move with byte-identical files | FR-DB-01, 06, FR-STO-04 |
| AC-17 | Real builds `31e7896`, `783652d`, `c86eec7`, `562bdf5` and `0887649`, open before the upgrade or loaded after it, keep working on their own store; whatever they save leaves the authoritative stores byte-identical and the database version unchanged. The browser matrix is in design §7.4 | FR-DB-02 |
| AC-18 | An aborted transaction leaves file, title, preview and identifier of the previous revision, and never shows "Saved locally" | FR-INT-01, 02, FR-ERR-02 |
| AC-19 | Two tabs with waiting saves of the same project: one is stored, the other is refused and reported; different projects are both stored. Also with a clock moved back. Three browsers | FR-INT-03, 04 |
| AC-20 | A project deleted in one F004 tab stays deleted when another saves, and that tab can keep its work as a copy | FR-INT-05, 06 |
| AC-21 | Each choice after a refused save does what it says; the copy keeps artwork and undo, has no cloud link, and the other version is unchanged; a failed copy leaves the old id and the refused state | FR-INT-06, 11 |
| AC-22 | Leaving an unstored document by library, tab, import, new canvas, close or reload asks first | FR-INT-07, FR-ERR-12 |
| AC-23 | A rename chosen before another tab's change is refused, changes nothing and shows the current state; unknown fields survive an accepted rename | FR-INT-08 |
| AC-24 | A blocked upgrade shows the message and continues when the other tab closes | FR-DB-03 |
| AC-25 | Unavailable, failing, full and aborting storage each show a plain message, delete nothing, and allow drawing and both exports | FR-DB-05, FR-ERR-01, 03, 05 |
| AC-26 | Every state in FR-ERR-04 appears when it should | FR-ERR-04 |
| AC-27 | A held database open shows the slow-storage text after 4 s, never an empty library, keeps Start drawing usable, and shows the list when released; Retry works after a failure and stale results are ignored | FR-FFX-02, 03, FR-ERR-11 |
| AC-28 | Stage records exist for a normal, slow and failed start and contain no title, id or artwork | FR-FFX-01, NFR-05 |
| AC-29 | The stall investigation is recorded with matched runs, classification and either a proven cause or "unresolved". No timeout, retry or assertion was changed to hide it | FR-FFX-04 to 06 |
| AC-30 | The new dialogs and messages work by keyboard, pass the accessibility scan in both themes, fit 360 to 1440 px and cause no layout shift | NFR-04 |
| AC-31 | Creating, saving, reopening, importing, exporting and resolving a conflict work offline once the app is loaded | FR-STO-01, NFR-06 |
| AC-32 | The existing unit, browser, visual, Rust, backend and full-stack checks pass. Only helpers that read the database directly change; no assertion is weakened | FR-INT-09, NFR-07 |
| AC-33 | An interrupted move leaves the old record; two tabs moving together move each project once; repeating changes nothing; a project that cannot be moved stays listed and exportable | FR-DB-06, 07 |
| AC-34 | A save by an earlier build after the move, also after the project was deleted, is announced and changes nothing by itself. Recovery makes a separate copy exactly once, and the deleted project does not return | FR-DB-08 |
| AC-35 | Overlapping save, rename and delete of one project, in every pair and order, in two tabs: exactly one takes effect and the other is refused. Three browsers | FR-INT-04, 08, 10 |
| AC-36 | A delete confirmed before another tab's change is refused, shows the current title and date, and needs a new confirmation | FR-INT-10 |
| AC-37 | With several queued saves, the first refusal drops the rest; neither original nor copy receives them; a result from an earlier session changes nothing in a newer one | FR-INT-12, 13 |
| AC-38 | A document that is both refused and possibly damaged offers no copy; a warning that appears while a copy is being stored survives the new id, and autosave stays paused | FR-INT-14 |
| AC-39 | Archives with a false declared size, truncated or excessive data, bad offsets, two `project.json` entries, encryption, ZIP64 or an unknown method are refused. With a small injected limit, unpacking stops within one input piece of the limit | FR-OPN-02, 11 |
| AC-40 | Invalid base64, a wrong signature, a cut or bit-flipped PNG and a missing end are refused in all three browsers, before the document is replaced. So are images with **correct chunk checksums and dimensions** whose pixel data has too few or too many rows, is cut, altered, random or empty, has an invalid row filter or a wrong checksum of its own | FR-OPN-03 |
| AC-41 | A project over the limits starts no normal download; the emergency download needs a confirmation, is named as recovery, keeps all layers, and leaves document state and stored revision unchanged | FR-EXP-04, 09 |
| AC-42 | With a save that never answers, the user can draw, export, and leave to the library, a new canvas or an import after a decision; no second write starts; a late success or failure does not touch the new document | FR-ERR-07 to 10 |
| AC-43 | Opening, renaming, deleting and moving that never answer free the interface, call the result unknown and are not repeated | FR-ERR-09 |
| AC-44 | On a newer database, save, rename, delete, move, recovery and cleanup are all refused, listing writes nothing, and version, stores and records stay identical, also when an expected store is missing | FR-DB-04 |
| AC-45 | A recovered copy is opened, edited, saved, renamed, reopened after a reload, duplicated and deleted. Every change goes to its own id, its title stays, it has no cloud link, and entry and file of the original project stay byte-identical. The same when the original was deleted: it does not return | FR-DB-10 |
| AC-46 | An unreadable old record is moved, and an unreadable late write is recovered; both keep identical bytes, stay listed, explain the problem when opened, and can be exported | FR-DB-06, 10, FR-STO-06 |
| AC-47 | With a damage warning, automatic and manual saves, leaving and copying start no write. A snapshot captured before the warning is stored correctly, and the warning and the paused status stay. After a refusal, closing, leaving and reopening release no dropped save; a save that waited while its document closed cannot replace a newer revision | FR-INT-15, 16 |

FR-ERR-06, FR-DB-09 and NFR-02 are checked by review of texts, release notes and design. They need no automated test.

## 12. Decisions

All decisions were approved on 2026-12-22.

| ID | Decision | Status |
|---|---|---|
| **D1** | IndexedDB through Dexie only; no OPFS | Approved |
| **D2** | Keep ZIP, `project.json` and format version 1 | Approved; validation corrected in §5 |
| **D3** | Database version 2 | Approved as revised: new authoritative stores that earlier builds cannot reach; old projects are moved, not shared (§6.4) |
| **D4** | Refuse outdated changes and offer a copy | Approved; now also covers rename, delete and queued saves (§6.3) |
| **D5** | 64 MiB archive and 100 MiB unpacked, provisional | Approved with conditions, met by FR-OPN-02, FR-EXP-04, 09, 10 and NFR-02. The server keeps 25 MB until F020 |
| **D6** | Open damaged projects as a copy | Approved with safeguards; limited to a wrong archive checksum with everything else valid (FR-OPN-05) |
| **D7** | Persistent-storage permission stays in F024 | Approved |
| **D8** | F004 may finish with the Firefox cause unresolved | Approved; FR-FFX-01 to 06 stay mandatory |
| **D9** | Native import and export belong to F004; checkpoints and crash recovery to F008 | Approved |

**Moving, not copying (D3).** Approved explicitly. An old tab or a restored earlier build therefore shows an empty library, although nothing is lost. Copying would need up to twice the storage and leave two versions of every project, of which the old one grows outdated.

**Accepted limits:** earlier builds do not show moved projects; older tabs may overwrite their own unrecovered records; browser storage stays subject to quota and eviction; the limits of 64 and 100 MiB are provisional; the cause of the Firefox stall may stay unknown after the required investigation.

**Final safeguards**, recorded with the approval:

| Safeguard | Where |
|---|---|
| Recovered projects use their new identity everywhere; unreadable bytes are preserved | FR-DB-10, AC-45, AC-46 |
| Image data is checked beyond checksums and dimensions | FR-OPN-03, AC-40 |
| A damage warning stops new saves, a valid earlier snapshot may finish, and closing revives nothing | FR-INT-15, FR-INT-16, AC-47 |

## 13. Risks and limits

- An earlier build cannot see projects after the move. Users with an old tab open need the notice in FR-DB-08 to understand why.
- Old tabs can still overwrite each other's unrecovered record in the old store, as today.
- Large files use much temporary memory. A browser can close the tab without giving Inkspace a chance to react.
- Concurrent edits of one project are kept apart, never merged.
- After a save without an answer, Inkspace cannot say whether the last changes were stored.
- The image check finds incomplete and invalid images. It cannot find wrong pixels in a complete, valid one.
- Browser storage can be evicted. F004 cannot prevent this.
- The Firefox stall may stay unexplained.

**Depends on:** F001 (services, CI), F002 (engine, sessions, queue, budget), F003 (request ownership, preset database). **Used later by:** F005, F006, F008, F014, F020 to F022, F024, F029.
