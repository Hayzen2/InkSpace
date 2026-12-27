# Inkspace frontend

Run `npm ci` in this directory, then `npm run dev`. The browser uses Canvas 2D when the optional wasm-pack output is absent. The existing Docker build supplies the Rust brush. Default hard round strokes with 18% spacing use that adapter when available. Soft edges and custom spacing use Canvas 2D. Pen, pencil and airbrush are round brush configurations. The brush marks in the preset list are illustrative.

## Creating a canvas

Search across all formats or choose a category. On a phone, open Presets at the top of the sheet. Save preset keeps the dimensions, units, resolution and background in this browser. After changing the settings of a saved preset, Save preset offers to update it or to save a new one. Up to 100 presets are kept. Recent holds the last eight distinct configurations used to create a document. Removing a preset leaves existing artwork intact.

Saved presets live in the IndexedDB database `inkspace-presets`. Every change is one transaction, so changes made in several tabs are all kept, and a change based on an outdated list is refused with an explanation. Presets from earlier versions are moved there once from the `ink-saved-presets` key in local storage. That key is left as it was and not read again. Recent stays in local storage.

With pixel units selected, changing DPI keeps pixel dimensions fixed. With mm, cm or inches selected, changing DPI keeps the physical size fixed. Each side keeps the value and unit it was entered in, so switching units never changes the canvas. Inkspace rounds each axis once, to the nearest whole pixel, with exact halves rounded up. For example, A4 at 300 DPI becomes 2480 × 3508 px. At 600 DPI it exceeds the current 4096 px limit. Every built-in preset fits this limit. A3, US Legal, Tabloid and the B4 manga draft use 240 DPI for that reason. A production B4 manuscript at 600 DPI needs a larger canvas. The preview shows the print size next to the pixels. Trim, print-safe areas and bleed guides are planned.

The estimate covers one uncompressed RGBA layer at four bytes per pixel. A 4096 × 4096 layer costs 64 MiB. A warning appears at 32 MiB per layer, before adding memory for the viewport, history and other layers. The estimate does not measure device memory.

Before creating, the dialog also compares the memory needed next to the open project with the limit for this device. Over the limit, it explains why and Create canvas is unavailable, but the settings can still be saved as a preset. Closing the dialog cancels a creation that has not opened yet. If creation fails, the dialog stays open with its values and the reason.

An .inkproj file stores the raster dimensions, background and resolution. Legacy projects default to white at 96 DPI. Transparent areas show a checkerboard in the editor. PNG exports keep transparency and encode the selected DPI rounded to whole pixels per metre. Individual image viewers may ignore print metadata.

## Project lifecycle

Start drawing creates a 1280 × 800 canvas. Use New canvas to choose dimensions. The top-left studio menu provides navigation, file actions and preferences. Samples, imports, mock downloads and resized canvases open as independent local copies. Document changes autosave after 1.2 seconds of inactivity by default. Tab switches and leaving the studio flush changes. If changes cannot be stored, leaving asks first, and the open canvas stays available for file export. Reloading before a save completes can lose changes.

If another tab changed or deleted the project, saving stops and the status becomes a button. It offers to keep the work as a copy, or to open the other version. A save without an answer from the browser has an unknown result: nothing is written twice, and the user can go on or leave.

The library finds projects by name and orders them by date or name. The date is that of the last change to the project: drawing, saving changes and renaming set it. Opening, exporting, duplicating and repairing a picture leave the date of the original alone. Changes made in other tabs show up while the library is visible, and when it becomes visible again.

A copy has the stored bytes of the original, so it also works for a file that cannot be opened. Until its first save, an exported copy therefore still holds the name of the original inside the file, while the file itself has the name of the copy. Deleting is permanent: there is no trash. If storage does not answer in time, the library says that the result is unknown and locks the project until the answer arrives.

The library lists project entries without reading their files. Projects of earlier versions are moved to the current stores once, one at a time and with unchanged bytes. If an older tab saves a project after that, the library offers it as a separate copy. A project file that cannot be opened stays listed and can be exported as it is. The application has no offline startup cache or versioned recovery. Download an .inkproj copy before clearing browser data.

## Adapters

- `src/services/` contains AuthService, ProjectService and SyncService plus the sample catalog. Demo identity lasts until sign-out or reload. Use error@example.com to exercise a simulated authentication error. A repeated upload produces a conflict. Offline uploads require a manual retry. No credentials, remote backups or persistent queues are created. The HTTP client in `src/services/http/cloud.ts` remains disconnected. A future adapter needs real authentication, project ownership, version checks, retry and conflict resolution.
- `src/persistence/` owns browser storage and project files. `project-database.ts` defines the stores and the only place that changes them, `project-storage.ts` compares revisions, `project-changes.ts` tells other tabs, `earlier-projects.ts` takes over older projects, `project-reader.ts` checks files and `project-archive.ts` writes them.
- `src/session/` coordinates the open document. `studio-session.ts` holds the shared state and the autosave timer, `save-queue.ts` orders writes per project, `autosave.ts` applies a save's result only to the session and revision it was taken from, and `open-requests.ts` lets the latest request win. `document-binding.ts` remembers which stored revision the document belongs to, `save-as-copy.ts` resolves a conflict, and `leave-document.ts` decides what happens to changes that are not stored. `project-change.ts` runs a library action step by step, `project-news.ts` tells which answer about a project is the newest, and `thumbnail-repair.ts` replaces a bad picture.
- `src/editor/engine/drawing-engine.ts` runs the document lifecycle and the last twelve stroke operations. The document model (`document/`), the accounted raster buffers (`raster/`) and the dirty-region renderer (`rendering/`) are separate. Switching documents resets stroke history. Layer changes have no undo. Merge supports visible unlocked Normal layers only. Layer groups, masks, clipping and the disabled tools in All tools require future engine work.

## Verification

Run `npm test`, `npm run lint`, and `npm run build`. Install browsers with `npx playwright install chromium firefox webkit`, then run `npm run e2e`. Visual comparisons are Chromium on Windows with local fonts, fixed viewports and reduced motion. For proposed changes, set REVIEW=1 and run the visual spec to write candidates under review. Compare candidates by eye before replacing selected files in tests/baselines.

For Wacom, Huion and XP-Pen, record tablet model, OS, driver, browser, zoom and engine for each run. In Preferences → Tablet diagnostics, check light and heavy pressure, calibration and tilt. Draw tapering lines, fast arcs and strokes that leave the canvas. Test lifting, switching windows mid-stroke, palm contact, two-finger navigation and device rotation. Confirm no stuck stroke, lost artwork or pressure discontinuity. Check undo and saved output. Tilt is displayed only. Simulated pen events cannot establish device compatibility.

## Artwork credits

The included JPEGs are scaled public-domain art reproductions from Wikimedia Commons. They are editable samples.

- [The Great Wave off Kanagawa](https://commons.wikimedia.org/wiki/File:The_Great_Wave_off_Kanagawa.jpg) and [Fine Wind, Clear Morning](https://commons.wikimedia.org/wiki/File:Red_Fuji_southern_wind_clear_morning.jpg) by Katsushika Hokusai.
- [Almond Blossom](https://commons.wikimedia.org/wiki/File:Vincent_van_Gogh_-_Almond_blossom_-_Google_Art_Project.jpg) by Vincent van Gogh.
- [Plum garden comparison](https://commons.wikimedia.org/wiki/File:Hiroshige_Van_Gogh_1.JPG) with works by Utagawa Hiroshige and Vincent van Gogh.
