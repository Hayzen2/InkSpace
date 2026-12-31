// Open documents in a real workspace and engine, with a small in-memory project store
// whose answers a test can hold back.
import { vi } from 'vitest'
import { watch } from 'vue'
import type { DrawingDocument } from '../../editor/document/drawing-document'
import type { EngineDocument } from '../../editor/engine/engine-document'
import {
  brush,
  pen,
  project,
  setup,
} from '../../editor/test-support/engine-test-kit'
import { flushPromises } from '../../editor/test-support/scheduling'
import { wasmBrush } from '../../editor/brush/wasm-brush'
import type {
  ChangeResult,
  ProjectEntry,
  Seen,
} from '../../persistence/storage/project-storage'
import { createBoundWriter } from '../documents/document-binding'
import { createOwnWrites } from '../project-changes/own-writes'
import { createSavePreparation } from '../saving/save-preparation'
import { createSaveQueue } from '../saving/save-queue'
import { createWorkspace } from '../documents/workspace'
import {
  createWorkspaceDocument,
  type WorkspaceDocument,
} from '../documents/workspace-document'

export type Content = { id: string; title: string; document: DrawingDocument }

export function memoryStore() {
  const entries = new Map<
    string,
    ProjectEntry & { document: DrawingDocument }
  >()
  let revisions = 0
  let failure: Error | null = null
  let holding = false
  const held: (() => void)[] = []
  const attempts: Content[] = []
  async function answer() {
    if (holding) await new Promise<void>((resolve) => held.push(resolve))
    if (failure) throw failure
  }
  return {
    entries,
    attempts,
    // Another tab changes or deletes the project.
    changeElsewhere(id: string, revision = 'elsewhere') {
      const entry = entries.get(id)!
      entries.set(id, { ...entry, revision, title: 'Elsewhere' })
    },
    hold: () => (holding = true),
    get held() {
      return held.length
    },
    // Lets one held change finish, the oldest by default; the others stay held.
    async release(at = 0) {
      held.splice(at, 1)[0]()
      await flushPromises()
    },
    async releaseAll() {
      holding = false
      while (held.length) await this.release()
    },
    fail: (error: Error | null) => (failure = error),
    async save(content: Content, seen: Seen | null): Promise<ChangeResult> {
      attempts.push(content)
      await answer()
      const stored = entries.get(content.id)
      if (stored?.revision !== seen?.revision)
        return { kind: 'refused', current: stored ?? null }
      const entry = {
        id: content.id,
        title: content.title,
        revision: `r${++revisions}`,
        updatedAt: revisions,
        document: content.document,
      }
      entries.set(content.id, entry)
      return { kind: 'stored', entry }
    },
    async remove(seen: Seen): Promise<ChangeResult> {
      await answer()
      const stored = entries.get(seen.id)
      if (!stored || stored.revision !== seen.revision)
        return { kind: 'refused', current: stored ?? null }
      entries.delete(seen.id)
      return { kind: 'stored', entry: stored }
    },
  }
}

// Holds packing, as a slow worker would.
function packing() {
  const held: ((error?: Error) => void)[] = []
  const log: string[] = []
  let holding = false
  return {
    log,
    hold: () => (holding = true),
    get held() {
      return held.length
    },
    async release(error?: Error) {
      held.shift()!(error)
      await flushPromises()
    },
    async pack(document: DrawingDocument): Promise<Content> {
      log.push(document.id)
      const { id, title } = document
      if (holding)
        await new Promise<void>((resolve, reject) =>
          held.push((error) => (error ? reject(error) : resolve())),
        )
      return { id, title, document }
    },
  }
}

export async function openWorkspace(
  options: { autosaves?: boolean; places?: number } = {},
) {
  const t = setup()
  const store = memoryStore()
  const queue = createSaveQueue()
  const preparation = createSavePreparation(options.places)
  const packer = packing()
  const ownWrites = createOwnWrites()
  const reported: unknown[] = []
  const pictures: [Seen, string][] = []
  const preferences = { autosaves: options.autosaves ?? false }
  const workspace = createWorkspace(() => t.engine, { checks: true })
  const services = {
    queue,
    preparation,
    autosaves: () => preferences.autosaves,
    pack: packer.pack,
    write: createBoundWriter<Content>({
      save: store.save,
      confirmed: (owner, from, entry) =>
        ownWrites.confirmed(entry.id, from?.revision, entry.revision, owner),
    }),
    storeCopy: store.save,
    isNewerDatabase: () => false,
    measure: async () => null,
    storeThumbnail: async (seen: Seen, preview: string) =>
      void pictures.push([seen, preview]),
    report: (error: unknown) => reported.push(error),
  }
  t.engine.onDocumentChange = (change, editor) =>
    workspace.byEditor(editor)?.changed(change)
  t.engine.onSessionChange = (change, editor) => {
    if (change === 'integrity' && editor?.integrity === 'suspect')
      workspace.byEditor(editor)?.markDamaged()
  }
  const wrap = (editor: EngineDocument, entry: ProjectEntry | null, key = 0) =>
    createWorkspaceDocument(key || workspace.newKey(), editor, entry, services)

  // Opens the stored project, or a new unsaved one, beside the others.
  async function open(
    id: string,
    replaced?: WorkspaceDocument,
    colors = ['#ff0000'],
  ) {
    const entry = store.entries.get(id) ?? null
    let opened!: WorkspaceDocument
    const done = t.engine.open(entry?.document ?? project(id, colors), {
      onCommitted(editor) {
        opened = wrap(editor, entry, replaced?.key)
        if (replaced) workspace.replace(replaced, opened)
        else workspace.add(opened)
      },
    })
    await t.decoder.drain()
    await done
    return opened
  }
  // Has the project stored and unchanged.
  async function openStored(id: string) {
    const document = await open(id)
    await document.save()
    return document
  }

  return {
    ...t,
    store,
    queue,
    preparation,
    packer,
    ownWrites,
    reported,
    pictures,
    preferences,
    workspace,
    open,
    openStored,
    // Draws on the active document.
    draw(x = 2) {
      t.engine.begin(pen(x, 2), brush)
      t.engine.move(pen(x + 3, 3))
      t.engine.end()
    },
    // A brush failure in the active document that cannot be undone.
    async damage() {
      const { created } = t.rasters.fake
      t.engine.setRasterBrush(wasmBrush((pixels) => void pixels.fill(255)))
      t.engine.begin(pen(2, 2), { ...brush, spacing: 18 })
      for (const canvas of created) canvas.ctx.failWrites = true
      t.engine.move(pen(5, 3))
      t.decoder.reject(0)
      await flushPromises()
      for (const canvas of created) canvas.ctx.failWrites = false
    },
  }
}
export type WorkspaceSetup = Awaited<ReturnType<typeof openWorkspace>>

// One open document that was never stored, without unsaved changes.
export async function openSession(id = 'a') {
  const t = await openWorkspace()
  const document = await t.open(id)
  document.dirty = false
  document.progress = 'Saved locally'
  const statuses: string[] = []
  watch(
    () => document.progress,
    (progress) => statuses.push(progress),
    { flush: 'sync' },
  )
  return Object.assign(t, {
    document,
    statuses,
    save: () => document.save(),
    changed: () => document.changed(),
    // Closes the document and opens another one.
    async openAnother(other: string) {
      t.workspace.remove(document)
      return t.open(other)
    },
  })
}
export type ProjectSession = Awaited<ReturnType<typeof openSession>>

export const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
