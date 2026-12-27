# Inkspace diagrams

[System architecture](system.svg) · [Project data model](database.svg)

Solid outlines indicate code present in the starter. Dashed outlines and the dashed cloud-save arrow indicate planned work or evaluation; the service adapters simulate cloud saving today and call the API only for `/api/health` readiness. Tablet names are compatibility targets. Drawing works locally after the editor loads. Offline startup is a separate milestone.

## Editing

The SVGs are self-contained and editable in a vector editor. The Archify models are [system.json](system.json) and [database.json](database.json). The [static renderer](render.mjs) adds the landscape layout, roadmap boxes, flow colors and object storage panel. Edit it alongside the models when changing connections or placement. Archify's automatic layout differs from these previews.

From the project root, run `node docs/architecture/render.mjs` to rebuild both previews using the existing system SVG for embedded Archify logo paths. To rebuild from scratch, run the following in this directory with the Archify skill directory set as `$env:ARCHIFY` in PowerShell.

```powershell
node "$env:ARCHIFY/bin/archify.mjs" finalize architecture system.json system.html --quality showcase --json
node "$env:ARCHIFY/bin/archify.mjs" finalize erd database.json database.html --quality showcase --json
node "$env:ARCHIFY/bin/export-svg.mjs" system.html marks.svg light
node render.mjs marks.svg
```

## Evidence

- [Editor](../../frontend/src/app/App.vue), [drawing engine](../../frontend/src/editor/engine/drawing-engine.ts) with its [document state](../../frontend/src/editor/document/document-state.ts), [raster buffers](../../frontend/src/editor/raster/raster-factory.ts) and [renderer](../../frontend/src/editor/rendering/renderer.ts), [WASM adapter](../../frontend/src/editor/brush/wasm-brush.ts) and [Rust brush](../../rust/ink-brush/src/lib.rs) cover the local drawing path and Canvas fallback.
- [Local projects](../../frontend/src/persistence/), the [service layer](../../frontend/src/services/index.ts) (mock cloud adapters selected; HTTP health adapter; unselected [HTTP cloud prototype](../../frontend/src/services/http/cloud.ts)) on the [shared API client](../../frontend/src/services/http/api-client.ts), [Nginx](../../frontend/nginx.conf) and [Compose](../../compose.yaml) establish the two save paths. The browser's cloud UI is a session-only mock until F019 and F020.
- [Flyway V1](../../backend/src/main/resources/db/migration/V1__create_tables.sql) defines both tables. The [project API and entity](../../backend/src/main/java/dev/inkspace/api/project/), [accounts](../../backend/src/main/java/dev/inkspace/api/auth/) and [object storage service](../../backend/src/main/java/dev/inkspace/api/storage/ObjectStorageService.java) establish ownership and file lookup. The SQL cascade applies to project rows. MinIO deletion is an explicit API operation. [Readiness](../../backend/src/main/java/dev/inkspace/api/health/) combines PostgreSQL and storage; the API keeps running when MinIO is down and only [storage.minio](../../backend/src/main/java/dev/inkspace/api/storage/minio/) talks to MinIO.
- The browser database `inkspace-local` has the stores `entries`, `files` and `moved` for projects. Its store `projects` is the one earlier versions write to. It stays, but only to take over what they saved. After a change, a tab sends the id of the project through the `BroadcastChannel` `inkspace-projects`. The message holds no content, and nothing depends on its arrival: a stored revision decides every conflict.
- [Backlog](../tasks.md) covers OPFS and workers (F029), tiled rasters and calibration of the provisional 1 GiB raster budget (F029), versioning (F021), sync (F022) and GPU evaluation (F029). Version metadata is conceptual until a migration defines its schema.
