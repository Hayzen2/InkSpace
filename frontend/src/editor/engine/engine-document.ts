import type {
  DocumentChange,
  DocumentMeta,
  DocumentState,
} from '../document/document-state'
import type { DrawingDocument } from '../document/drawing-document'
import {
  encodeLayer,
  knownEncoding,
  markLayerChanged,
} from '../raster/layer-image'
import type { RasterFactory } from '../raster/raster-factory'
import { DocumentPreviews } from '../rendering/document-previews'
import { toDrawingDocument } from './document-conversion'
import { StrokeHistory } from './stroke-history'

export type Integrity = 'ok' | 'suspect'

export const BUSY_MESSAGE = 'Wait for the current edit to finish'
export const CLOSED_MESSAGE = 'This document was closed'

// What a document needs from the engine that holds it.
export interface DocumentHost {
  readonly rasters: RasterFactory
  // Whether a stroke or an undo step of this document is running.
  isEditing(document: EngineDocument): boolean
  whenIdle(): Promise<void>
  changed(document: EngineDocument, change: DocumentChange): void
  previewMade(): void
}

// One open document: its layers, undo steps, previews and possible damage. It keeps
// all of them while another document is shown, and can be saved meanwhile.
export class EngineDocument {
  readonly history = new StrokeHistory()
  readonly previews: DocumentPreviews
  private _integrity: Integrity = 'ok'
  private _closed = false

  // `session` is never used twice, so a late result can tell a project that was
  // opened again from its earlier session.
  constructor(
    readonly session: number,
    readonly content: DocumentState,
    private readonly host: DocumentHost,
  ) {
    this.previews = new DocumentPreviews(content, host.rasters, () =>
      host.previewMade(),
    )
  }

  get closed() {
    return this._closed
  }
  get busy() {
    return !this._closed && this.host.isEditing(this)
  }
  // Suspect after a brush failure that may have left wrong pixels on a layer.
  get integrity() {
    return this._integrity
  }
  markSuspect() {
    this._integrity = 'suspect'
  }

  // Resolves when no stroke or undo step of this document is running, or it was
  // closed.
  async whenIdle() {
    while (this.busy) await this.host.whenIdle()
  }

  private assertOpen() {
    if (this._closed) throw new Error(CLOSED_MESSAGE)
  }

  meta(): DocumentMeta {
    return this.content.meta
  }

  serialize(): DrawingDocument {
    this.assertOpen()
    if (this.busy) throw new Error(BUSY_MESSAGE)
    return toDrawingDocument(this.content, encodeLayer)
  }

  // Panels keep the last image during a stroke or undo, because encoding would only
  // repeat at the end.
  preview(layerId?: string, width = 360): string {
    this.assertOpen()
    return this.previews.image(layerId, width, this.busy)
  }

  // The images kept for the layers. A layer that changed since has none.
  encodedLayers(): string[] {
    return this._closed
      ? []
      : this.content.layers.flatMap(({ raster }) => knownEncoding(raster) ?? [])
  }

  updateMeta(patch: { title?: string; cloudId?: string | null }) {
    this.assertOpen()
    const change = this.content.updateMeta(patch)
    if (change) this.host.changed(this, change)
    return !!change
  }

  // Pixels, undo steps, the session and a warning about damage stay as they are.
  becomeCopy(id: string, title: string) {
    this.assertOpen()
    this.host.changed(this, this.content.becomeCopy(id, title))
  }

  // Only the engine calls this, once the document is no longer shown.
  release() {
    if (this._closed) return
    this._closed = true
    for (const { raster } of this.content.layers) {
      markLayerChanged(raster)
      raster.release()
    }
    this.previews.clear()
    this.history.clear()
  }
}
