# Inkspace frontend

Run `npm ci` in this directory, then `npm run dev`. The browser uses Canvas 2D when the optional wasm-pack output is absent. The existing Docker build supplies the Rust brush. Default hard round strokes with 18% spacing use that adapter when available. Soft edges and custom spacing use Canvas 2D. Pen, pencil and airbrush are round brush configurations. The brush marks in the preset list are illustrative.

## Creating a canvas

Search across all formats or choose a category. On a phone, open Presets at the top of the sheet. Save preset keeps the dimensions, units, resolution and background in this browser. Recent holds the last eight distinct configurations used to create a document. Removing a preset leaves existing artwork intact.

With pixel units selected, changing DPI keeps pixel dimensions fixed. With mm, cm or inches selected, changing DPI keeps the physical size fixed. Inkspace rounds each axis to the nearest whole pixel when converting to pixels. For example, A4 at 300 DPI becomes 2480 × 3508 px. At 600 DPI it exceeds the current 4096 px limit. The catalog keeps these larger formats visible so they can be adjusted. Trim, print-safe areas and bleed guides are planned.

The estimate covers one uncompressed RGBA layer at four bytes per pixel. A 4096 × 4096 layer costs 64 MiB. A warning appears at 32 MiB per layer, before adding memory for the viewport, history and other layers. The estimate does not measure device memory.

An .inkproj file stores the raster dimensions, background and resolution. Legacy projects default to white at 96 DPI. Transparent areas show a checkerboard in the editor. PNG exports keep transparency and encode the selected DPI rounded to whole pixels per metre. Individual image viewers may ignore print metadata.

## Project lifecycle

Start drawing creates a 1280 × 800 canvas. Use New canvas to choose dimensions. The top-left studio menu provides navigation, file actions and preferences. Samples, imports, mock downloads and resized canvases open as independent local copies. Document changes autosave after 1.2 seconds of inactivity by default. Tab switches and leaving the studio flush changes. Failed saves keep the open canvas available for file export. Reloading before a save completes can lose changes.

The library uses the existing IndexedDB database. The adapter reads old Blob records and writes ArrayBuffer archives for compatibility with WebKit. Legacy records acquire previews and dimensions on their next save. Library listing currently loads archives into memory. Large collections need separate metadata and lazy archive reads. The application has no offline startup cache or versioned recovery. Download an .inkproj copy before clearing browser data.

## Adapters

- `src/lib/services.ts` contains AuthService, ProjectService and SyncService plus the sample catalog. Demo identity lasts until sign-out or reload. Use error@example.com to exercise a simulated authentication error. A repeated upload produces a conflict. Offline uploads require a manual retry. No credentials, remote backups or persistent queues are created.
- `src/lib/projects.ts` owns StorageService, IndexedDB and ZIP interchange. `src/lib/studio.ts` coordinates local snapshots and pending edits; `src/lib/save-queue.ts` orders writes per project, and `src/lib/autosave.ts` applies a save's result only to the session and revision it was taken from. The existing HTTP client in `src/lib/cloud.ts` remains disconnected. A future adapter needs real authentication, project ownership, version checks, retry and conflict resolution.
- `src/editor/engine.ts` runs the document lifecycle and the last twelve stroke operations. It keeps the document model (`document.ts`), the accounted raster buffers (`raster.ts`) and the dirty-region renderer (`renderer.ts`) apart. Switching documents resets stroke history. Layer changes have no undo. Merge supports visible unlocked Normal layers only. Layer groups, masks, clipping and the disabled tools in All tools require future engine work.

## Verification

Run `npm test`, `npm run lint`, and `npm run build`. Install browsers with `npx playwright install chromium firefox webkit`, then run `npm run e2e`. Visual comparisons are Chromium on Windows with local fonts, fixed viewports and reduced motion. For proposed changes, set REVIEW=1 and run the visual spec to write candidates under review. Compare candidates by eye before replacing selected files in tests/baselines.

For Wacom, Huion and XP-Pen, record tablet model, OS, driver, browser, zoom and engine for each run. In Preferences → Tablet diagnostics, check light and heavy pressure, calibration and tilt. Draw tapering lines, fast arcs and strokes that leave the canvas. Test lifting, switching windows mid-stroke, palm contact, two-finger navigation and device rotation. Confirm no stuck stroke, lost artwork or pressure discontinuity. Check undo and saved output. Tilt is displayed only. Simulated pen events cannot establish device compatibility.

## Artwork credits

The included JPEGs are scaled public-domain art reproductions from Wikimedia Commons. They are editable samples.

- [The Great Wave off Kanagawa](https://commons.wikimedia.org/wiki/File:The_Great_Wave_off_Kanagawa.jpg) and [Fine Wind, Clear Morning](https://commons.wikimedia.org/wiki/File:Red_Fuji_southern_wind_clear_morning.jpg) by Katsushika Hokusai.
- [Almond Blossom](https://commons.wikimedia.org/wiki/File:Vincent_van_Gogh_-_Almond_blossom_-_Google_Art_Project.jpg) by Vincent van Gogh.
- [Plum garden comparison](https://commons.wikimedia.org/wiki/File:Hiroshige_Van_Gogh_1.JPG) with works by Utagawa Hiroshige and Vincent van Gogh.
