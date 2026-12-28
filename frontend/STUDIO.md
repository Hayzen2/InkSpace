# Inkspace frontend

Run `npm ci` in this directory, then `npm run dev`. The browser uses Canvas 2D when the optional wasm-pack output is absent. The existing Docker build supplies the Rust brush. Default hard round strokes with 18% spacing use that adapter when available. Soft edges and custom spacing use Canvas 2D. Pen, pencil and airbrush are round brush configurations. The brush marks in the preset list are illustrative.

## Creating a canvas

Search across all formats or choose a category. On a phone, open Presets at the top of the sheet. Save preset keeps the dimensions, units, resolution and background in this browser. After changing the settings of a saved preset, Save preset offers to update it or to save a new one. Up to 100 presets are kept. Recent holds the last eight distinct configurations used to create a document. Removing a preset leaves existing artwork intact.

Saved presets live in the IndexedDB database `inkspace-presets`. Every change is one transaction, so changes made in several tabs are all kept, and a change based on an outdated list is refused with an explanation. Presets from earlier versions are moved there once from the `ink-saved-presets` key in local storage. That key is left as it was and not read again. Recent stays in local storage.

With pixel units selected, changing DPI keeps pixel dimensions fixed. With mm, cm or inches selected, changing DPI keeps the physical size fixed. Each side keeps the value and unit it was entered in, so switching units never changes the canvas. Inkspace rounds each axis once, to the nearest whole pixel, with exact halves rounded up. For example, A4 at 300 DPI becomes 2480 × 3508 px. At 600 DPI it exceeds the current 4096 px limit. Every built-in preset fits this limit. A3, US Legal, Tabloid and the B4 manga draft use 240 DPI for that reason. A production B4 manuscript at 600 DPI needs a larger canvas. The preview shows the print size next to the pixels. Trim, print-safe areas and bleed guides are planned.

The estimate covers one uncompressed RGBA layer at four bytes per pixel. A 4096 × 4096 layer costs 64 MiB. A warning appears at 32 MiB per layer, before adding memory for the viewport, history and other layers. The estimate does not measure device memory.

Before creating, the dialog also compares the memory needed next to the open documents with the limit for this device. Over the limit, it explains why, offers the way to the open documents if closing some would help, and Create canvas is unavailable, but the settings can still be saved as a preset. Closing the dialog cancels a creation that has not opened yet. If creation fails, the dialog stays open with its values and the reason.

An .inkproj file stores the raster dimensions, background and resolution. Legacy projects default to white at 96 DPI. Transparent areas show a checkerboard in the editor. PNG exports keep transparency and encode the selected DPI rounded to whole pixels per metre. Individual image viewers may ignore print metadata.

## Project lifecycle

Start drawing creates a 1280 × 800 canvas. Use New canvas to choose dimensions. The top-left studio menu provides navigation, file actions and preferences. Samples, imports, mock downloads and resized canvases open as independent local copies. Document changes autosave after 1.2 seconds of inactivity by default. Reloading before a save completes can lose changes, so the browser warns first.

Every tab is a document of its own. It keeps its layers, undo steps, zoom, position and save status until it is closed, also while the library is open. Switching only shows another document: nothing is read, packed or decoded, and problems with storage never hold it up. A document with unsaved changes is saved after it was left, if autosave is on. A dot marks a tab with unsaved changes, and a triangle one that needs attention. The tabs work with the arrow keys, Home, End, Enter and Delete, and the studio menu lists the open documents.

Closing a document releases its memory. What is stored closes at once. With autosave on, changes are saved first; otherwise the question offers to save, to discard or to keep drawing. Reloading asks about each document that could lose something, and stopping keeps them all.

All open documents share one memory limit for their pixels. What does not fit next to them is refused with the reason, and Inkspace closes nothing by itself. A project that is too large for the limit can only be opened alone, after a question.

If another tab changed, renamed or deleted a project that is open here, the document stays as it is with its undo steps. Saving stops, the tab is marked and the status becomes a button. It offers to keep the work as a copy, to download it, or to open the newer version in its place. A save without an answer from the browser has an unknown result: nothing is written twice, and the user can go on or leave.

The library finds projects by name and orders them by date or name. The date is that of the last change to the project: drawing, saving changes and renaming set it. Opening, exporting, duplicating and repairing a picture leave the date of the original alone. Changes made in other tabs show up while the library is visible, and when it becomes visible again.

A copy has the stored bytes of the original, so it also works for a file that cannot be opened. Until its first save, an exported copy therefore still holds the name of the original inside the file, while the file itself has the name of the copy. Deleting is permanent: there is no trash. If storage does not answer in time, the library says that the result is unknown and locks the project until the answer arrives.

The library lists project entries without reading their files. Projects of earlier versions are moved to the current stores once, one at a time and with unchanged bytes. If an older tab saves a project after that, the library offers it as a separate copy. A project file that cannot be opened stays listed and can be exported as it is. The application has no offline startup cache or versioned recovery. Download an .inkproj copy before clearing browser data.

## Adapters

- `src/services/` contains AuthService, ProjectService and SyncService plus the sample catalog. Demo identity lasts until sign-out or reload. Use error@example.com to exercise a simulated authentication error. A repeated upload produces a conflict. Offline uploads require a manual retry. No credentials, remote backups or persistent queues are created. The HTTP client in `src/services/http/cloud.ts` remains disconnected. A future adapter needs real authentication, project ownership, version checks, retry and conflict resolution.
- `src/persistence/` owns browser storage (`storage/`) and project files (`project-files/`). `project-database.ts` defines the stores and the only place that changes them, `project-storage.ts` compares revisions, `project-changes.ts` tells other tabs, `earlier-projects.ts` takes over older projects, `project-reader.ts` checks files and `project-archive.ts` writes them.
- `src/session/` coordinates the open documents (`documents/`), their saves (`saving/`), changes to stored projects (`project-changes/`) and memory figures (`memory/`). `workspace.ts` is the one list of them and the only place that adds, shows and closes one. `workspace-document.ts` holds what belongs to one document, with its own autosaver, copier and picture repair. `studio-session.ts` holds the shared state and shows the active document to components. `save-queue.ts` gives saves, renames and deletions of a project one order, and `save-preparation.ts` lets one project be packed at a time. `autosave.ts` takes the content when a save gets its turn, and `document-owner.ts` checks that a result still belongs to the document that asked for it. `open-requests.ts` lets the latest request win. `document-binding.ts` remembers which stored revision a document belongs to, `version-check.ts` marks documents that another tab changed, `save-as-copy.ts` resolves a conflict, and `leave-document.ts` decides what closing would lose. `library-changes.ts` renames and deletes projects that may be open, `project-change.ts` runs a library action step by step, `project-news.ts` tells which answer about a project is the newest, and `thumbnail-repair.ts` replaces a bad picture.
- `src/editor/engine/drawing-engine.ts` runs the open documents (`engine-document.ts`) on one display canvas, each with its last twelve stroke operations. The document model (`document/`), the accounted raster buffers (`raster/`) and the dirty-region renderer (`rendering/`) are separate. Switching documents keeps the undo steps of each; closing a document ends them. Layer changes have no undo. Merge supports visible unlocked Normal layers only. Layer groups, masks, clipping and the disabled tools in All tools require future engine work.

## Verification

Run `npm test`, `npm run lint`, and `npm run build`. Install browsers with `npx playwright install chromium firefox webkit`, then run `npm run e2e`. Visual comparisons are Chromium on Windows with local fonts, fixed viewports and reduced motion. For proposed changes, set REVIEW=1 and run the visual spec to write candidates under review. Compare candidates by eye before replacing selected files in tests/baselines.

For Wacom, Huion and XP-Pen, record tablet model, OS, driver, browser, zoom and engine for each run. In Preferences → Tablet diagnostics, check light and heavy pressure, calibration and tilt. Draw tapering lines, fast arcs and strokes that leave the canvas. Test lifting, switching windows mid-stroke, palm contact, two-finger navigation and device rotation. Confirm no stuck stroke, lost artwork or pressure discontinuity. Check undo and saved output. Tilt is displayed only. Simulated pen events cannot establish device compatibility.

## Artwork credits

The included JPEGs are scaled public-domain art reproductions from Wikimedia Commons. They are editable samples.

- [The Great Wave off Kanagawa](https://commons.wikimedia.org/wiki/File:The_Great_Wave_off_Kanagawa.jpg) and [Fine Wind, Clear Morning](https://commons.wikimedia.org/wiki/File:Red_Fuji_southern_wind_clear_morning.jpg) by Katsushika Hokusai.
- [Almond Blossom](https://commons.wikimedia.org/wiki/File:Vincent_van_Gogh_-_Almond_blossom_-_Google_Art_Project.jpg) by Vincent van Gogh.
- [Plum garden comparison](https://commons.wikimedia.org/wiki/File:Hiroshige_Van_Gogh_1.JPG) with works by Utagawa Hiroshige and Vincent van Gogh.
