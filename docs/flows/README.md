# Inkspace system flows

Solid outlines show behavior in the starter. Dotted outlines (flows 05 and 06) show steps the UI only simulates with its session-only mock until real sign-in and cloud saving ship. Dashed outlines show planned work. Follow the solid arrows for the main path and the dashed arrows for alternatives, recovery, and fallbacks. A dashed arrow can lead to a feature that already works.

| Flow | Archify source | What to look for |
| --- | --- | --- |
| [Artist journey](01-user-journey.svg) | [JSON](01-user-journey.json) | Guests can draw and save locally. Offline startup requires the planned cache. |
| [Drawing and rendering](02-drawing-rendering.svg) | [JSON](02-drawing-rendering.json) | Rust runs inside the browser. Each segment invalidates only its footprint and one frame composites it. Canvas 2D paints a segment if the module is missing or its compute fails; a failed pixel write undoes the stroke. |
| [Layer editing and history](03-layer-editing.svg) | [JSON](03-layer-editing.json) | Hidden and locked layers block painting; locked layers also refuse delete and merge. Undo swaps in a prepared layer only when it is complete. |
| [Local autosave and recovery](04-autosave-recovery.svg) | [JSON](04-autosave-recovery.json) | IndexedDB holds the latest save per project, written through a per-project queue. Results apply only to the same session and revision. Older checkpoints and OPFS are planned. |
| [Cloud save and synchronization](05-cloud-sync.svg) | [JSON](05-cloud-sync.json) | Manual uploads and proposed opt-in synchronization have separate paths. |
| [Authentication and project access](06-authentication.svg) | [JSON](06-authentication.json) | A JWT identifies the caller. Existing projects also require an owner match. |
| [Project import and export](07-import-export.svg) | [JSON](07-import-export.json) | Native archives preserve layers. PNG export flattens them. |

## Editing and rebuilding

Each JSON file is an Archify v2 workflow. Edit its labels, nodes, and edges. The [landscape renderer](render.mjs) uses the same models and the embedded logos from [system.svg](../architecture/system.svg). It draws decision diamonds for the decision icon, purple processing nodes for the active icon, and dashed outlines for the Planned tag. Adjust the corresponding routing entries when moving or adding branches. The native Archify viewer uses its own automatic layout.

From the project root, run `node docs/flows/render.mjs` with Node 22 or later to regenerate the seven self-contained SVGs. Each SVG can also be edited directly in a vector editor. Regeneration overwrites direct edits.

## Source notes

- [Artist workspace](../../frontend/src/App.vue) and [document defaults](../../frontend/src/editor/model.ts) govern startup, new canvases and local recovery. A user can also choose New or Open after restoration. See [tasks](../tasks.md) F002, F003 and F008.
- [Canvas presets and sizes](../../frontend/src/editor/canvas.ts) and the [dialog's editing rules](../../frontend/src/editor/canvas-draft.ts) describe a new canvas. [Saved presets](../../frontend/src/lib/preset-store.ts) have an IndexedDB database of their own, `inkspace-presets`, apart from projects. An [open request](../../frontend/src/lib/open-requests.ts) can be cancelled until the engine has replaced the open document.
- [Drawing engine](../../frontend/src/editor/engine.ts), [WASM adapter](../../frontend/src/editor/wasm-brush.ts) and [Rust brush](../../rust/ink-brush/src/lib.rs) cover the stroke pipeline. The engine keeps [document state](../../frontend/src/editor/document.ts), [raster buffers](../../frontend/src/editor/raster.ts) and the [renderer](../../frontend/src/editor/renderer.ts) apart. Input control is currently split between the editor and engine. F009 covers input and tablet verification. F013 and F014 cover broader history.
- [Project archives](../../frontend/src/lib/projects.ts) and the workspace handle local persistence. The save timer resets after each change. A save due during a stroke or undo waits for it to finish. Writes go through the [per-project queue](../../frontend/src/lib/save-queue.ts), and the [autosaver](../../frontend/src/lib/autosave.ts) pauses them while the document's pixels are suspect. F004, F008 and F024 cover storage, recovery and quota handling.
- The browser's cloud UI uses [mock adapters](../../frontend/src/lib/services/mock/) (session only); the [Mock cloud dialog](../../frontend/src/App.vue) checks [readiness](../../frontend/src/lib/services/http/health.ts) through the [shared API client](../../frontend/src/lib/api/client.ts). The [project API](../../backend/src/main/java/dev/inkspace/api/project/ProjectController.java), [storage service](../../backend/src/main/java/dev/inkspace/api/storage/ObjectStorageService.java) and [schema](../architecture/database.svg) define manual saves. An update checks ownership before file validation. A create validates the file and assigns the JWT owner. Existing uploads reuse the object key. F020 wires real cloud saving; F021 and F022 cover versioning and optional sync.
- [Authentication](../../backend/src/main/java/dev/inkspace/api/auth/AuthController.java) and [Spring Security](../../backend/src/main/java/dev/inkspace/api/config/SecurityConfig.java) issue and check bearer tokens. The project access example uses an existing project. Listing filters by owner. F019 covers wiring sign-in into the UI and hardening. Errors use problem details with a request ID.
- [File commands](../../frontend/src/App.vue) and [archive validation](../../frontend/src/lib/projects.ts) support native import and export plus PNG export. F018 covers image formats. F028 limits planned PSD support to tested features.
