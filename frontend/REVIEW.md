# Ink & Persimmon implementation review

## Scope and decisions

The implementation stays under frontend. The existing Vue, Pinia, Tailwind, Canvas 2D and Rust adapter boundaries are retained. UI UX Pro Max’s accessibility, touch, performance and interaction priorities informed the review. The supplied stationery direction and typography take precedence over its generated style suggestions. The Impeccable review focused on hierarchy, layout, operative controls, theme, motion and access.

The launch surface uses a quiet two-column print and action area, then recent work or editable samples. The library supports searching, sorting and grid or list views. The editor keeps a mounted raster surface across tool, inspector, layout and theme changes. At widths up to 1050px the inspector overlays the stage. At 720px and below, tools move to the bottom and the inspector opens as a sheet.

## Implementation map

| Files | Responsibility |
| --- | --- |
| index.html, public/ink.svg, public/*.jpg | Early theme selection, product mark and editable artwork |
| src/style.css, src/studio.css | Paper Studio and Midnight Ink tokens, layout, component states and motion |
| src/App.vue, Gallery.vue, CanvasForm.vue, Preferences.vue, Modal.vue | Navigation, project management, settings, account screens and native dialogs |
| src/Workspace.vue, BrushPanel.vue, Colors.vue, Layers.vue | Studio, tool settings, brushes, color, history and layer controls |
| src/editor/input.ts, engine.ts, model.ts, src/stores/editor.ts | Pointer handling, tools, cached raster snapshots, layer state and document validation |
| src/lib/preferences.ts, projects.ts, services.ts, studio.ts | Device preferences, archives, typed service boundaries, save lifecycle |
| package.json, package-lock.json, tsconfig.json, eslint.config.js, playwright.config.ts, tests/ | Dependencies, strict checking, lint, unit and browser verification |

## Visual and interaction findings

The production preview passed 80 Playwright tests. Twenty-four cases ran in each of Chromium, Firefox and WebKit, plus eight Chromium layout and screenshot comparisons. Strict type checking, ESLint, five Vitest cases and the production build passed.

The control tests cover both themes at 1440, 768 and 390 pixels wide. They check selection, hover, press, keyboard focus and disabled states, flag decorative shadows and accent borders, and verify that pressing a navigation button or dragging over a layer keeps its bounds stable.

[New canvas on desktop](tests/baselines/1440-new.png) and [the mobile creation sheet](tests/baselines/390-new.png) cover both themes. The dialog checks include physical sizes, DPI, presets, memory warnings, keyboard focus, resizing, reduced motion and PNG and project round trips. Chromium detected zero layout shift during controlled preset and background changes after the preview was anchored at its center. The frame probes detected no disappearing preview or moving footer in any tested browser. Engines without the layout-shift observer cannot measure CLS. The Chromium axe scans reported no violations in the tested dialog and mobile editor states.

New documents begin their first local save immediately when autosave is enabled. Later edits debounce for 1.2 seconds. The engine reuses encoded snapshots for unchanged layers. Local saves use asynchronous ZIP compression, while explicit file downloads retain the synchronous archive path.

The first review identified an inspector whose scroll container was lost to a CSS utility and a mobile smoothing slider competing with brush controls. The corrected layout uses a dedicated inspector class and keeps smoothing in the brush settings on smaller screens. Hover, selection, inspector, gallery and dialog transitions respect reduced motion. Browser-native dropdown and dialog dismissal behavior varies by platform.

[Welcome](tests/baselines/1440-welcome.png) · [Library](tests/baselines/1440-library.png) · [Desktop](tests/baselines/1920-workspace.png) · [Tablet](tests/baselines/768-workspace.png) · [Mobile](tests/baselines/390-workspace.png) · [Color sheet](tests/baselines/390-colors.png) · [Studio menu](tests/baselines/1440-menu.png) · [Mobile menu](tests/baselines/390-menu.png) · [All 38 captures](tests/baselines/)

The browser checks cover eight viewport sizes and both palettes in Chromium. The dark mobile editor receives an automated axe WCAG A/AA scan. Checks sample the root background on the first frame with welcome content, apply the 0.1 CLS limit where supported, compare toolbar and status bounds, and monitor a canvas pixel across tool and panel changes. Sampling a pixel does not establish that every region is free from flicker. Native device cutouts, soft keyboards, screen readers, physical styluses, WASM parity and sustained large-document performance require separate verification.

See [studio notes](STUDIO.md) for unsupported operations, storage and recovery limits, service integration, hardware checks and artwork credits.
