# Inkspace — Feature Implementation Backlog

**Development approach:** Vertical-slice feature implementation.

The existing frontend mockup is the presentation foundation. Each feature should deliver working functionality and integrate it with that frontend in the same implementation. Do not split feature delivery into separate frontend and backend phases.

For server-backed features, implement the database/storage changes and Spring Boot API, connect the existing frontend through its service adapter, remove the relevant mocks, and verify the complete workflow. For local drawing features, implement the TypeScript/Rust/WASM engine and connect it to the existing frontend without requiring server requests.

Feature IDs reflect the recommended implementation order. Dependencies and performance findings may justify moving a feature earlier. No time estimates are included.

## 1. System Foundation

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F001 | Backend Foundation | Spring Boot, PostgreSQL, Flyway, MinIO, Docker, API conventions |
| [ ] | F002 | Frontend Service Integration | Replaceable API clients, mock adapters, error handling |
| [ ] | F003 | Document Engine | Document model, dimensions, layers, metadata, editing commands |
| [ ] | F004 | Raster Rendering Engine | Raster storage, compositing, canvas rendering, incremental updates |

## 2. Project and Canvas Features

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F005 | Canvas Creation and Presets | Canvas types, dimensions, DPI, orientation, backgrounds, saved presets |
| [ ] | F006 | Native Project File Format | Editable document serialization and version compatibility |
| [ ] | F007 | Local Project Storage | IndexedDB/OPFS persistence and retrieval |
| [ ] | F008 | Project Library and Management | Real local projects, thumbnails, search, rename, duplicate, delete |
| [ ] | F009 | Multi-Document Workspace | Document tabs, switching, independent document states |
| [ ] | F010 | Canvas Navigation | Zoom, pan, rotation, mirroring, navigator |
| [ ] | F011 | Canvas Resizing and Cropping | Dimension changes and pixel preservation |
| [ ] | F012 | Local Autosave and Recovery | Automatic saving, checkpoints, crash recovery |
| [ ] | F013 | Native Project Import and Export | Opening and downloading editable .inkproj files |

## 3. Drawing Engine Features

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F014 | Drawing Input Management | Pointer Events, mouse, pen, touch, cancellation |
| [ ] | F015 | Drawing Tablet Support | Pressure sensitivity, supported tilt, stylus eraser, diagnostics, calibration |
| [ ] | F016 | Raster Brush Engine | Brush stamps, interpolation, stroke rasterization |
| [ ] | F017 | Rust/WASM Brush Processing | Pixel processing, browser integration, TypeScript fallback |
| [ ] | F018 | Brush Dynamics and Stabilization | Pressure curves, smoothing, size, opacity, hardness, flow |
| [ ] | F019 | Basic Drawing Brushes and Erasers | Pencil, pen, marker, round brush, airbrush, erasers |
| [ ] | F020 | Brush Preset Management | Brush library, previews, custom presets, favorites |
| [ ] | F021 | Color Management | Color picker, eyedropper, swatches, palettes |
| [ ] | F022 | Touch and Gesture Controls | Canvas gestures, pen/touch conflict handling |

## 4. Layer and Editing Features

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F023 | Raster Layer Management | Create, rename, delete, duplicate, reorder, thumbnails |
| [ ] | F024 | Layer Property Management | Visibility, locking, opacity |
| [ ] | F025 | Undo, Redo and History | Reversible drawing and document operations |
| [ ] | F026 | Layer Merge and Flatten | Merge layers, merge visible, flatten |
| [ ] | F027 | Layer Blending Modes | Multiply, Screen, Overlay and other supported modes |
| [ ] | F028 | Layer Group Management | Folders, nested layers, group properties |
| [ ] | F029 | Layer Masks and Clipping | Masks, clipping, alpha locking |
| [ ] | F030 | Geometric and Lasso Selection | Rectangle, ellipse, freehand and polygonal lasso |
| [ ] | F031 | Advanced Selection | Magic wand, tolerance, feathering, selection combinations |
| [ ] | F032 | Clipboard and Transformation | Cut, copy, paste, move, scale, rotate, flip |
| [ ] | F033 | Advanced Transformation | Free transform, distortion, perspective |
| [ ] | F034 | Fill Bucket and Gradient Tools | Flood fill, tolerance, gap closing, gradients, reference layers |
| [ ] | F035 | Geometric Drawing Tools | Lines, rectangles, ellipses, polygons |
| [ ] | F036 | Text Tool | Text editing, fonts, formatting, rasterization |
| [ ] | F037 | Image Import and Export | PNG, JPEG, WebP, transparency, image quality |

## 5. Account and Cloud Features

Implement the backend and connect the existing frontend within the same feature specification.

| Status | ID | Feature | Backend and frontend scope |
|---|---|---|---|
| [ ] | F038 | User Registration | User database, registration API, registration form integration |
| [ ] | F039 | Authentication and Session Management | Login/logout, sessions, token validation, frontend authentication state |
| [ ] | F040 | User Account Management | Profile API, account settings, password recovery |
| [ ] | F041 | Cloud Project Management | Project metadata, CRUD APIs, cloud library integration |
| [ ] | F042 | Cloud Project File Storage | MinIO uploads/downloads, ownership validation, frontend file operations |
| [ ] | F043 | Cloud Project Saving | Store editable documents remotely, save status, progress and error handling |
| [ ] | F044 | Cloud Project Versioning | Version metadata, immutable storage, version history and restore UI |
| [ ] | F045 | Cloud Storage Quota Management | Storage limits, usage API, storage settings UI |
| [ ] | F046 | Automatic Cloud Synchronization | Synchronization API, client scheduler, sync indicators |
| [ ] | F047 | Offline Synchronization and Recovery | Persistent upload queue, retries, network reconnection |
| [ ] | F048 | Synchronization Conflict Resolution | Revision validation, conflict response, resolution dialogs |
| [ ] | F049 | Cross-Device Project Access | Authenticated cloud restoration and document opening |
| [ ] | F050 | Cloud Storage Consistency | Partial failure recovery, safe deletion, orphan cleanup |

## 6. Offline and Application Preferences

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F051 | Offline and PWA Support | Installation, asset caching, offline launch, safe updates |
| [ ] | F052 | Application Preferences | Theme, general preferences and persistent settings |
| [ ] | F053 | Keyboard Shortcut Management | Shortcut execution, customization, conflict validation |
| [ ] | F054 | Workspace Customization | Panel resizing, docking, layout preferences, distraction-free mode |
| [ ] | F055 | Storage and Recovery Management | Local storage usage, backups, recovery settings |

## 7. Advanced Illustration Features

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F056 | Textured Brush Processing | Brush-tip textures, grain, rotation, scattering |
| [ ] | F057 | Smudge and Color Mixing | Pixel sampling and pigment blending algorithms |
| [ ] | F058 | Natural Media Simulation | Watercolor, oil painting, wet-paint simulation |
| [ ] | F059 | Drawing Grids and Guides | Configurable grids, snapping, guides |
| [ ] | F060 | Symmetry Drawing | Mirrored and radial drawing |
| [ ] | F061 | Perspective Rulers | One-, two-, three-point perspective guides |
| [ ] | F062 | Reference Image Management | Floating and docked reference images |
| [ ] | F063 | Color Adjustment Tools | Brightness, contrast, saturation, levels, curves |
| [ ] | F064 | Image Filters | Blur, sharpening, noise, grayscale, inversion, previews |
| [ ] | F065 | Adjustment Layers | Non-destructive image adjustments |
| [ ] | F066 | Comic and Manga Tools | Comic panels, trim, bleed, safe areas |
| [ ] | F067 | PSD Import and Export | Supported Photoshop document interoperability |
| [ ] | F068 | PDF Export | Supported print and comic page exports |

## 8. Performance and Production Features

| Status | ID | Feature | Implementation scope |
|---|---|---|---|
| [ ] | F069 | Tiled Raster Storage | Sparse tiles and cross-tile brush rendering |
| [ ] | F070 | Incremental History Storage | Pixel deltas and bounded undo/redo memory |
| [ ] | F071 | Background Processing | Web Workers, asynchronous file and image processing |
| [ ] | F072 | WASM Processing Optimization | Batched samples, reduced memory transfers |
| [ ] | F073 | GPU-Accelerated Rendering | WebGL2/PixiJS, context recovery, renderer fallback |
| [ ] | F074 | Large Canvas Optimization | Memory budgeting, large documents, multilayer performance |
| [ ] | F075 | Application Security | Production authentication, validation, rate limits, secure configuration |
| [ ] | F076 | Backup and Disaster Recovery | Database and object storage backup/restore |
| [ ] | F077 | Production Deployment | Docker, HTTPS, monitoring, deployment configurations |

**Total: 77 feature specifications.**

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
├── 001-backend-foundation/
├── 002-frontend-service-integration/
├── 003-document-engine/
├── ...
├── 041-cloud-project-management/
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

### Example: F041 — Cloud Project Management

Example tasks for `specs/041-cloud-project-management/tasks.md`:

- [ ] Define project database schema.
- [ ] Implement Flyway migration.
- [ ] Implement repository and service.
- [ ] Implement project REST endpoints.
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
