// An open document with its binding, autosave and a small in-memory project store
// whose answers a test can hold back.
import { vi } from 'vitest'
import type { DrawingDocument } from '../../editor/document/drawing-document'
import {
  brush,
  openNow,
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
} from '../../persistence/project-storage'
import { createAutosaver } from '../autosave'
import { bindDocument, createBoundWriter } from '../document-binding'
import { createSaveQueue } from '../save-queue'

type Content = { id: string; title: string; document: DrawingDocument }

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
  return {
    entries,
    attempts,
    // Another tab changes or deletes the project.
    changeElsewhere(id: string) {
      const entry = entries.get(id)!
      entries.set(id, { ...entry, revision: 'elsewhere', title: 'Elsewhere' })
    },
    hold: () => (holding = true),
    // Lets one held change finish; the later ones stay held.
    async release() {
      held.shift()!()
      await flushPromises()
    },
    async releaseAll() {
      holding = false
      while (held.length) await this.release()
    },
    fail: (error: Error | null) => (failure = error),
    async save(content: Content, seen: Seen | null): Promise<ChangeResult> {
      attempts.push(content)
      if (holding) await new Promise<void>((resolve) => held.push(resolve))
      if (failure) throw failure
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
  }
}

export async function openSession(id = 'a') {
  const t = setup()
  await openNow(t, project(id, ['#ff0000']))
  const store = memoryStore()
  const queue = createSaveQueue()
  const statuses: string[] = []
  const reported: unknown[] = []
  const state = {
    revision: 0,
    dirty: false,
    binding: bindDocument(id, t.engine.session(), null),
  }
  const write = createBoundWriter({
    save: (content: Content, seen) => store.save(content, seen),
  })
  const autosave = createAutosaver({
    engine: () => t.engine,
    binding: () => state.binding,
    queue,
    write: (document, _preview, binding) =>
      write({ id: document.id, title: document.title, document }, binding!),
    status: {
      revision: () => state.revision,
      dirty: () => state.dirty,
      markSaved: () => (state.dirty = false),
      setStatus: (text) => statuses.push(text),
    },
    report: (error) => reported.push(error),
  })
  const session = {
    ...t,
    store,
    queue,
    state,
    statuses,
    reported,
    save: autosave.save,
    draw() {
      t.engine.begin(pen(2, 2), brush)
      t.engine.move(pen(5, 3))
      t.engine.end()
      session.changed()
    },
    changed() {
      state.revision++
      state.dirty = true
    },
    // A brush failure that cannot be undone.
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
    // Opens a document as the studio does.
    async openAnother(other: string, seen: Seen | null = null) {
      await openNow(t, project(other, ['']))
      state.binding.open = false
      state.binding = bindDocument(other, t.engine.session(), seen)
      state.dirty = false
    },
  }
  return session
}
export type ProjectSession = Awaited<ReturnType<typeof openSession>>

export const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
