# Inkspace diagrams

[System architecture](system.svg) · [Project data model](database.svg)

Solid outlines indicate code present in the starter. Dashed outlines indicate planned work or evaluation. Tablet names are compatibility targets. Drawing works locally after the editor loads. Offline startup is a separate milestone.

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

- [Editor](../../frontend/src/App.vue), [drawing engine](../../frontend/src/editor/engine.ts), [WASM adapter](../../frontend/src/editor/wasm-brush.ts) and [Rust brush](../../rust/ink-brush/src/lib.rs) cover the local drawing path and Canvas fallback.
- [Local archives](../../frontend/src/lib/projects.ts), [cloud client](../../frontend/src/lib/cloud.ts), [Nginx](../../frontend/nginx.conf) and [Compose](../../compose.yaml) establish the two save paths.
- [Flyway V1](../../backend/src/main/resources/db/migration/V1__create_tables.sql) defines both tables. The [project API and entity](../../backend/src/main/java/dev/inkspace/api/project/), [accounts](../../backend/src/main/java/dev/inkspace/api/auth/) and [object storage service](../../backend/src/main/java/dev/inkspace/api/storage/ObjectStorageService.java) establish ownership and file lookup. The SQL cascade applies to project rows. MinIO deletion is an explicit API operation.
- [Backlog](../tasks.md) covers the standalone controller (T009), OPFS and workers (T067, T071), versioning (T080–T083), sync (T087–T090) and GPU evaluation (T106–T109). Version metadata is conceptual until a migration defines its schema.
