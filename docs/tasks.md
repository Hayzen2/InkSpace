# Inkspace — Feature Implementation Backlog

**Development approach:** Vertical-slice feature implementation.

The existing frontend mockup is the presentation foundation. Each feature should deliver working functionality and integrate it with that frontend in the same implementation. Do not split feature delivery into separate frontend and backend phases.

For server-backed features, implement the database/storage changes and Spring Boot API, connect the existing frontend through its service adapter, remove the relevant mocks, and verify the complete workflow. For local drawing features, implement the TypeScript/Rust/WASM engine and connect it to the existing frontend without requiring server requests.

The 77 original features have been consolidated into 30 independently specifiable features. New feature IDs reflect the recommended implementation order. Dependencies and performance findings may justify moving a feature earlier. No time estimates are included.

## Feature Backlog

Each top-level checkbox represents one specification. The nested scope items preserve all 77 original feature areas. The legacy IDs are provided for traceability only; do not create separate specifications for them.

### System Foundation

- [x] **F001 — System Foundation**
  - Backend Foundation: Spring Boot, PostgreSQL, Flyway, MinIO, Docker, API conventions. (Original F001)
  - Frontend Service Integration: Replaceable API clients, mock adapters, error handling. (Original F002)

- [x] **F002 — Document and Raster Rendering Engine**
  - Document Engine: Document model, dimensions, layers, metadata, editing commands. (Original F003)
  - Raster Rendering Engine: Raster storage, compositing, canvas rendering, incremental updates. (Original F004)

### Project and Canvas Features

- [x] **F003 — Canvas Creation and Presets**
  - Canvas Creation and Presets: Canvas types, dimensions, DPI, orientation, backgrounds, saved presets. (Original F005)

- [x] **F004 — Native Project Format and Local Persistence**
  - Native Project File Format: Editable document serialization and version compatibility. (Original F006)
  - Local Project Storage: IndexedDB persistence and retrieval. (Original F007) OPFS belongs to F029.
  - Follow-up from F001: under heavy test load, Firefox occasionally stalls on the first IndexedDB read, leaving the library on "Opening library…" for over 5 s. It also happens on the code from before F001 (see `specs/001-system-foundation/verification-log.md`). F004 measured it again without reproducing it, so the cause is still unknown (see `specs/004-native-project-format-and-local-persistence/verification-log.md`). F005 saw what looks like it once, in its baseline run, and could not explain it either.

- [x] **F005 — Project Library and Management**
  - Project Library and Management: Real local projects, thumbnails, search, rename, duplicate, delete. (Original F008)

- [x] **F006 — Multi-Document Workspace**
  - Multi-Document Workspace: Document tabs, switching, independent document states. (Original F009)

- [ ] **F007 — Canvas Navigation and Modification**
  - Canvas Navigation: Zoom, pan, rotation, mirroring, navigator. (Original F010)
  - Canvas Resizing and Cropping: Dimension changes and pixel preservation. (Original F011)
  - Canvas Properties: Changing the DPI and background of an open document, without resampling. Assigned here by F003.

- [ ] **F008 — Local Autosave and Recovery**
  - Local Autosave and Recovery: Automatic saving, checkpoints, crash recovery. (Original F012)
  - Native Project Import and Export: Opening and downloading editable .inkproj files. (Original F013) Reading, checking and writing these files, safe saving in several tabs, and copies after a conflict belong to F004. F008 keeps checkpoints, older revisions and recovery after a crash.

### Drawing Engine Features

- [ ] **F009 — Drawing Input and Tablet Support**
  - Drawing Input Management: Pointer Events, mouse, pen, touch, cancellation. (Original F014)
  - Drawing Tablet Support: Pressure sensitivity, supported tilt, stylus eraser, diagnostics, calibration. (Original F015)
  - Touch and Gesture Controls: Canvas gestures, pen/touch conflict handling. (Original F022)

- [ ] **F010 — Rust/WASM Brush Engine**
  - Raster Brush Engine: Brush stamps, interpolation, stroke rasterization. (Original F016)
  - Rust/WASM Brush Processing: Pixel processing, browser integration, TypeScript fallback. (Original F017)
  - Brush Dynamics and Stabilization: Pressure curves, smoothing, size, opacity, hardness, flow. (Original F018)

- [ ] **F011 — Drawing Brushes and Preset Management**
  - Basic Drawing Brushes and Erasers: Pencil, pen, marker, round brush, airbrush, erasers. (Original F019)
  - Brush Preset Management: Brush library, previews, custom presets, favorites. (Original F020)

- [ ] **F012 — Color Management**
  - Color Management: Color picker, eyedropper, swatches, palettes. (Original F021)

### Layer and Editing Features

- [ ] **F013 — Raster Layer Management**
  - Raster Layer Management: Create, rename, delete, duplicate, reorder, thumbnails. (Original F023)
  - Layer Property Management: Visibility, locking, opacity. (Original F024)
  - Layer Merge and Flatten: Merge layers, merge visible, flatten. (Original F026)

- [ ] **F014 — Undo, Redo and Document History**
  - Undo, Redo and History: Reversible drawing and document operations. (Original F025)
  - Incremental History Storage: Pixel deltas and bounded undo/redo memory. (Original F070)
  - Follow-up from F007: undo of a canvas resize can be refused for lack of memory when a layer was duplicated after painting in the added area, because duplicating is not an undo step. The step and its pixels are kept, and older steps wait behind it. Accepted until F014 (see F007 `spec.md` §8.3).

- [ ] **F015 — Advanced Layer Management**
  - Layer Blending Modes: Multiply, Screen, Overlay and other supported modes. (Original F027)
  - Layer Group Management: Folders, nested layers, group properties. (Original F028)
  - Layer Masks and Clipping: Masks, clipping, alpha locking. (Original F029)

- [ ] **F016 — Selection and Transformation**
  - Geometric and Lasso Selection: Rectangle, ellipse, freehand and polygonal lasso. (Original F030)
  - Advanced Selection: Magic wand, tolerance, feathering, selection combinations. (Original F031)
  - Clipboard and Transformation: Cut, copy, paste, move, scale, rotate, flip. (Original F032)
  - Advanced Transformation: Free transform, distortion, perspective. (Original F033)

- [ ] **F017 — Drawing and Editing Tools**
  - Fill Bucket and Gradient Tools: Flood fill, tolerance, gap closing, gradients, reference layers. (Original F034)
  - Geometric Drawing Tools: Lines, rectangles, ellipses, polygons. (Original F035)
  - Text Tool: Text editing, fonts, formatting, rasterization. (Original F036)

- [ ] **F031 — Image Scaling**
  - Image Scaling: Change the pixel size of the whole artwork by resampling, with a choice of quality, DPI rules and undo. New, not one of the 77 original features. F007 changes only the canvas and never stretches artwork (see `specs/007-canvas-navigation-and-modification/spec.md`).

- [ ] **F018 — Image Import and Export**
  - Image Import and Export: PNG, JPEG, WebP, transparency, image quality. (Original F037)

### Account and Cloud Features

- [ ] **F019 — Authentication and Account Management**
  - User Registration: User database, registration API, registration form integration. (Original F038)
  - Authentication and Session Management: Login/logout, sessions, token validation, frontend authentication state. (Original F039)
  - User Account Management: Profile API, account settings, password recovery. (Original F040)

- [ ] **F020 — Cloud Project Management and Storage**
  - Cloud Project Management: Project metadata, CRUD APIs, cloud library integration. (Original F041)
  - Cloud Project File Storage: MinIO uploads/downloads, ownership validation, frontend file operations. (Original F042)
  - Cloud Project Saving: Store editable documents remotely, save status, progress and error handling. (Original F043)
  - Follow-up from F001: when storage hangs, an upload fails with 503 only after the server's 30 s read timeout, but the browser client gives up at 15 s. Align the client and server timeouts, and tell the user what happened.

- [ ] **F021 — Cloud Versioning and Storage Management**
  - Cloud Project Versioning: Version metadata, immutable storage, version history and restore UI. (Original F044)
  - Cloud Storage Quota Management: Storage limits, usage API, storage settings UI. (Original F045)
  - Cloud Storage Consistency: Partial failure recovery, safe deletion, orphan cleanup. (Original F050)

- [ ] **F022 — Cloud Synchronization and Conflict Resolution**
  - Automatic Cloud Synchronization: Synchronization API, client scheduler, sync indicators. (Original F046)
  - Offline Synchronization and Recovery: Persistent upload queue, retries, network reconnection. (Original F047)
  - Synchronization Conflict Resolution: Revision validation, conflict response, resolution dialogs. (Original F048)
  - Cross-Device Project Access: Authenticated cloud restoration and document opening. (Original F049)

### Offline and Application Preferences

- [ ] **F023 — Offline and PWA Support**
  - Offline and PWA Support: Installation, asset caching, offline launch, safe updates. (Original F051)

- [ ] **F024 — Application and Workspace Preferences**
  - Application Preferences: Theme, general preferences and persistent settings. (Original F052)
  - Keyboard Shortcut Management: Shortcut execution, customization, conflict validation. (Original F053)
  - Workspace Customization: Panel resizing, docking, layout preferences, distraction-free mode. (Original F054)
  - Storage and Recovery Management: Local storage usage, backups, recovery settings. (Original F055)

### Advanced Illustration Features

- [ ] **F025 — Advanced Brush Engine**
  - Textured Brush Processing: Brush-tip textures, grain, rotation, scattering. (Original F056)
  - Smudge and Color Mixing: Pixel sampling and pigment blending algorithms. (Original F057)
  - Natural Media Simulation: Watercolor, oil painting, wet-paint simulation. (Original F058)

- [ ] **F026 — Drawing Assistance and Comic Tools**
  - Drawing Grids and Guides: Configurable grids, snapping, guides. (Original F059)
  - Symmetry Drawing: Mirrored and radial drawing. (Original F060)
  - Perspective Rulers: One-, two-, three-point perspective guides. (Original F061)
  - Reference Image Management: Floating and docked reference images. (Original F062)
  - Comic and Manga Tools: Comic panels, trim, bleed, safe areas. (Original F066)

- [ ] **F027 — Image Processing and Adjustment Layers**
  - Color Adjustment Tools: Brightness, contrast, saturation, levels, curves. (Original F063)
  - Image Filters: Blur, sharpening, noise, grayscale, inversion, previews. (Original F064)
  - Adjustment Layers: Non-destructive image adjustments. (Original F065)

- [ ] **F028 — Professional File Interoperability**
  - PSD Import and Export: Supported Photoshop document interoperability. (Original F067)
  - PDF Export: Supported print and comic page exports. (Original F068)

### Performance and Production Features

- [ ] **F029 — Rendering and Performance Optimization**
  - Tiled Raster Storage: Sparse tiles and cross-tile brush rendering. (Original F069)
  - Background Processing: Web Workers, asynchronous file and image processing. (Original F071)
  - WASM Processing Optimization: Batched samples, reduced memory transfers. (Original F072)
  - GPU-Accelerated Rendering: WebGL2/PixiJS, context recovery, renderer fallback. (Original F073)
  - Large Canvas Optimization: Memory budgeting, large documents, multilayer performance. (Original F074)
  - Deferred from F002: measurements the F002 machine could not make safely (see `specs/002-document-raster-engine/verification-log.md`).
    - Calibrate the raster budget ceiling. It is 1 GiB as an approved provisional choice, not a measured safe limit. Run the bounded capacity workload (W5) in each browser and apply the rule in the F002 design (§6.4).
    - Measure device capacity on low-memory and mobile devices, including Safari's total canvas limit.
    - Run the large-document stroke workload (W3) with partial and forced full frames.
    - Compare stroke timing (frame pacing, long tasks, stroke-end latency) with the pre-F002 baseline over five runs, for W1–W3.
    - Run the open-and-dispose workload (W4) and check that the JS heap returns to its starting level.
  - Deferred from F003: presets that need a side longer than 4096 px. Once such canvases are supported, restore 5K (5120 × 2880 px) and Long webtoon (800 × 10000 px) under new preset ids, and add a B4 manga manuscript at 600 DPI (6071 × 8598 px).
  - Deferred from F006: suspending inactive documents to free canvas memory. F006 keeps every open document in memory and refuses what does not fit, because PNG through the canvas changes translucent pixels slightly in WebKit and encoding blocks the page (see `specs/006-multi-document-workspace/spec.md`, §16.2).
    - Suspend and restore documents with exactly the same pixels, proven by comparing pixels. A valid PNG header is no proof.
    - Limit peak memory during the conversion.
    - Keep the page responsive during the conversion, or make it interruptible.
    - Keep unsaved artwork, undo and redo steps, and all document information.
    - Recover from a failure at any step without losing the document.
    - Check device and browser support.
    - Verify time and memory with workloads that fit this purpose.

- [ ] **F030 — Production Security, Deployment and Recovery**
  - Application Security: Production authentication, validation, rate limits, secure configuration. (Original F075)
  - Backup and Disaster Recovery: Database and object storage backup/restore. (Original F076)
  - Production Deployment: Docker, HTTPS, monitoring, deployment configurations. (Original F077)
  - Follow-up from F001: the storage and database timeouts are starting values for local use, and the first readiness check after a cold start took 3.9 s against the browser's 5 s limit. Measure real latency and tune both.

**Total: 31 feature specifications (30 cover all 77 original feature areas, and F031 was added later).**

Advanced storage and rendering work may need to move earlier if benchmarks reveal that the initial raster engine cannot meet the agreed canvas-size or performance requirements. Baseline memory safeguards, authorization, safe file validation, and security checks must be implemented with the relevant features rather than deferred until production. Configure revision-safe writes before enabling automatic synchronization.

## Feature Implementation Workflow

```mermaid
flowchart TD
    A["Feature Specification"] --> B{"Processing location"}
    B -->|"Local feature"| C["TypeScript / Rust Engine"]
    B -->|"Cloud feature"| D["Database / Storage"]
    D --> E["Spring Boot API"]
    C --> F["Connect Existing UI"]
    E --> F
    F --> G["Remove Relevant Mocks"]
    G --> H["Unit & Integration Tests"]
    H --> I["Playwright E2E"]
    I --> J["Feature Complete"]
```

## Specification Structure

Use one directory per feature:

```text
specs/
├── 001-system-foundation/
├── 002-document-and-raster-rendering-engine/
├── 003-canvas-creation-and-presets/
├── ...
├── 020-cloud-project-management-and-storage/
│   ├── spec.md
│   ├── design.md
│   └── tasks.md
└── ...
```

Each feature specification should define:

- Feature overview and scope.
- User stories.
- Functional and non-functional requirements.
- Dependencies and integration boundaries.
- Applicable API, storage, or local engine changes.
- Existing frontend integration points.
- Edge cases, failure handling, and recovery behavior.
- Testable acceptance criteria.
- Out-of-scope functionality.

### Example: F020 — Cloud Project Management and Storage

Example tasks for `specs/020-cloud-project-management-and-storage/tasks.md`:

- [ ] Define project database schema.
- [ ] Implement Flyway migration.
- [ ] Implement repository and service.
- [ ] Implement project REST endpoints.
- [ ] Implement private object storage upload/download and manual cloud saving.
- [ ] Verify progress, error handling, and file recovery behavior.
- [ ] Implement ownership authorization.
- [ ] Implement frontend API adapter.
- [ ] Connect existing project library UI.
- [ ] Remove corresponding mock project responses.
- [ ] Implement loading, empty, and error states.
- [ ] Write backend integration tests.
- [ ] Write Playwright end-to-end tests.
- [ ] Update documentation.

## Shared Definition of Done

Apply these checks to every relevant feature, not just at release:

- [ ] Required backend, storage, or local engine functionality is complete.
- [ ] Existing UI is connected to the real implementation.
- [ ] Relevant mock functionality is replaced; unsupported functionality is clearly identified.
- [ ] Functional requirements and acceptance criteria are verified.
- [ ] Light/dark modes, Ink & Persimmon styling, responsive layouts, and accessibility are preserved.
- [ ] No unexpected layout shifts, flickering, or canvas resets.
- [ ] Applicable security, resource limits, privacy, and data integrity checks are in place.
- [ ] Unit, integration, and Playwright tests pass as applicable.
- [ ] Linting, type checking, formatting, and relevant builds pass.
- [ ] Documentation, architecture diagrams, ERD, and system flows are updated when applicable.

Physical Wacom, XP-Pen, and Huion compatibility must be verified on supported real devices where available; simulated browser pen events do not establish hardware compatibility.

Local drawing, editing, saving, and exporting must remain independent of authentication and cloud services. Cloud saving is optional. Full offline relaunch requires a successfully cached application shell.

**Out of scope:** artwork animation and animation timelines, real-time collaborative drawing, 3D modeling, and native Clip Studio Paint .clip compatibility. Natural media simulation, adjustment layers, comic tooling, and other advanced capabilities remain proposed extensions that may be deferred.

The existing frontend mockups and starter implementations are not automatically considered complete. All feature statuses remain unchecked until their actual behavior has been verified.
