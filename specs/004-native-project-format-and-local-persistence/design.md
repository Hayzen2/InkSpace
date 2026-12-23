# F004 — Native Project Format and Local Persistence: Technical Design

Companion to [spec.md](spec.md) and [implementation-plan.md](implementation-plan.md). Audited on `main` at `dae1373`. Status: revision 2, approved on 2026-12-22 with three final safeguards (§5.1, §7.4, §7.7). Implemented and verified, see [verification-log.md](verification-log.md).

"Local" in this document always means the browser's IndexedDB. PostgreSQL and MinIO belong to the optional cloud save and are not touched.

## 1. Current architecture

```mermaid
flowchart LR
  E["Drawing engine"] -->|serialize| A["Autosave"]
  A --> Q["Save queue<br/>per project, per tab"]
  Q --> P["project-archive<br/>ZIP + JSON"]
  P --> D[("IndexedDB<br/>inkspace-local v1")]
  D -->|every full record| L["Library"]
  D -->|every full record| T["Tab switch, mock upload"]
  F["Import dialog"] --> P
  P --> O["Open requests"] --> E
```

The weak points: writes to the database do not look at what is already there, reading one project or a title loads every file, and the reader trusts the content of the ZIP.

## 2. Evidence

A production build of `dae1373` was made in a temporary folder and driven with Playwright 1.66.0. Windows 11, 16 logical processors, 16 GB RAM, of which 0.7 to 3.7 GB was free. No file of the repository was changed. The scripts were temporary; the plan rebuilds the useful ones as tests. The second round used production builds of five real commits, served on one origin.

| Question | Method | Result |
|---|---|---|
| Lost work between tabs | Two pages, one context, strokes in both, records compared | Lost in all three browsers |
| Effect of a version upgrade on earlier builds | Second page raises the native version to 20 while the app is open | Not blocked. The old page reconnects to the newer version and **keeps writing**. An upgrade alone protects nothing |
| Separate stores as a fence | Prototype of §7 against five earlier builds | Old builds write only to `projects` (§7.4) |
| Overlapping save, rename, delete | Prototype; a held transaction makes both wait; two tabs | Save with rename, save with delete, delete with save, delete with delete: one succeeds, one is refused, in three browsers |
| Opening a newer database with Dexie | A version 30 database without an expected store | Plain Dexie adds the store and raises the version to 31. With the gate of §7.5 nothing changes |
| fflate 0.8.4 with broken archives | 12 altered archives, one 64 MiB bomb of 65 KB | §5.1 |
| Browsers with broken PNGs | Six variants, `Image` in three browsers | §5.1 |
| Cost of the library | 20 records of 5 MiB, three reads each | Table below |
| Size cost of base64 in the ZIP | 16 MiB of random bytes, compression level 4 | 16.5 MiB, 3 % more than raw |
| Firefox startup | §9 | Not reproduced |

| Read (ms, slowest of three) | Chromium | Firefox | WebKit |
|---|---|---|---|
| Whole records, as today | 361 | 845 | 408 |
| Small entries with previews | 10 | 13 | 16 |
| One full record | 18 | 32 | 19 |

## 3. Proposed architecture

```mermaid
flowchart LR
  subgraph app["app/ and features/"]
    IM["Import dialog"]
    LB["Library"]
    CF["Conflict and leave dialogs"]
  end
  subgraph session["session/"]
    AS["Autosave"] --> SQ["Save queue"]
  end
  subgraph persistence["persistence/"]
    RD["Reader<br/>checks"]
    WR["Writer<br/>one packer"]
    ST["Project storage<br/>compare and change"]
    MV["Move old projects"]
  end
  DB[("inkspace-local v2<br/>entries + files")]
  OLD[("projects<br/>old store")]
  IM --> RD
  SQ --> WR --> ST --> DB
  DB -->|entries| LB
  DB -->|one file| RD
  OLD --> MV --> DB
  ST -->|refused| AS --> CF
```

### Responsibilities

| Module | Change | Responsibility |
|---|---|---|
| `persistence/project-archive.ts` | Change | Pack (one function), limits, unpack one entry in pieces |
| `persistence/archive-directory.ts` | New | Finds the single `project.json` entry and checks its description |
| `persistence/layer-image-check.ts` | New | Checks the base64 and the PNG structure of one layer |
| `persistence/project-reader.ts` | New | Turns untrusted bytes into a checked document, or a typed problem |
| `persistence/project-database.ts` | New | Opens the database, gate against newer versions, one entry point for all changes |
| `persistence/project-storage.ts` | Change | List, read, save, rename, delete |
| `persistence/earlier-projects.ts` | New | Moves old projects; finds and recovers later writes of earlier builds |
| `persistence/storage-errors.ts` | New | Classifies storage errors and gives the plain message |
| `persistence/library-startup-marks.ts` | New | Names and records the startup stages |
| `editor/raster/crc32.ts` | New, from `png-density.ts` | One table-based running checksum for PNG and ZIP |
| `session/document-binding.ts` | New | Links the open document to its stored revision (§7.7) |
| `session/autosave.ts`, `studio-session.ts` | Change | Refused saves, unanswered saves, status texts |
| `session/leave-document.ts` | New | One decision for every way of leaving |
| `editor/document/document-state.ts`, `engine/drawing-engine.ts` | Small change | `becomeCopy(id)`; the size check after decoding |
| `app/use-documents.ts`, `use-project-actions.ts`, `App.vue` | Change | Single reads, seen revisions, cancellable import |
| `app/dialogs/ImportProject.vue` | Change | Own request, own error, questions |
| `app/dialogs/SaveConflict.vue`, `LeaveDocument.vue` | New | The choices of the specification |
| `features/library/use-library.ts`, `Gallery.vue` | Change | Entries without files, unknown, slow, blocked and failed states, notice for older tabs |

`validateDocument`, the save queue, the renderer, the memory budget and the preset database are not changed. No generic folder and no new dependency is added.

## 4. File format

```text
name.inkproj                 ZIP, one entry, deflate level 4
└── project.json             UTF-8, at most 100 MiB
    ├── version: 1           checked first
    ├── id, title            text; id is replaced on import
    ├── cloudId?             removed on import and copy
    ├── width, height        1 to 4096 whole pixels
    ├── dpi?                 default 96
    ├── background?          "transparent" or #rrggbb, default #ffffff
    └── layers[1..40]        first = bottom
        ├── id, name, visible, opacity 0..1
        ├── locked?          written only when true
        ├── blend?           written only when not "source-over"
        └── png              "" or data:image/png;base64,…
```

**Why it stays.** Base64 costs about 3 % in file size after compression, because deflate removes most of its overhead. Its real cost is temporary memory while reading. Separate PNG entries in the ZIP would lower that, but every earlier build would refuse the file. That trade belongs to F029 if measurements call for it.

### Compatibility policy

```mermaid
flowchart TD
  F["project.json"] --> V{"version"}
  V -->|"higher whole number"| N["Refuse: made with a newer Inkspace"]
  V -->|"missing or other"| I["Refuse: not a valid project"]
  V -->|"1"| C{"Valid fields?"}
  C -->|no| X["Refuse with reason"]
  C -->|yes| U{"Unknown fields?"}
  U -->|no| O["Open"]
  U -->|yes| Q{"Copy without them?"}
  Q -->|no| Z["Nothing changes"]
  Q -->|yes| K["Open as a copy"]
  O --> D["Fill defaults in memory"]
  K --> D
```

- There is one format version, so there is no conversion today. If version 2 comes, its reader converts older documents in memory, after validation, and the file changes only when the user saves.
- Unknown fields are looked for in the document and in each layer, against the fixed list above.
- A stored project opened as a copy gets a new id and counts as unsaved, like an import. Its record stays.
- Builds before F004 drop unknown fields silently. Therefore any future field that matters must raise the version (FR-FMT-05); those builds then refuse the file.

| From → to | Result |
|---|---|
| Correct file of any earlier build → F004 | Opens |
| Malformed file that an earlier build accepted → F004 | Refused on purpose, unchanged |
| F004 → earlier build, up to 25 MiB | Opens; checked by `compat.spec.ts` |
| F004 → earlier build, over 25 MiB | Refused there with its size message, unchanged |
| Future version → F004 | Refused as newer, unchanged |

This table is about files. The browser database follows other rules (§7.4).

## 5. Reading and writing files

### 5.1 What the libraries and browsers really do

| Input | `unzipSync` of fflate | Consequence |
|---|---|---|
| Declares fewer bytes than it holds | Returns the first bytes, **no error** | Count the real output |
| Declares more | Error | Fine |
| Wrong checksum, encryption flag, other name in the local header | Accepted | Check ourselves |
| Two `project.json` entries | The last one wins | Refuse |
| Cut data, offsets outside, unknown method | Error | Fine, with our message |

| Image, all three browsers | `Image` | Consequence |
|---|---|---|
| Cut in half, or one flipped bit in the pixels | **Loads**, with wrong or missing pixels | A successful load proves nothing; check the PNG structure |
| Missing end marker | Loads, pixels correct | Refused, because it was cut |
| Wrong header checksum, header only | Error | Fine |
| Space inside the base64 | Loads | Refused; Inkspace never writes it |

The next images have the right dimensions and **correct checksums for every chunk**. Only the compressed pixel data is wrong. The test image has 4,096 pixels.

| Pixel data | `Image` loads | `decode()` fails in | Wrong pixels | Found by |
|---|---|---|---|---|
| Half the rows | All three | none | 2,048 | Size of the unpacked data |
| Twice the rows | All three | none | 0 | Size |
| Cut | All three | Firefox, WebKit | 4,096 | Incomplete stream |
| One flipped bit | All three | none | 2,112 | Size here; otherwise the data's own checksum |
| Random bytes | All three | WebKit | 4,096 | Invalid stream |
| Empty | All three | Firefox, WebKit | 4,096 | Invalid stream |
| Invalid row filter | All three | Firefox, WebKit | 2,176 to 4,096 | Filter byte |
| Wrong checksum of the data (Adler-32) | All three | none | 0 (Chromium), 64 | That checksum, which fflate does not compare |

Neither checksums of chunks nor a successful load or `decode()` prove that a picture is complete.

### 5.2 Reader

```ts
type Concern = 'damaged' | 'unknown-fields'

// Reads a project from untrusted bytes. Throws ProjectFileError with a message for
// the user. Allocates no canvas. `limits` is injected, so tests can use small ones.
function readProject(
  file: Blob, current: () => boolean, limits?: ArchiveLimits,
): Promise<{ document: DrawingDocument; concerns: Concern[] }>
```

```mermaid
sequenceDiagram
  actor U as Artist
  participant D as Import dialog
  participant R as Reader
  participant S as Session
  participant E as Engine
  U->>D: Choose file
  D->>R: Archive, unpack, JSON
  R->>R: Version, fields, images
  alt Not valid
    R-->>D: Reason, stays visible
  else Damaged or unknown fields
    D->>U: Open a copy?
    U-->>D: Yes, or nothing changes
  end
  R-->>S: Checked document, new id
  S->>S: Save the open document
  S->>E: Memory estimate, then decode
  Note over D,E: Cancelling works up to here
  E-->>S: Documents swapped
  S-->>U: New project, first save
```

1. **Size.** `file.size` against the archive limit, before any byte is read.
2. **Directory.** `archive-directory.ts` reads the end record and the central directory. It accepts exactly one `project.json`, on one disk, without encryption or ZIP64, stored or deflated. Offsets and sizes must lie inside the file, and the local header must name the same entry and method. Other entries are skipped. This is not a general ZIP reader: it describes one entry and rejects everything unusual.
3. **Unpacking.** The compressed bytes are read with `file.slice` in blocks and pushed into the streaming `Inflate` of fflate in pieces of at most 4 KiB. After each piece the real output is counted. Above the declared size or the limit, processing stops. One piece can expand about 1,032 times, so the overshoot is at most about 4 MiB; with a limit of 1 MiB, the test bomb was stopped at 4 MiB with 4 KiB pieces and at 16 MiB with 16 KiB pieces, while 64 KiB pieces let all 64 MiB through. At the end, output and declared size must be equal, and the stream must be complete.
4. **Checksum and text.** The CRC-32 runs along with the output. Each output piece goes to a streaming `TextDecoder` that rejects invalid UTF-8, so the unpacked bytes are never held as one block. A wrong checksum is only noted.
5. **JSON**, then `version` alone, then `validateDocument` unchanged, empty ids, and unknown fields.
6. **Layer images**, one after the other. The data URL must have the exact prefix and strict base64. It is decoded in slices, and `layer-image-check.ts` walks the PNG chunks: signature, header first with exactly the canvas size, lengths inside the data, a correct checksum for each chunk, at least one data chunk, end marker last. Then it unpacks the pixel data with the streaming `Unzlib` of fflate, in the same small pieces, and keeps no pixels. It counts the bytes, stops above the expected number, and requires exactly `height × (1 + bytes per row)`, a filter byte of 0 to 4 at the start of each row, and the right Adler-32 at the end. The bytes per row follow from the colour type and depth in the header. Interlaced images are refused: Inkspace only stores what the browser canvas writes, which was 8-bit RGBA without interlacing in all three browsers. This is not a PNG decoder; the browser still decodes.
7. **Question**, if there is a concern. If anything above failed, there is only the refusal.
8. **Existing steps**: save the open document, memory estimate, over-budget question, `engine.open`. For an opened file, the engine also compares the decoded size with the canvas before it swaps documents. New and resized canvases keep today's behaviour, because a resized copy has layers of another size on purpose.

The reader checks `current()` between blocks and layers, so cancelling takes effect quickly. A checksum says that data did not change by accident. It says nothing about who made the file; the other checks stay in force either way.

The check of chunk checksums costs about 92 ms for 32 MiB. The check of the pixel data took 218 to 294 ms for a 2048 × 2048 layer with half its bytes random (Node). It runs once per layer when a project is opened, not when it is saved. Unpacking 32 MiB of base64 took 595 to 681 ms in 4 KiB pieces and about 550 ms in 64 KiB pieces, so small pieces cost little. All were measured in Node; the implementation measures the browsers.

A flipped bit in an archive usually breaks a layer image too, and then the project is refused. The question appears when only something else is affected. The wording "Could not decode a raster layer" stays in the message for image problems, because existing tests check it.

### 5.3 Writer and export

```mermaid
flowchart TD
  D["Open document"] --> S{"Drawing?"}
  S -->|stroke| E["End stroke"] --> C
  S -->|undo or redo| W["Wait for idle"] --> C
  S -->|no| C["Serialize in one step"]
  C --> P["Pack, in a worker if large"]
  P --> L{"Within limits?"}
  L -->|"yes, save"| B[("IndexedDB")]
  L -->|"yes, export"| F["Download .inkproj"]
  L -->|"no, save"| R["Refused, last revision stays"]
  L -->|"no, export"| Q{"Emergency download?"}
  Q -->|confirmed| G["… (recovery).inkproj"]
  Q -->|declined| N["Nothing downloaded"]
```

- `serialize()` is synchronous, so one export or save always describes one moment. It reuses the encoded PNG of unchanged layers.
- `packForStorage` and `packDocument` do the same work, one in a worker and one blocking. One asynchronous `packProject` replaces both.
- The limits are defined once and used by reader and writer. That is what makes a normal export reopenable.
- The emergency question names what can be done instead: fewer or merged layers for a normal file, a PNG in addition. It never replaces the layered file with a PNG.
- After waiting, the export compares the engine session number. If another document is open by then, it stops.
- Export from the library downloads the stored file as it is. Samples and mock cloud items have no file and are packed as today.

```ts
// Removes control characters and <>:"/\|?*, and spaces and dots at the end.
function projectFilename(title: string, kind: 'project' | 'recovery'): string
```

## 6. IndexedDB, OPFS or both

| | IndexedDB, as today | OPFS | Both |
|---|---|---|---|
| File and library entry change together | One transaction | No transactions; write a new file, then switch a pointer | Not possible in one step |
| Browser support | All target browsers; in use and tested | Available in current browsers, but fast access needs a worker, and support for writing from the main thread varies | The weaker of both |
| Quota and eviction | Shared per site | The same quota and eviction | The same |
| Files up to 64 MiB | Works; one 5 MiB record is read in 14 to 32 ms | Better for partial reads and appending | Better for partial reads |
| Several tabs | Transactions are serialized by the browser | Own locking | Own locking and cleanup |
| Interrupted write | Rolled back by the browser | Leftover files to detect and remove | Leftovers and missing files |
| Existing projects | Move inside one database, in one transaction each | Move between two storages, without a common transaction | The same |
| Earlier builds | Do not see moved projects; cannot change them (§7.4) | The same | The same |

**Recommendation: IndexedDB only.** Inkspace always reads and writes a project as a whole, so it would not use the strengths of OPFS. The measured problem is reading files that are not needed, and keeping them in a store of their own solves it. OPFS becomes interesting with tiled storage (F029) or many checkpoints (F008).

## 7. Local storage

### 7.1 Data model

```mermaid
erDiagram
  entries ||--|| files : "same id, same transaction"
  entries {
    string id PK
    string revision "new for every change"
    string title
    number updatedAt "display and order only"
    string preview "optional"
    number width "optional"
    number height "optional"
  }
  files {
    string id PK
    ArrayBuffer file "ZIP; a Blob if it was one"
  }
  moved {
    string id PK "id of a moved old project"
  }
  projects {
    string id PK "old store, for earlier builds only"
  }
```

- `entries` and `files` together are the only authoritative source. An entry without a file, or the reverse, is an error and is never written.
- `projects` keeps its name, key and index. F004 only reads from it and removes what it has moved.
- `moved` keeps the ids of moved projects for good, also after they are deleted. It is small and holds no titles.
- Light fields are separate because IndexedDB cannot read part of a record. Since only F004 writes them, they cannot become outdated, so there is no repair and no cleanup.

### 7.2 Interface

```ts
type Seen = { id: string; revision: string }
type ChangeResult =
  | { kind: 'stored'; entry: ProjectEntry }
  | { kind: 'refused'; current: ProjectEntry | null } // null: deleted

interface ProjectStorage {
  // Newest first. Never writes.
  list(): Promise<ProjectEntry[]>
  read(id: string): Promise<{ entry: ProjectEntry; file: Blob } | null>
  // `seen` is null for a new project.
  save(content: ProjectContent, seen: Seen | null): Promise<ChangeResult>
  rename(seen: Seen, title: string): Promise<ChangeResult>
  remove(seen: Seen): Promise<ChangeResult>
}
```

This stays one concrete module without an adapter layer. All changes, including the move and the recovery of §7.4, go through one function in `project-database.ts`:

```text
change(work):
  open the database if needed
  in one read-write transaction over entries, files, moved and projects:
    refuse if this connection's database version is above 20
    result = work()                       // awaits database requests only
  return result                           // after the transaction completed
```

### 7.3 Library initialization

```mermaid
flowchart TD
  A["App starts"] --> O["Open database"]
  O -->|version 1| U["Add empty stores"] --> R
  O -->|version 2| R["Read entries"]
  O -->|newer| N["Read only, no changes"] --> R
  R --> S["Show entries"]
  S --> C{"Old projects left?"}
  C -->|no| E["Library complete"]
  C -->|not yet moved| M["Move one, show it"] --> C
  C -->|written later by an old tab| T["Notice: recover as copies"] --> E
  O -->|blocked| B["Ask to close other tabs"] -->|closed| R
  O -->|failed| X["Reason and Retry"] --> O
  O -->|no answer for 4 s| W["Say storage is slow"] --> R
```

Old projects are found by a read of keys only. The library is shown as empty only when the entries are read and no old project is left. On a newer database, the steps "move" and "recover" do not exist.

### 7.4 Moving old projects and fencing off earlier builds

**Why the first design was wrong.** It shared the `projects` store with earlier builds. Dexie reopens a newer database without an error, and earlier builds then write to that store without any check. Comparing dates afterwards could miss such writes and could not undo them.

**The fence.** Earlier builds contain one store name, `projects`. IndexedDB gives access only to stores named in a transaction. New stores are therefore out of their reach, whatever version they open. The old store must stay: when a prototype removed it, the `dae1373` build added it again and raised the version from 20 to 21 (three browsers).

```mermaid
stateDiagram-v2
  [*] --> Old: saved by an earlier build
  Old --> Authoritative: move, id not yet known
  Authoritative --> Deleted: delete with seen revision
  Authoritative --> Authoritative: save, rename
  [*] --> Late: earlier build saves a known id
  Late --> Late: earlier build saves again
  Late --> Copy: user recovers, new id
  Copy --> [*]
  Deleted --> [*]: id stays noted
```

```text
move(id):                                  recover(id):            // on user action
  row = projects.get(id)                     row = projects.get(id)
  none → already moved                       none → already recovered
  id in moved → late write, leave it         new id, title + " (older tab)"
  add entry (new revision) and file          add entry and file
  add id to moved                            delete projects[id]
  delete projects[id]
```

| Situation | Behaviour |
|---|---|
| Interrupted, aborted, tab closed | The transaction did not happen; the project is still in the old store; the next start continues |
| Two tabs move at once | The browser runs the transactions one after the other; the second finds nothing |
| Earlier build saves in the middle | Its write runs before the move (and is moved) or after it (and is a late write) |
| Late write to a project deleted in F004 | The id is in `moved`, so it is offered as a copy and never becomes the old project again |
| New project created by an earlier build | Unknown id: moved normally. Its next save there is a late write |
| File cannot be read as a project | Moved anyway, bytes unchanged. Opening it explains the problem |
| No room for the copy inside the transaction | Aborted; stays old; listed from its old record; export works; retried on the next start or when opened |

A late write can hold work that exists nowhere else, so it is never dropped. It is not recovered automatically either: an old tab saves every 1.2 s while drawing, and each visit to the library would create another copy.

**Identity of a recovered copy.** The file inside still names the original id, because the bytes are kept as they are. The stored id is therefore the only identity:

- `project-reader.ts` returns the content; the caller sets the id from the entry it opened, never from the file. If the two differ, the title also comes from the entry and the cloud link is removed.
- The binding (§7.7) is created from the entry. The first save, or a rename, writes the new id and title into the file.
- Rename, duplicate and mock upload follow the same rule. Delete uses the entry only.
- `recover` and `move` never parse the file, so unreadable bytes are kept and can be exported.

**Test with real builds.** A prototype of these stores ran against production builds of `31e7896`, `783652d`, `c86eec7`, `0c313b9` and `dae1373`: draw in the old tab, upgrade in a second tab, abort one move, move from two tabs, draw again in the old tab, delete, recover, reload the old build.

| Browser | Builds | Result |
|---|---|---|
| Chromium, Firefox | All five | Aborted move kept the old record; moved once; the old save changed only `projects`; `entries` and `files` identical; the deleted project did not return; one copy recovered; version stayed 20 |
| WebKit | All except `31e7896` | The same |
| WebKit | `31e7896` | Not testable: this build stores Blobs, which Playwright's WebKit refuses ("Error preparing Blob/File data"), so it never saves a project there |

This was a prototype with plain IndexedDB. The implementation repeats the test with the product code.

**Going back.** An earlier build opens the version 2 database, finds an empty `projects` store and shows an empty library. Moved projects stay untouched. What it saves meanwhile is handled as above when F004 returns. Releases are therefore corrected with a newer build, and the release notes say so. No downgrade path is built.

**Alternatives.** *A separate new database* fences equally well, but a move between two databases is two transactions, so a crash could leave a project in both or, in the wrong order, in neither. *Copying instead of moving* keeps the old library visible, but doubles storage and leaves an ageing second version. *Making the old store unreadable* for earlier builds has no reliable method.

### 7.5 Newer databases

Two measures protect a database written by a later Inkspace:

1. `change()` checks the version of its own connection inside the transaction. Every changing path uses it, and nothing else opens a read-write transaction.
2. Dexie would add missing stores to a newer database while merely opening it. It is therefore given a small gate around `indexedDB.open` that refuses any version above 20. Opening without a version, Dexie's normal way into a newer database, still works. Measured in three browsers: a version 30 database without `files` stayed unchanged with the gate, and became version 31 without it.

Reading is allowed if `entries` and `files` exist and a record has the expected fields; the file then goes through the reader or is exported as stored. Otherwise the message asks to reload or update.

### 7.6 Saving, renaming, deleting

```mermaid
sequenceDiagram
  participant A as Autosave
  participant Q as Queue
  participant W as Packer
  participant T as Transaction
  A->>A: Snapshot, preview, sequence number
  A->>Q: Write for this project
  Q->>W: Pack, if not refused before
  W-->>Q: File within limits
  Q->>T: change()
  T->>T: Stored revision = seen?
  alt Same
    T->>T: Put entry and file
    T-->>A: Completed: new revision
    A->>A: "Saved locally" if still current
  else Different or missing
    T-->>A: Refused, nothing written
  else Aborted
    T-->>A: Error, last revision stays
  end
```

```text
save(content, seen), inside change():
  stored = entries.get(content.id)
  seen is null  → continue only if there is no stored entry
  otherwise     → continue only if stored.revision == seen.revision
  put file, put entry with a new revision
rename and remove: the same comparison, then change title and file, or delete both
```

- Packing and `file.arrayBuffer()` finish before the transaction starts, because it must not wait for anything else.
- The browser runs overlapping read-write transactions one after the other, across tabs. That is the protection. The queue only keeps order within one tab.
- *Rename* gets the revision from the library entry the user chose. The file is read, its title is changed in the parsed JSON so that unknown fields survive, and it is packed before the transaction. If the file cannot be read or is newer, the rename is refused. The open project is renamed through the engine, as today.
- *Delete* gets the revision that was on screen at the confirmation. If it is refused, the library refreshes and a new confirmation shows the current title and date. It uses that newer revision.
- *Duplicate* and *import* always use a new id with `seen = null`, so they can never replace anything.
- "Saved locally" means that the browser reported the transaction as complete. It is a statement about that moment. Another tab may change the project afterwards; the next save finds out. A browser may also write to disk slightly later, so a power loss can bring back the last complete revision, never a mixture.

### 7.7 Document binding and queued saves

```ts
// Links one document session to its stored project. Queued saves keep a reference to
// it, so they can never reach a project that the document took on later.
interface DocumentBinding {
  readonly projectId: string
  readonly session: number
  seen: Seen | null
  refused: boolean // never goes back to false
  open: boolean // false once the document is closed; `refused` stays as it was
}
```

A write reads `refused` and `seen` when its turn comes, not when it is queued. Otherwise the second of two queued saves would conflict with the first.

| Situation | Behaviour |
|---|---|
| Two saves queued, no conflict | F002 rule: the older one is skipped if it has not started; otherwise the second uses the revision of the first |
| Three queued, the running one is refused | `refused` is set; the others end without writing |
| A refused document is closed, left or opened again | Its binding stays refused, so nothing in its queue can start. Opening again creates another binding |
| Another document is opened | The binding is no longer `open`: no snapshots, no status. A write already waiting may still run under its own id, unless `refused`. Its comparison in the transaction stops it if the project has changed |
| The document becomes suspect while writes wait | No new snapshot. Writes captured before the warning are valid and may finish. They update `seen`, but the status stays "Autosave paused" and the document stays unsaved |
| The same project is opened again | Waits for its queue, as today, then reads and gets a new binding with the new revision |
| Late result of an earlier binding | Updates that binding only; no status, revision or dirty mark of the current one |

### 7.8 Conflicts and copies

```mermaid
stateDiagram-v2
  [*] --> Active
  Active --> Active: stored
  Active --> Refused: changed or deleted elsewhere
  Refused --> Refused: keep drawing, export
  Refused --> Copying: save as a copy
  Copying --> Refused: failed
  Copying --> Active: stored, new id adopted
  Refused --> [*]: open the other version, confirmed
```

Save as a copy, in this order:

1. Take a snapshot with a new id, the title plus " copy", and no cloud id.
2. Save it with `seen = null` through the queue of the new id. The old binding stays refused.
3. If it was stored and the same document session is still open, `engine.becomeCopy(newId)` changes the id and title and removes the cloud id. A new binding with the new revision starts, the tab takes the new id, and anything drawn meanwhile counts as unsaved.
4. If it failed, nothing has changed, and the user can try again with the same new id.

`becomeCopy` does not reopen the document. Rasters, undo history, session number and integrity stay. In particular, a document that became suspect during step 2 stays suspect, and autosave stays paused.

A suspect document starts no new save, as F002 requires. Integrity is checked in the same step that takes the snapshot, so a snapshot is either from before the warning, and valid, or not taken at all. This also holds for the save before leaving and for step 1 of a copy. If a refused document becomes suspect, the dialog explains both, offers export and *Open the other version*, and no copy.

The status "Changed in another tab" becomes a button that opens the dialog. The first refusal shows one notice. No dialog opens while the user is drawing. No message is sent between tabs: the check in the transaction decides, and an earlier hint would add a second mechanism for little gain.

## 8. Failures and recovery

### 8.1 Failed saves

```mermaid
flowchart TD
  W["Save"] --> R{"Result"}
  R -->|completed| OK["Saved locally"]
  R -->|refused| C["Changed in another tab"]
  R -->|quota, abort, error| F["Save failed + reason"]
  R -->|no answer for 10 s| N["Storage is not responding"]
  F --> K["Last revision stays<br/>Document open and unsaved"]
  C --> K
  N --> U["Result unknown<br/>No second write"]
  K --> D["Draw, export PNG or .inkproj"]
  U --> D
  K -->|"next change or manual save"| W
  U -->|answer arrives| R
```

| Cause | How it is recognised | Message (final wording during implementation) |
|---|---|---|
| Storage full | `QuotaExceededError` anywhere in the error chain | Browser storage full. Your last saved version is kept. Export this project to keep your changes. |
| Storage unavailable or disabled, including restrictions of private windows | Missing `indexedDB`, `SecurityError`, `InvalidStateError`, other open failures | This browser does not let Inkspace store projects right now. You can draw and export. |
| Aborted transaction | `AbortError` and other write errors | The project could not be saved. Your last saved version is kept. |
| Too large | Limits of §5 | This project is too large to save here. Your last saved version is kept. |
| Newer database | §7.5 | Inkspace was updated in another tab. Reload this page to save here. |
| Blocked | Dexie `blocked` event | Close other Inkspace tabs to open your library. |
| Unreadable project | `ProjectFileError` | From the reader; the project stays listed and exportable |
| Site data removed while open | Save finds no entry | As deleted elsewhere |

- The existing `recovery` test expects "storage full" in the alert, so the wording keeps it.
- `hasCause` moves from `preset-store.ts` to `storage-errors.ts` and is used by both. The preset messages stay.
- The existing `beforeunload` warning and the save on `visibilitychange` stay. Neither is a guarantee. The warning now also covers a write without an answer, even if its document was left.

### 8.2 Operations without an answer

A pending IndexedDB request cannot be reliably cancelled, and a write may complete at any later time. The design therefore never assumes an outcome. It separates *waiting* from *owning the interface*.

```mermaid
flowchart TD
  L["User leaves the document"] --> S{"Everything stored?"}
  S -->|yes| G["Go"]
  S -->|"write running"| W["Wait, at most 10 s"] --> S
  S -->|"failed, paused, no answer"| D{"Leave dialog"}
  S -->|refused| C{"Conflict dialog"}
  D -->|keep waiting| W
  D -->|download project| E["Export"] --> D
  D -->|leave| X["Close binding, go"]
  D -->|stay| B["Back to the document"]
  C -->|resolved| G
  C -->|leave without saving| X
  C -->|stay| B
  X -.->|late answer| Y["Affects storage only"]
```

- `leave-document.ts` is the only place that decides. Library, tab switch, open, import, new canvas, resize, tab close and the Reload button all use it.
- **After leaving**, the old write stays in its queue under its own id with its own binding. If it completes, the project is simply stored. If it fails, one notice names the consequence. It cannot touch the new document.
- **While a write has no answer**, autosave takes no new snapshots for that project. This bounds memory. When the answer comes, one save covers all newer changes.
- **New canvas and import** need no storage after the decision. Their first save gets its own unanswered state if the database still hangs.
- **Opening a stored project** shows "Storage is slow…" with *Cancel* after 4 s. Cancelling uses the existing request token, so a late read is ignored. If that project's own write is still without an answer, opening waits for it, because it could otherwise show an older revision.
- **Rename, delete, move, recover** release the interface after 10 s with "Inkspace does not know yet whether this worked." The operation is not repeated. When the answer comes, the library refreshes.
- **Going to the library** does not wait for the list. The page changes and shows the loading or slow state, never an empty library.
- **Reload** goes through the leave dialog first. If the user chooses to leave, unsaved work is lost only by that decision.

## 9. Firefox startup

### 9.1 Measurement

Each start used a new browser context and an empty profile database. A script loaded before the app recorded the times. A separate control database used plain IndexedDB, and a timer measured pauses of the main thread. Values are median / maximum in milliseconds, for two parallel runs.

| Load | Starts | Until database requested | Open | List read | Read to shown | Control open | Over 5 s |
|---|---|---|---|---|---|---|---|
| None | 10 + 11 | 941 / 2550, 912 / 1675 | 312 / 1060, 194 / 363 | 6 / 17, 6 / 114 | 23 / 107, 26 / 69 | 233 / 1211, 224 / 1480 | 0 |
| 14 busy threads | 14 + 11 | 416 / 4079, 460 / 3215 | 89 / 2295, 104 / 641 | 3 / 77, 2 / 55 | 13 / 43, 10 / 31 | 88 / 2748, 81 / 2796 | 0 |
| Builds, type checks, 6 threads | 14 + 15 | 658 / 865, 655 / 1287 | 77 / 157, 97 / 242 | 7 / 194, 9 / 180 | 13 / 91, 14 / 52 | 87 / 118, 87 / 124 | 0 |

The stall was not reproduced. The measurement shows where time goes in a normal start: before the database is requested, and while the database is created. It cannot show what happened in the recorded failures. Those failures were past the first part, because their snapshots already showed "Opening library…".

### 9.2 Checkpoints

```mermaid
flowchart LR
  A["app-start"] --> B["db-requested"]
  B --> C["db-upgrade"] --> D["db-open"]
  B --> D
  D --> E["list-read"] --> F["list-shown"]
  B -.-> G["db-blocked"]
  B -.-> H["db-failed"]
  E -.-> H
```

The stages are `performance.mark` entries named `inkspace:library:<stage>`. They cost almost nothing, hold no project data, appear in browser profiles, and can be read by tests. The last mark present tells the kinds of stall apart:

| Last mark, 5 s after navigation | Control database | Meaning |
|---|---|---|
| none or `app-start` | any | Page or process start is slow |
| `db-requested` | also waiting | Storage of the whole browser is slow |
| `db-requested` | finished | This database is slow or blocked; look at Dexie and connections |
| `db-open` | any | Slow first transaction or read |
| `list-read` | any | Result not shown: application defect |
| `list-shown` | any | Test timing |

### 9.3 Behaviour in the app

- After 4 s without a result, the text on the same line becomes "Your browser is slow to open its storage. You can start drawing; your projects appear when it is ready." with a **Reload** button (§8.2). 4 s is above the slowest open measured (2.3 s).
- There is no automatic second attempt. Browsers handle open requests for one database in order, so a second one would wait behind the first. The first attempt stays valid, and its result is shown whenever it comes.
- After a real failure, **Retry** opens again. The existing counter in `use-library.ts` ignores results of older attempts.
- This is feedback. It does not make Firefox faster and is not described as a fix.

### 9.4 Investigation rules

The opt-in workload `tests/perf/library-startup.spec.ts` repeats starts against two builds in turn, with the control database, and writes the stages of every start to its result file. Limits:

- At most two workers and 50 starts per build and load; two loads: none, and a build running beside it.
- Two full Firefox suite runs per build, in turn.
- A run does not start with less than 1.5 GB of free memory, and stops below 1 GB.

A fix needs a confirmed stage and cause, and a check that fails without it. If there is none, the log states "unresolved" and lists the hypotheses still open. Independently of the outcome, deterministic tests hold the database open, the list read and a write, and check the behaviour of §8.2.

## 10. Frontend integration

- **Import dialog.** `openFile` returns its `OpenRequest`, like `create` does today. The dialog cancels it on dismissal and on unmount, shows its error and questions in reserved space, and clears the file field after each choice.
- **Conflict and leave dialogs.** Use `Modal` and existing button styles. The safest choice has the focus; choices that lose changes say so in their label.
- **Library.** Loading, slow, blocked and failed states share the line that exists today. The notice for older tabs uses the same area. Entries keep their design. `Item` loses `file` for local projects and gains `revision`.
- **Status area.** Keeps its place and `role="status"`. It becomes a button only while there is something to decide.
- **Limit text.** The import dialog says 64 MiB instead of 25 MiB.

## 11. Memory and ownership

**Raster memory** keeps the F002 rules without change. Reading, checking, saving, exporting, listing and moving create no raster. Opening needs what it needs today. Taking a new id for a copy needs none.

**Other memory** is not counted, because the app cannot measure it. As an illustration only, a file at both limits involves:

| Form | Size | Lifetime |
|---|---|---|
| Archive | 64 MiB on disk; read in blocks | One block at a time |
| Unpacked text | About 100 MiB as a string with one byte per character; twice that if the browser uses two | Until parsing ends |
| Parsed layers | About 100 MiB of base64 strings, partly alongside the text | Until the document is open; the engine keeps those of unedited layers, as today |
| Check of one layer | Small slices | One slice at a time |
| Decoded image | Counted as raster memory by F002 | One at a time |
| Saving | JSON text, its UTF-8 bytes, the compressed file, and copies for the worker | Until stored |

Several of these exist at once, together with the open document, its undo images and the browser's own overhead. Several hundred MiB are realistic for the largest files. The exact peak depends on the browser and is **not** guaranteed by the limits.

Rules that keep it as low as practical:

- Read the archive in blocks, decode text while unpacking, and drop the text before checking layers.
- Check and decode one layer at a time.
- Hand buffers to the worker instead of copying them where fflate supports it, and keep no reference after packing.
- Hold at most one running save and one waiting snapshot per project.
- Move one old project at a time.

A failed allocation that the browser reports ends as a failed import, export or save and leaves the document alone. Under heavy pressure, a browser may instead close the tab. Then the last stored revision is what remains, which is why every change is one transaction. Rasters stay owned by the engine; a cancelled open releases them as today.

Capacity measurements stay in F029 and are not needed for F004.

## 12. Decisions and alternatives

| ID | Decision | Alternative and why not |
|---|---|---|
| TD-1 (D1) | IndexedDB only | OPFS or both: §6 |
| TD-2 (D2) | Format unchanged | Binary PNG entries: smaller reading peak, but refused by all earlier builds |
| TD-3 (D3) | New authoritative stores in the same database; old store kept as a dead end | Shared store with later checks: earlier builds can overwrite. Second database: no common transaction for the move |
| TD-4 (D3) | Move, one project per transaction, after the upgrade | Move inside the upgrade: loads every project at once, and one failure blocks the database. Copy: double storage and two versions |
| TD-5 (D4) | Compare revisions in the changing transaction | Web Locks for a whole session: block a tab that only looks, and earlier builds ignore them. Messages between tabs: too late to protect |
| TD-6 | Random revision identifier | Date: can repeat or go back. Counter: works too, but says nothing more |
| TD-7 | Store the copy first, then change the id of the open document | Change the id first: a failed save would leave a document that belongs to nothing. Reopen: needs room for a second document and loses undo |
| TD-8 (D5) | Limits checked on real output, in small pieces | Trust the declared size: shown to be wrong. `unzipSync`: cuts silently |
| TD-9 (D6) | Small directory reader and PNG check of structure and data size, fflate for the compression | Another ZIP or PNG library: a new dependency for a few fields. Relying on the browser: shows broken images |
| TD-10 (D8) | Marks and honest feedback | Timeout with reopening: queued behind the same request, and it would hide the evidence |
| TD-11 | Late writes of old tabs are recovered on request | Automatic copies: one per library visit while an old tab is drawing. Replacing the last copy: could overwrite work |
| TD-12 | An unanswered write is "unknown", and the user may leave | Treat as failed and write again: two writes, or a false message |

## 13. Testing

| Level | Covers |
|---|---|
| Unit (Vitest) | Directory reader, real-output limit, text decoding, PNG check, order of checks, unknown fields, defaults, frozen validator, filename, binding and queue rules, leave decisions with a controlled clock, `becomeCopy`, error classification |
| Browser storage (Playwright, three browsers) | Move, late writes, overlapping changes, abort, quota, blocked, newer database, held operations, offline, reload |
| Earlier builds | Files both ways; database fence with real builds, opt-in through `COMPAT_BASE_URL` |
| Visual and accessibility | New dialogs and states in both themes; existing baselines |
| Exploratory | Firefox startup workload, library and unpacking times |

- Vitest runs without IndexedDB. Transaction behaviour is therefore only claimed from real browsers.
- **Adversarial files** are real altered archives and images that run through the real parsers, one per row of §5.1. Limits are injected (for example 1 MiB), so nothing large is allocated.
- **Overlaps** are made as in F003: a transaction of the test holds the stores until both changes wait. No timer decides the order.
- **Held operations**: an `open`, a read or a `put` whose result is withheld and later released as success or failure. Tests use the page clock where the browser allows it.
- **Fence**: the older build and the new build must share one origin. A small test server serves both, chosen by a query parameter, as in the prototype. A stored copy of a version 1 database covers the move in the normal suite.
- **Never on a newer database**: compare version, store names and records before and after each changing path.
- "Reads no project file" is checked by counting value reads of `files`, not by time.
- `engine.spec.ts` delays saves through `Blob.arrayBuffer()`. The save path keeps that call.
- `engine.spec.ts`, `canvas.spec.ts` and `stack/wasm.spec.ts` read or hold the `projects` store directly. Their helpers change to the new stores. Their assertions do not.
- New specs: `tests/project-files.spec.ts` and `tests/project-storage.spec.ts`. `CLAUDE.md` gets a row for each.

## 14. Documentation to update during implementation

| File | Change |
|---|---|
| `docs/flows/04-autosave-recovery` (JSON, SVG) | Revision check, conflict, unanswered storage, leaving; remove OPFS from the planned step |
| `docs/flows/07-import-export` | Check order, 64 MiB, copy of a damaged file, emergency download, cancelling |
| `docs/flows/01-user-journey` | Library from entries, moving old projects, slow storage |
| `docs/architecture/system` | Browser database with its authoritative stores; OPFS only under F029 |
| `docs/architecture/README.md`, `docs/flows/README.md` | Source notes for the new modules |
| `README.md`, `frontend/STUDIO.md`, `frontend/REVIEW.md`, `CLAUDE.md` | Where to look, limits, new specs, and that going back to an earlier build hides moved projects |
| `docs/tasks.md` | F004 and F008 boundary (D9); completion only after CI |

`docs/architecture/database` shows PostgreSQL and MinIO and does not change. The browser database is described in this design and in the flow notes.
